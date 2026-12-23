// ゲーム本体（動き・当たり判定・描画）を担当します。
// マップは js/stages.js、効果音は js/audio.js、見た目は css/style.css です。
(function () {
  "use strict";

  // 画面サイズや1マスの大きさ（定数）
  const TILE_SIZE = 48;
  const SCREEN_WIDTH = 960;
  const SCREEN_HEIGHT = 576;

  // ==========================================
  // 1. ステージデータの読み込み
  // ==========================================
  // 1. 共有ステージ: stages.json（エディタから公開すると全員のゲームに反映される）
  // 2. 公式ステージ: js/stages.js（stages.json が読めないときの予備）
  // 3. 下書きステージ: エディタでこのブラウザに保存したもの（共有の後ろに追加）
  let localStages = [];
  try {
    const savedText = localStorage.getItem("maori-custom-stages-v1") || "[]";
    const savedStages = JSON.parse(savedText);
    if (Array.isArray(savedStages)) {
      localStages = savedStages.filter(function (stage) {
        return stage && Array.isArray(stage.map);
      });
    }
  } catch (error) {
    // 保存データが壊れていても公式ステージで遊べるようにする
  }

  let stages = window.MAORI_STAGES.concat(localStages);

  // ==========================================
  // 2. 画像（スプライト）の読み込み
  // ==========================================
  // オリジナル画像（assets/ フォルダ）。読み込めない場合は図形描画に切り替わります。
  const sprites = {};
  const spriteList = [
    ["player", "assets/player.svg"],
    ["enemy", "assets/enemy.svg"],
    ["#", "assets/ground.svg"],
    ["B", "assets/brick.svg"],
    ["?", "assets/star-block.svg"],
    ["U", "assets/used-block.svg"],
    ["P", "assets/pipe.svg"],
    ["o", "assets/coin.svg"],
    ["G", "assets/flag.svg"]
  ];

  for (const [name, src] of spriteList) {
    const image = new Image();
    image.src = src;
    sprites[name] = image;
  }

  // 画像が読み込み完了して使える状態か調べる関数
  function isSpriteReady(name) {
    const image = sprites[name];
    return image && image.complete && image.naturalWidth > 0;
  }

  // ドット絵エディタで描いた画像に差し替える関数
  // 優先順位: このブラウザの下書き > 全員共通（sprites.json）> 元の画像
  function applySprites(spriteMap) {
    if (!spriteMap || typeof spriteMap !== "object") {
      return;
    }
    const names = Object.keys(spriteMap);
    for (const name of names) {
      const dataUrl = spriteMap[name];
      if (sprites[name] && typeof dataUrl === "string" && dataUrl.indexOf("data:image/") === 0) {
        const image = new Image();
        image.src = dataUrl;
        sprites[name] = image;
      }
    }
  }

  let localSprites = {};
  try {
    const savedSpriteText = localStorage.getItem("maori-custom-sprites-v1") || "{}";
    localSprites = JSON.parse(savedSpriteText);
  } catch (error) {
    localSprites = {};
  }
  applySprites(localSprites);

  if (window.fetch) {
    fetch("sprites.json", { cache: "no-store" })
      .then(function (response) {
        if (response.ok) {
          return response.json();
        }
        return Promise.reject(new Error("no sprites.json"));
      })
      .then(function (sharedSprites) {
        applySprites(sharedSprites);
        applySprites(localSprites);
      })
      .catch(function () {
        // 元の画像で続行
      });
  }

  // ==========================================
  // 3. ゲームの状態を管理する変数
  // ==========================================
  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingEnabled = false;

  const pressedKeys = {};

  let blocks = [];
  let coins = [];
  let enemies = [];
  let player = null;
  let cameraX = 0;
  let levelWidth = 0;

  let currentStageIndex = 0;
  let coinCount = 0;
  let score = 0;
  let stageStartScore = 0;
  let stageStartCoins = 0;

  let timeLeftFrames = 0;
  let frameCount = 0;
  let isGameOver = false;
  let isCleared = false;
  let isPaused = false;

  let lives = 3;
  let invincibleFrames = 0; // 無敵時間の残りフレーム
  let coyoteFrames = 0;     // 崖を離れた直後でもジャンプできる猶予フレーム
  let jumpBufferFrames = 0; // 着地直前のジャンプ入力を覚えておくフレーム
  let startX = 96;
  let startY = 300;

  // ==========================================
  // 4. ステージの初期化・リトライ・ダメージ処理
  // ==========================================
  function resetStage(stageIndex, keepTotals) {
    currentStageIndex = stageIndex;
    if (!keepTotals) {
      score = 0;
      coinCount = 0;
      lives = 3;
    }

    invincibleFrames = 0;
    coyoteFrames = 0;
    jumpBufferFrames = 0;
    stageStartScore = score;
    stageStartCoins = coinCount;

    blocks = [];
    coins = [];
    enemies = [];
    player = {
      x: 96,
      y: 300,
      width: 36,
      height: 44,
      velocityX: 0,
      velocityY: 0,
      onGround: false,
      facingRight: true
    };

    cameraX = 0;
    timeLeftFrames = 300 * 60;
    frameCount = 0;
    isGameOver = false;
    isCleared = false;
    isPaused = false;

    let maxColumns = 0;
    const mapLines = stages[currentStageIndex].map;

    for (let row = 0; row < mapLines.length; row++) {
      const line = mapLines[row];
      if (line.length > maxColumns) {
        maxColumns = line.length;
      }

      const characters = [...line];
      for (let col = 0; col < characters.length; col++) {
        const char = characters[col];
        const x = col * TILE_SIZE;
        const y = row * TILE_SIZE;

        if ("#B?PG".includes(char)) {
          blocks.push({ x: x, y: y, type: char, bumpOffset: 0 });
        } else if (char === "o") {
          coins.push({ x: x + 24, y: y + 24, taken: false });
        } else if (char === "E") {
          const enemySpeed = 0.9 + Math.min(currentStageIndex, 4) * 0.15;
          enemies.push({
            x: x + 4,
            y: y + 16,
            width: 40,
            height: 32,
            velocityX: -enemySpeed,
            velocityY: 0,
            alive: true
          });
        } else if (char === "S") {
          player.x = x;
          player.y = y;
          startX = x;
          startY = y;
        }
      }
    }

    levelWidth = maxColumns * TILE_SIZE;
  }

  function retryStage() {
    score = stageStartScore;
    coinCount = stageStartCoins;
    lives = 3;
    resetStage(currentStageIndex, true);
  }

  // 敵に当たっても即ゲームオーバーにはせず、残機を1つ減らして無敵時間をつける
  function takeDamage(shouldBounce) {
    if (invincibleFrames > 0 || isGameOver || isCleared) {
      return;
    }
    lives--;
    window.MaoriAudio.play("over");
    if (lives <= 0) {
      isGameOver = true;
      return;
    }
    invincibleFrames = 140;
    if (shouldBounce) {
      player.velocityY = -7.5;
    }
  }

  // キャラクターとブロック（1マス）が重なっているか判定する関数
  function isHittingBlock(character, block) {
    return (
      character.x < block.x + TILE_SIZE &&
      character.x + character.width > block.x &&
      character.y < block.y + TILE_SIZE &&
      character.y + character.height > block.y
    );
  }

  // ==========================================
  // 5. 更新処理（毎フレームの計算）
  // ==========================================
  function update() {
    if (isGameOver || isCleared || isPaused) {
      return;
    }

    frameCount++;
    timeLeftFrames--;
    if (timeLeftFrames <= 0) {
      isGameOver = true;
      window.MaoriAudio.play("over");
    }

    if (invincibleFrames > 0) {
      invincibleFrames--;
    }
    if (jumpBufferFrames > 0) {
      jumpBufferFrames--;
    }
    if (player.onGround) {
      coyoteFrames = 7;
    } else if (coyoteFrames > 0) {
      coyoteFrames--;
    }

    // 移動スピードの決定（Shiftキーでダッシュ）
    let moveSpeed = 4.4;
    if (pressedKeys.Shift) {
      moveSpeed = 6.8;
    }

    player.velocityX = 0;
    if (pressedKeys.ArrowLeft || pressedKeys.KeyA) {
      player.velocityX = -moveSpeed;
      player.facingRight = false;
    }
    if (pressedKeys.ArrowRight || pressedKeys.KeyD) {
      player.velocityX = moveSpeed;
      player.facingRight = true;
    }

    // コヨーテタイムとジャンプ先行入力で操作をやさしくする
    if (jumpBufferFrames > 0 && (player.onGround || coyoteFrames > 0)) {
      player.velocityY = -12.6;
      player.onGround = false;
      coyoteFrames = 0;
      jumpBufferFrames = 0;
      window.MaoriAudio.play("jump");
    }

    // ジャンプボタンを離すと上昇が弱まる（小ジャンプができる）
    const isHoldingJump = pressedKeys.Space || pressedKeys.ArrowUp || pressedKeys.KeyW;
    const isRising = player.velocityY < 0 && isHoldingJump;
    // ふんわり跳べるように重力を弱め、落下速度にも上限をつける
    let gravity = 0.46;
    if (isRising) {
      gravity = 0.34;
    }
    player.velocityY = Math.min(player.velocityY + gravity, 10.5);

    // 横方向の移動と当たり判定
    player.x += player.velocityX;
    player.x = Math.max(cameraX, Math.min(player.x, levelWidth - player.width));
    for (const block of blocks) {
      if (block.type !== "G" && isHittingBlock(player, block)) {
        if (player.velocityX > 0) {
          player.x = block.x - player.width;
        } else {
          player.x = block.x + TILE_SIZE;
        }
      }
    }

    // 縦方向の移動と当たり判定
    player.y += player.velocityY;
    player.onGround = false;
    for (const block of blocks) {
      if (block.type === "G" || !isHittingBlock(player, block)) {
        continue;
      }
      if (player.velocityY > 0) {
        // 下向きに移動中（着地）
        player.y = block.y - player.height;
        player.velocityY = 0;
        player.onGround = true;
      } else if (player.velocityY < 0) {
        // 上向きに移動中（ブロックを下から叩く）
        player.y = block.y + TILE_SIZE;
        player.velocityY = 0;
        if (block.type === "?") {
          block.type = "U";
          block.bumpOffset = -10;
          coinCount++;
          score += 200;
          window.MaoriAudio.play("coin");
        } else if (block.type === "B") {
          block.bumpOffset = -6;
          score += 50;
          window.MaoriAudio.play("bump");
        }
      }
    }

    // 叩かれたブロックが元の位置に戻る動き
    for (const block of blocks) {
      if (block.bumpOffset < 0) {
        block.bumpOffset++;
      }
    }

    // コインの取得判定
    for (const coin of coins) {
      const distanceX = Math.abs(coin.x - (player.x + 18));
      const distanceY = Math.abs(coin.y - (player.y + 22));
      if (!coin.taken && distanceX < 30 && distanceY < 34) {
        coin.taken = true;
        coinCount++;
        score += 100;
        window.MaoriAudio.play("coin");
      }
    }

    // ゴールフラッグの判定
    const hitGoal = blocks.some(function (block) {
      return block.type === "G" && isHittingBlock(player, block);
    });
    if (hitGoal) {
      isCleared = true;
      const timeBonus = Math.max(0, Math.floor(timeLeftFrames / 60)) * 10;
      score += timeBonus;
      window.MaoriAudio.play("clear");
    }

    // 穴に落ちたときの処理
    if (player.y > SCREEN_HEIGHT + 80 && !isGameOver) {
      lives--;
      window.MaoriAudio.play("over");
      if (lives <= 0) {
        isGameOver = true;
      } else {
        // 落ちたらスタート地点に戻る（集めたコインとスコアはそのまま）
        player.x = startX;
        player.y = startY;
        player.velocityX = 0;
        player.velocityY = 0;
        cameraX = 0;
        invincibleFrames = 90;
      }
    }

    // 敵の移動と当たり判定
    for (const enemy of enemies) {
      if (!enemy.alive || Math.abs(enemy.x - player.x) > SCREEN_WIDTH) {
        continue;
      }

      enemy.velocityY = Math.min(enemy.velocityY + 0.45, 11);

      // 敵の横移動
      enemy.x += enemy.velocityX;
      for (const block of blocks) {
        if (block.type !== "G" && isHittingBlock(enemy, block)) {
          if (enemy.velocityX < 0) {
            enemy.x = block.x + TILE_SIZE;
          } else {
            enemy.x = block.x - enemy.width;
          }
          enemy.velocityX = -enemy.velocityX;
        }
      }

      // 敵の縦移動
      enemy.y += enemy.velocityY;
      for (const block of blocks) {
        if (block.type !== "G" && enemy.velocityY > 0 && isHittingBlock(enemy, block)) {
          enemy.y = block.y - enemy.height;
          enemy.velocityY = 0;
        }
      }

      // プレイヤーと敵の接触判定
      const isTouchingEnemy =
        player.x < enemy.x + enemy.width &&
        player.x + player.width > enemy.x &&
        player.y < enemy.y + enemy.height &&
        player.y + player.height > enemy.y;

      if (isTouchingEnemy) {
        const previousBottom = player.y + player.height - player.velocityY;
        const enemyStompLine = enemy.y + enemy.height * 0.6;
        if (player.velocityY > 0 && previousBottom <= enemyStompLine) {
          // 上から踏んだとき
          enemy.alive = false;
          player.velocityY = -8.5;
          score += 200;
          window.MaoriAudio.play("stomp");
        } else {
          // 横や下から当たったとき
          takeDamage(true);
        }
      }

      if (enemy.y > SCREEN_HEIGHT + 80) {
        enemy.alive = false;
      }
    }

    // カメラ位置の更新（プレイヤーが画面の左から38%付近に来るように追従）
    const targetCameraX = player.x - SCREEN_WIDTH * 0.38;
    const maxCameraX = Math.max(0, levelWidth - SCREEN_WIDTH);
    cameraX = Math.min(Math.max(cameraX, targetCameraX), maxCameraX);
  }

  // ==========================================
  // 6. 描画処理（毎フレーム画面に描く）
  // ==========================================
  function draw() {
    const currentStage = stages[currentStageIndex];
    const camX = Math.round(cameraX);

    // 空の背景グラデーション
    const skyGradient = ctx.createLinearGradient(0, 0, 0, SCREEN_HEIGHT);
    skyGradient.addColorStop(0, currentStage.skyTop);
    skyGradient.addColorStop(1, currentStage.skyBottom);
    ctx.fillStyle = skyGradient;
    ctx.fillRect(0, 0, SCREEN_WIDTH, SCREEN_HEIGHT);

    // 太陽
    ctx.fillStyle = currentStage.sun;
    ctx.beginPath();
    ctx.arc(SCREEN_WIDTH - 94, 78, 36, 0, 7);
    ctx.fill();

    // 雲
    ctx.fillStyle = "rgba(255,255,255,.9)";
    for (let i = 0; i < 10; i++) {
      let cloudX = (i * 340 - camX * 0.35) % (SCREEN_WIDTH + 260);
      if (cloudX < -260) {
        cloudX += SCREEN_WIDTH + 260;
      }
      const cloudY = 48 + (i % 3) * 42;
      ctx.beginPath();
      ctx.ellipse(cloudX + 48, cloudY + 17, 52, 19, 0, 0, 7);
      ctx.fill();
    }

    // 丘
    ctx.fillStyle = currentStage.hill;
    for (let i = 0; i < 8; i++) {
      let hillX = (i * 430 - camX * 0.55) % (SCREEN_WIDTH + 420);
      if (hillX < -420) {
        hillX += SCREEN_WIDTH + 420;
      }
      ctx.beginPath();
      ctx.ellipse(hillX + 180, SCREEN_HEIGHT - 60, 190, 120, 0, Math.PI, 7);
      ctx.fill();
    }

    // ブロック
    for (const block of blocks) {
      const drawX = block.x - camX;
      const drawY = block.y + block.bumpOffset;
      if (drawX + TILE_SIZE < 0 || drawX > SCREEN_WIDTH) {
        continue;
      }

      if (isSpriteReady(block.type)) {
        ctx.drawImage(sprites[block.type], drawX, drawY, TILE_SIZE, TILE_SIZE);
      } else if (block.type === "#") {
        ctx.fillStyle = "#a65c2c";
        ctx.fillRect(drawX, drawY, TILE_SIZE, TILE_SIZE);
        ctx.fillStyle = "#4cbe48";
        ctx.fillRect(drawX, drawY, TILE_SIZE, 14);
      } else if (block.type === "B") {
        ctx.fillStyle = "#c45428";
        ctx.fillRect(drawX, drawY, TILE_SIZE, TILE_SIZE);
        ctx.strokeStyle = "#782c14";
        ctx.strokeRect(drawX + 0.5, drawY + 0.5, TILE_SIZE - 1, TILE_SIZE - 1);
        ctx.beginPath();
        ctx.moveTo(drawX, drawY + 16);
        ctx.lineTo(drawX + TILE_SIZE, drawY + 16);
        ctx.moveTo(drawX, drawY + 32);
        ctx.lineTo(drawX + TILE_SIZE, drawY + 32);
        ctx.stroke();
      } else if (block.type === "?" || block.type === "U") {
        if (block.type === "U") {
          ctx.fillStyle = "#966c48";
        } else {
          ctx.fillStyle = "#f8b820";
        }
        ctx.fillRect(drawX + 2, drawY + 2, TILE_SIZE - 4, TILE_SIZE - 4);
        if (block.type === "?") {
          ctx.fillStyle = "#fff";
          ctx.font = "bold 30px sans-serif";
          ctx.textAlign = "center";
          ctx.fillText("?", drawX + 24, drawY + 35);
        }
      } else if (block.type === "P") {
        ctx.fillStyle = "#2ca840";
        ctx.fillRect(drawX + 4, drawY, TILE_SIZE - 8, TILE_SIZE);
        ctx.fillStyle = "#70dc80";
        ctx.fillRect(drawX + 11, drawY + 3, 7, TILE_SIZE - 6);
      } else if (block.type === "G") {
        ctx.fillStyle = "#464650";
        ctx.fillRect(drawX + 21, drawY, 6, TILE_SIZE);
        ctx.fillStyle = "#24be5a";
        ctx.beginPath();
        ctx.moveTo(drawX + 27, drawY + 4);
        ctx.lineTo(drawX + 45, drawY + 16);
        ctx.lineTo(drawX + 27, drawY + 28);
        ctx.fill();
      }
    }

    // コイン
    for (const coin of coins) {
      if (coin.taken) {
        continue;
      }
      if (isSpriteReady("o")) {
        const squash = 0.35 + 0.65 * Math.abs(Math.sin(frameCount * 0.08));
        ctx.drawImage(
          sprites.o,
          coin.x - camX - 15 * squash,
          coin.y - 15,
          30 * squash,
          30
        );
        continue;
      }
      const coinWidth = 18 + 8 * Math.abs(Math.sin(frameCount * 0.08));
      ctx.fillStyle = "#ffcd28";
      ctx.beginPath();
      ctx.ellipse(coin.x - camX, coin.y, coinWidth / 2, 14, 0, 0, 7);
      ctx.fill();
      ctx.strokeStyle = "#be820a";
      ctx.stroke();
    }

    // 敵
    for (const enemy of enemies) {
      if (!enemy.alive) {
        continue;
      }
      const drawX = enemy.x - camX;
      const drawY = enemy.y;
      if (isSpriteReady("enemy")) {
        ctx.drawImage(sprites.enemy, drawX, drawY, enemy.width, enemy.height);
        continue;
      }
      ctx.fillStyle = "#7e54c4";
      ctx.beginPath();
      ctx.ellipse(drawX + 20, drawY + 18, 20, 14, 0, 0, 7);
      ctx.fill();
      ctx.fillStyle = "#fff";
      ctx.beginPath();
      ctx.ellipse(drawX + 13, drawY + 16, 5, 6, 0, 0, 7);
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(drawX + 27, drawY + 16, 5, 6, 0, 0, 7);
      ctx.fill();
      ctx.fillStyle = "#000";
      ctx.beginPath();
      ctx.arc(drawX + 13, drawY + 17, 2, 0, 7);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(drawX + 27, drawY + 17, 2, 0, 7);
      ctx.fill();
    }

    // プレイヤー
    const playerDrawX = player.x - camX;
    const playerDrawY = player.y;
    if (invincibleFrames > 0 && Math.floor(frameCount / 4) % 2 === 0) {
      ctx.globalAlpha = 0.35;
    }

    if (isSpriteReady("player")) {
      ctx.save();
      if (!player.facingRight) {
        ctx.translate(playerDrawX + player.width, 0);
        ctx.scale(-1, 1);
        ctx.drawImage(sprites.player, 0, playerDrawY, player.width, player.height);
      } else {
        ctx.drawImage(sprites.player, playerDrawX, playerDrawY, player.width, player.height);
      }
      ctx.restore();
      ctx.globalAlpha = 1;
    } else {
      ctx.fillStyle = "#2846aa";
      ctx.fillRect(playerDrawX + 6, playerDrawY + 32, 10, 10);
      ctx.fillRect(playerDrawX + 20, playerDrawY + 32, 10, 10);
      ctx.fillStyle = "#5a3018";
      ctx.fillRect(playerDrawX + 4, playerDrawY + 41, 13, 5);
      ctx.fillRect(playerDrawX + 19, playerDrawY + 41, 13, 5);
      ctx.fillStyle = "#14a096";
      ctx.fillRect(playerDrawX + 5, playerDrawY + 18, 26, 18);
      ctx.fillStyle = "#ffcd9c";
      ctx.beginPath();
      ctx.arc(playerDrawX + 18, playerDrawY + 15, 12, 0, 7);
      ctx.fill();

      let eyeOffsetX = 13;
      if (player.facingRight) {
        eyeOffsetX = 23;
      }
      ctx.fillStyle = "#000";
      ctx.beginPath();
      ctx.arc(playerDrawX + eyeOffsetX, playerDrawY + 15, 2, 0, 7);
      ctx.fill();

      ctx.fillStyle = "#14a096";
      ctx.beginPath();
      ctx.arc(playerDrawX + 18, playerDrawY + 9, 14, Math.PI, 7);
      ctx.fill();

      let brimOffsetX = 2;
      if (player.facingRight) {
        brimOffsetX = 18;
      }
      ctx.fillRect(playerDrawX + brimOffsetX, playerDrawY + 7, 17, 5);

      ctx.fillStyle = "#fff";
      ctx.font = "bold 11px sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("M", playerDrawX + 18, playerDrawY + 8);
      ctx.globalAlpha = 1;
    }

    // 画面左上のスコア・情報表示
    ctx.fillStyle = "rgba(0,0,0,.35)";
    ctx.fillRect(14, 12, 560, 58);
    ctx.fillStyle = "#fff";
    ctx.textAlign = "left";
    ctx.font = "bold 20px sans-serif";
    ctx.fillText("MAORI  " + currentStage.name, 28, 38);

    const timeLeftSeconds = Math.max(0, Math.floor(timeLeftFrames / 60));
    let soundStatusText = "";
    if (window.MaoriAudio.isMuted()) {
      soundStatusText = "   Sound OFF";
    }
    ctx.font = "17px sans-serif";
    ctx.fillText(
      "Score " + score +
      "   Coins " + coinCount +
      "   Lives " + lives +
      "   Time " + timeLeftSeconds +
      soundStatusText,
      28,
      62
    );

    // ポーズ中の表示
    if (isPaused && !isGameOver && !isCleared) {
      ctx.fillStyle = "rgba(0,0,0,.45)";
      ctx.fillRect(0, 0, SCREEN_WIDTH, SCREEN_HEIGHT);
      ctx.fillStyle = "#fff";
      ctx.font = "bold 44px sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("PAUSE", SCREEN_WIDTH / 2, SCREEN_HEIGHT / 2);
    }

    // ゲームオーバー・クリア時の表示
    if (isGameOver || isCleared) {
      const isLastStage = currentStageIndex >= stages.length - 1;
      ctx.fillStyle = "rgba(0,0,0,.6)";
      ctx.fillRect(0, 0, SCREEN_WIDTH, SCREEN_HEIGHT);

      if (isCleared) {
        ctx.fillStyle = "#ffdc50";
      } else {
        ctx.fillStyle = "#ff6464";
      }
      ctx.font = "bold 52px sans-serif";
      ctx.textAlign = "center";

      let titleText = "GAME OVER";
      if (isCleared) {
        if (isLastStage) {
          titleText = "ALL CLEAR!";
        } else {
          titleText = "STAGE CLEAR!";
        }
      }
      ctx.fillText(titleText, SCREEN_WIDTH / 2, SCREEN_HEIGHT / 2 - 16);

      let guideText = "    Press R to retry";
      if (isCleared && !isLastStage) {
        guideText = "    Press Enter for next stage";
      }
      ctx.fillStyle = "#fff";
      ctx.font = "22px sans-serif";
      ctx.fillText("Score: " + score + guideText, SCREEN_WIDTH / 2, SCREEN_HEIGHT / 2 + 34);
    }
  }

  // ==========================================
  // 7. キーボード操作の設定
  // ==========================================
  addEventListener("keydown", function (event) {
    pressedKeys[event.code] = true;
    window.MaoriAudio.unlock();

    if (["ArrowLeft", "ArrowRight", "ArrowUp", "Space"].includes(event.code)) {
      event.preventDefault();
    }
    if (event.code === "KeyR") {
      retryStage();
    }
    if (event.code === "KeyP") {
      isPaused = !isPaused;
    }
    if (event.code === "KeyM") {
      window.MaoriAudio.toggleMute();
    }
    if (event.code === "Enter" && isCleared && currentStageIndex < stages.length - 1) {
      resetStage(currentStageIndex + 1, true);
    }
    if (["Space", "ArrowUp", "KeyW"].includes(event.code) && !event.repeat) {
      jumpBufferFrames = 9;
    }

    // 数字キーでステージ選択（4以降は自作ステージ）
    const digitMatch = /^Digit([1-9])$/.exec(event.code);
    if (digitMatch) {
      const selectedNumber = Number(digitMatch[1]);
      if (selectedNumber <= stages.length) {
        resetStage(selectedNumber - 1, false);
      }
    }
  });

  addEventListener("keyup", function (event) {
    pressedKeys[event.code] = false;
  });

  // ==========================================
  // 8. ゲームの開始処理
  // ==========================================
  const urlParams = new URLSearchParams(location.search);
  const startStageParam = Number(urlParams.get("stage"));
  let wantedStage = 0;
  if (Number.isInteger(startStageParam) && startStageParam >= 0) {
    wantedStage = startStageParam;
  }

  resetStage(Math.min(wantedStage, stages.length - 1), false);

  // 共有ステージ（stages.json）を読み込めたら差し替える。
  // ダブルクリックで開いた場合など読めないときは公式ステージのまま遊べる。
  if (window.fetch) {
    fetch("stages.json", { cache: "no-store" })
      .then(function (response) {
        if (response.ok) {
          return response.json();
        }
        return Promise.reject(new Error("no stages.json"));
      })
      .then(function (sharedStages) {
        const isValid =
          Array.isArray(sharedStages) &&
          sharedStages.length > 0 &&
          sharedStages.every(function (stage) {
            return stage && Array.isArray(stage.map);
          });

        if (isValid) {
          stages = sharedStages.concat(localStages);
          resetStage(Math.min(wantedStage, stages.length - 1), false);
        }
      })
      .catch(function () {
        // 公式ステージで続行
      });
  }

  function gameLoop() {
    update();
    draw();
    requestAnimationFrame(gameLoop);
  }
  gameLoop();
})();
