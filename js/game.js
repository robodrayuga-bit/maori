// ゲーム本体（動き・当たり判定・描画）を担当します。
// マップは js/stages.js、効果音は js/audio.js、見た目は css/style.css です。
(function () {
  "use strict";

  const TILE_SIZE = 48;
  const CANVAS_WIDTH = 960;
  const CANVAS_HEIGHT = 576;

  // ステージは3種類あります。
  // 1. 共有ステージ: stages.json（エディタから公開すると全員のゲームに反映される）
  // 2. 公式ステージ: js/stages.js（stages.json が読めないときの予備）
  // 3. 下書きステージ: エディタでこのブラウザに保存したもの（共有の後ろに追加）
  function loadLocalStages() {
    try {
      const rawCustomStages = localStorage.getItem("maori-custom-stages-v1") || "[]";
      const parsedStages = JSON.parse(rawCustomStages);
      if (Array.isArray(parsedStages)) {
        return parsedStages.filter(function (stage) {
          return stage && Array.isArray(stage.map);
        });
      }
    } catch (error) {
      // 保存データが壊れていても公式ステージで遊べるようにする
    }
    return [];
  }

  // 共有リンク（#stage=...）で送られてきたステージを復号する
  function loadSharedStageFromHash() {
    try {
      const hash = location.hash || "";
      const match = /#stage=([A-Za-z0-9_-]+)/.exec(hash);
      if (!match) {
        return null;
      }

      const base64 = match[1].replace(/-/g, "+").replace(/_/g, "/");
      const decodedJson = decodeURIComponent(escape(atob(base64)));
      const stage = JSON.parse(decodedJson);

      if (stage && Array.isArray(stage.map)) {
        return stage;
      }
    } catch (error) {
      // 壊れた共有リンクは無視する
    }
    return null;
  }

  // オリジナル画像（assets/ フォルダ）。読み込めない場合は図形描画に切り替わります。
  function createSpriteRegistry() {
    const sprites = {};
    const spriteDefinitions = [
      ["player", "assets/player.svg"],
      ["enemy", "assets/enemy.svg"],
      ["#", "assets/ground.svg"],
      ["B", "assets/brick.svg"],
      ["?", "assets/star-block.svg"],
      ["U", "assets/used-block.svg"],
      ["P", "assets/pipe.svg"],
      ["o", "assets/coin.svg"],
      ["G", "assets/flag.svg"],
      ["background", "assets/background.svg"]
    ];

    spriteDefinitions.forEach(function (entry) {
      const name = entry[0];
      const svgPath = entry[1];

      const svgImage = new Image();
      svgImage.src = svgPath;
      sprites[name] = svgImage;

      // GitHubの assets/ に同じ名前のPNG/JPGを置くと、そちらが優先されます。
      // 例: assets/player.png をアップロードすると主人公の画像が変わります。
      const fallbackPaths = [
        svgPath.replace(/\.svg$/, ".png"),
        svgPath.replace(/\.svg$/, ".jpg")
      ];

      function tryFallbackImage(index) {
        if (index >= fallbackPaths.length) {
          return;
        }
        const candidateImage = new Image();
        candidateImage.onload = function () {
          sprites[name] = candidateImage;
        };
        candidateImage.onerror = function () {
          tryFallbackImage(index + 1);
        };
        candidateImage.src = fallbackPaths[index];
      }

      tryFallbackImage(0);
    });

    return sprites;
  }

  const localStages = loadLocalStages();
  const sharedStageFromLink = loadSharedStageFromHash();
  let stages = window.MAORI_STAGES.concat(localStages);
  if (sharedStageFromLink) {
    stages.push(sharedStageFromLink);
  }

  const spriteImages = createSpriteRegistry();

  function isSpriteReady(name) {
    const image = spriteImages[name];
    return Boolean(image && image.complete && image.naturalWidth > 0);
  }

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
  let invincibleFrames = 0;
  let coyoteFrames = 0;
  let jumpBufferFrames = 0;
  let startX = 96;
  let startY = 300;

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
      w: 36,
      h: 44,
      vx: 0,
      vy: 0,
      ground: false,
      right: true
    };

    cameraX = 0;
    timeLeftFrames = 300 * 60;
    frameCount = 0;
    isGameOver = false;
    isCleared = false;
    isPaused = false;

    let maxCols = 0;
    const mapLines = stages[currentStageIndex].map;

    mapLines.forEach(function (line, row) {
      maxCols = Math.max(maxCols, line.length);

      Array.from(line).forEach(function (tileChar, col) {
        const x = col * TILE_SIZE;
        const y = row * TILE_SIZE;

        if ("#B?PG".includes(tileChar)) {
          blocks.push({ x: x, y: y, type: tileChar, bump: 0 });
        } else if (tileChar === "o") {
          coins.push({ x: x + 24, y: y + 24, taken: false });
        } else if (tileChar === "E") {
          const enemySpeed = -(0.9 + Math.min(currentStageIndex, 4) * 0.15);
          enemies.push({
            x: x + 4,
            y: y + 16,
            w: 40,
            h: 32,
            vx: enemySpeed,
            vy: 0,
            alive: true
          });
        } else if (tileChar === "S") {
          player.x = x;
          player.y = y;
          startX = x;
          startY = y;
        }
      });
    });

    levelWidth = maxCols * TILE_SIZE;
  }

  function retryStage() {
    score = stageStartScore;
    coinCount = stageStartCoins;
    lives = 3;
    resetStage(currentStageIndex, true);
  }

  // 敵に当たっても即ゲームオーバーにはせず、残機を1つ減らして無敵時間をつける
  function hurtPlayer(shouldBounce) {
    if (invincibleFrames > 0 || isGameOver || isCleared) {
      return;
    }
    lives -= 1;
    window.MaoriAudio.play("over");
    if (lives <= 0) {
      isGameOver = true;
      return;
    }
    invincibleFrames = 140;
    if (shouldBounce) {
      player.vy = -7.5;
    }
  }

  function isOverlappingTile(entity, block) {
    return (
      entity.x < block.x + TILE_SIZE &&
      entity.x + entity.w > block.x &&
      entity.y < block.y + TILE_SIZE &&
      entity.y + entity.h > block.y
    );
  }

  function updatePlayer() {
    const p = player;

    if (invincibleFrames > 0) invincibleFrames -= 1;
    if (jumpBufferFrames > 0) jumpBufferFrames -= 1;
    if (p.ground) {
      coyoteFrames = 7;
    } else if (coyoteFrames > 0) {
      coyoteFrames -= 1;
    }

    const moveSpeed = pressedKeys.Shift ? 6.8 : 4.4;
    p.vx = 0;
    if (pressedKeys.ArrowLeft || pressedKeys.KeyA) {
      p.vx = -moveSpeed;
      p.right = false;
    }
    if (pressedKeys.ArrowRight || pressedKeys.KeyD) {
      p.vx = moveSpeed;
      p.right = true;
    }

    // コヨーテタイム（崖を離れた直後でも跳べる）とジャンプ先行入力で操作をやさしくする
    if (jumpBufferFrames > 0 && (p.ground || coyoteFrames > 0)) {
      p.vy = -12.6;
      p.ground = false;
      coyoteFrames = 0;
      jumpBufferFrames = 0;
      window.MaoriAudio.play("jump");
    }

    // ジャンプボタンを離すと上昇が弱まる（小ジャンプができる）
    const isHoldingJumpWhileRising =
      p.vy < 0 && (pressedKeys.Space || pressedKeys.ArrowUp || pressedKeys.KeyW);
    const gravity = isHoldingJumpWhileRising ? 0.34 : 0.46;

    // ふんわり跳べるように重力を弱め、落下速度にも上限をつける
    p.vy = Math.min(p.vy + gravity, 10.5);

    // 横方向の移動と当たり判定
    p.x += p.vx;
    p.x = Math.max(cameraX, Math.min(p.x, levelWidth - p.w));
    for (const block of blocks) {
      if (block.type !== "G" && isOverlappingTile(p, block)) {
        p.x = p.vx > 0 ? block.x - p.w : block.x + TILE_SIZE;
      }
    }

    // 縦方向の移動と当たり判定
    p.y += p.vy;
    p.ground = false;
    for (const block of blocks) {
      if (block.type === "G" || !isOverlappingTile(p, block)) {
        continue;
      }
      if (p.vy > 0) {
        p.y = block.y - p.h;
        p.vy = 0;
        p.ground = true;
      } else if (p.vy < 0) {
        p.y = block.y + TILE_SIZE;
        p.vy = 0;
        if (block.type === "?") {
          block.type = "U";
          block.bump = -10;
          coinCount += 1;
          score += 200;
          window.MaoriAudio.play("coin");
        } else if (block.type === "B") {
          block.bump = -6;
          score += 50;
          window.MaoriAudio.play("bump");
        }
      }
    }

    // ブロックの跳ね上がりアニメーションを戻す
    blocks.forEach(function (block) {
      if (block.bump < 0) {
        block.bump += 1;
      }
    });

    // コイン取得判定
    coins.forEach(function (coin) {
      if (
        !coin.taken &&
        Math.abs(coin.x - (p.x + 18)) < 30 &&
        Math.abs(coin.y - (p.y + 22)) < 34
      ) {
        coin.taken = true;
        coinCount += 1;
        score += 100;
        window.MaoriAudio.play("coin");
      }
    });

    // ゴール判定
    const reachedGoal = blocks.some(function (block) {
      return block.type === "G" && isOverlappingTile(p, block);
    });
    if (reachedGoal) {
      isCleared = true;
      score += Math.max(0, Math.floor(timeLeftFrames / 60)) * 10;
      window.MaoriAudio.play("clear");
    }

    // 落下判定
    if (p.y > CANVAS_HEIGHT + 80 && !isGameOver) {
      lives -= 1;
      window.MaoriAudio.play("over");
      if (lives <= 0) {
        isGameOver = true;
      } else {
        // 落ちたらスタート地点に戻る（集めたコインとスコアはそのまま）
        p.x = startX;
        p.y = startY;
        p.vx = 0;
        p.vy = 0;
        cameraX = 0;
        invincibleFrames = 90;
      }
    }
  }

  function updateEnemies() {
    const p = player;

    for (const enemy of enemies) {
      if (!enemy.alive || Math.abs(enemy.x - p.x) > CANVAS_WIDTH) {
        continue;
      }

      enemy.vy = Math.min(enemy.vy + 0.45, 11);
      enemy.x += enemy.vx;
      for (const block of blocks) {
        if (block.type !== "G" && isOverlappingTile(enemy, block)) {
          enemy.x = enemy.vx < 0 ? block.x + TILE_SIZE : block.x - enemy.w;
          enemy.vx = -enemy.vx;
        }
      }

      enemy.y += enemy.vy;
      for (const block of blocks) {
        if (block.type !== "G" && enemy.vy > 0 && isOverlappingTile(enemy, block)) {
          enemy.y = block.y - enemy.h;
          enemy.vy = 0;
        }
      }

      const overlapsPlayer =
        p.x < enemy.x + enemy.w &&
        p.x + p.w > enemy.x &&
        p.y < enemy.y + enemy.h &&
        p.y + p.h > enemy.y;

      if (overlapsPlayer) {
        const stompedFromAbove = p.vy > 0 && p.y + p.h - p.vy <= enemy.y + enemy.h * 0.6;
        if (stompedFromAbove) {
          enemy.alive = false;
          p.vy = -8.5;
          score += 200;
          window.MaoriAudio.play("stomp");
        } else {
          hurtPlayer(true);
        }
      }

      if (enemy.y > CANVAS_HEIGHT + 80) {
        enemy.alive = false;
      }
    }
  }

  function update() {
    if (isGameOver || isCleared || isPaused) {
      return;
    }

    frameCount += 1;
    timeLeftFrames -= 1;
    if (timeLeftFrames <= 0) {
      isGameOver = true;
      window.MaoriAudio.play("over");
    }

    updatePlayer();
    updateEnemies();

    const targetCameraX = Math.max(cameraX, player.x - CANVAS_WIDTH * 0.38);
    cameraX = Math.min(targetCameraX, Math.max(0, levelWidth - CANVAS_WIDTH));
  }

  function drawBackground(stage, camX) {
    // 背景はドット絵タイルの繰り返し。assets/background.png を置くと差し替わります。
    if (isSpriteReady("background")) {
      const tileSize = 192;
      const offsetX = -Math.floor(camX * 0.3) % tileSize;
      for (let bx = offsetX - tileSize; bx < CANVAS_WIDTH; bx += tileSize) {
        for (let by = 0; by < CANVAS_HEIGHT; by += tileSize) {
          ctx.drawImage(spriteImages.background, bx, by, tileSize, tileSize);
        }
      }
      return;
    }

    const skyGradient = ctx.createLinearGradient(0, 0, 0, CANVAS_HEIGHT);
    skyGradient.addColorStop(0, stage.skyTop);
    skyGradient.addColorStop(1, stage.skyBottom);
    ctx.fillStyle = skyGradient;
    ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

    ctx.fillStyle = stage.sun;
    ctx.beginPath();
    ctx.arc(CANVAS_WIDTH - 94, 78, 36, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "rgba(255,255,255,.9)";
    for (let i = 0; i < 10; i += 1) {
      let cloudX = (i * 340 - camX * 0.35) % (CANVAS_WIDTH + 260);
      if (cloudX < -260) {
        cloudX += CANVAS_WIDTH + 260;
      }
      const cloudY = 48 + (i % 3) * 42;
      ctx.beginPath();
      ctx.ellipse(cloudX + 48, cloudY + 17, 52, 19, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.fillStyle = stage.hill;
    for (let i = 0; i < 8; i += 1) {
      let hillX = (i * 430 - camX * 0.55) % (CANVAS_WIDTH + 420);
      if (hillX < -420) {
        hillX += CANVAS_WIDTH + 420;
      }
      ctx.beginPath();
      ctx.ellipse(hillX + 180, CANVAS_HEIGHT - 60, 190, 120, 0, Math.PI, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawBlocks(camX) {
    for (const block of blocks) {
      const screenX = block.x - camX;
      const screenY = block.y + block.bump;
      if (screenX + TILE_SIZE < 0 || screenX > CANVAS_WIDTH) {
        continue;
      }

      if (isSpriteReady(block.type)) {
        ctx.drawImage(spriteImages[block.type], screenX, screenY, TILE_SIZE, TILE_SIZE);
      } else if (block.type === "#") {
        ctx.fillStyle = "#a65c2c";
        ctx.fillRect(screenX, screenY, TILE_SIZE, TILE_SIZE);
        ctx.fillStyle = "#4cbe48";
        ctx.fillRect(screenX, screenY, TILE_SIZE, 14);
      } else if (block.type === "B") {
        ctx.fillStyle = "#c45428";
        ctx.fillRect(screenX, screenY, TILE_SIZE, TILE_SIZE);
        ctx.strokeStyle = "#782c14";
        ctx.strokeRect(screenX + 0.5, screenY + 0.5, TILE_SIZE - 1, TILE_SIZE - 1);
        ctx.beginPath();
        ctx.moveTo(screenX, screenY + 16);
        ctx.lineTo(screenX + TILE_SIZE, screenY + 16);
        ctx.moveTo(screenX, screenY + 32);
        ctx.lineTo(screenX + TILE_SIZE, screenY + 32);
        ctx.stroke();
      } else if (block.type === "?" || block.type === "U") {
        ctx.fillStyle = block.type === "U" ? "#966c48" : "#f8b820";
        ctx.fillRect(screenX + 2, screenY + 2, TILE_SIZE - 4, TILE_SIZE - 4);
        if (block.type === "?") {
          ctx.fillStyle = "#fff";
          ctx.font = "bold 30px sans-serif";
          ctx.textAlign = "center";
          ctx.fillText("?", screenX + 24, screenY + 35);
        }
      } else if (block.type === "P") {
        ctx.fillStyle = "#2ca840";
        ctx.fillRect(screenX + 4, screenY, TILE_SIZE - 8, TILE_SIZE);
        ctx.fillStyle = "#70dc80";
        ctx.fillRect(screenX + 11, screenY + 3, 7, TILE_SIZE - 6);
      } else if (block.type === "G") {
        ctx.fillStyle = "#464650";
        ctx.fillRect(screenX + 21, screenY, 6, TILE_SIZE);
        ctx.fillStyle = "#24be5a";
        ctx.beginPath();
        ctx.moveTo(screenX + 27, screenY + 4);
        ctx.lineTo(screenX + 45, screenY + 16);
        ctx.lineTo(screenX + 27, screenY + 28);
        ctx.fill();
      }
    }
  }

  function drawCoins(camX) {
    const spinRatio = Math.abs(Math.sin(frameCount * 0.08));

    for (const coin of coins) {
      if (coin.taken) {
        continue;
      }
      if (isSpriteReady("o")) {
        const squash = 0.35 + 0.65 * spinRatio;
        ctx.drawImage(
          spriteImages.o,
          coin.x - camX - 15 * squash,
          coin.y - 15,
          30 * squash,
          30
        );
        continue;
      }

      const width = 18 + 8 * spinRatio;
      ctx.fillStyle = "#ffcd28";
      ctx.beginPath();
      ctx.ellipse(coin.x - camX, coin.y, width / 2, 14, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#be820a";
      ctx.stroke();
    }
  }

  function drawEnemies(camX) {
    for (const enemy of enemies) {
      if (!enemy.alive) {
        continue;
      }
      const screenX = enemy.x - camX;
      const screenY = enemy.y;

      if (isSpriteReady("enemy")) {
        ctx.drawImage(
          spriteImages.enemy,
          screenX,
          screenY + enemy.h - enemy.w,
          enemy.w,
          enemy.w
        );
        continue;
      }

      ctx.fillStyle = "#7e54c4";
      ctx.beginPath();
      ctx.ellipse(screenX + 20, screenY + 18, 20, 14, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = "#fff";
      ctx.beginPath();
      ctx.ellipse(screenX + 13, screenY + 16, 5, 6, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(screenX + 27, screenY + 16, 5, 6, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = "#000";
      ctx.beginPath();
      ctx.arc(screenX + 13, screenY + 17, 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(screenX + 27, screenY + 17, 2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawPlayer(camX) {
    const screenX = player.x - camX;
    const screenY = player.y;

    if (invincibleFrames > 0 && Math.floor(frameCount / 4) % 2 === 0) {
      ctx.globalAlpha = 0.35;
    }

    if (isSpriteReady("player")) {
      ctx.save();
      if (!player.right) {
        ctx.translate(screenX + player.w, 0);
        ctx.scale(-1, 1);
        ctx.drawImage(
          spriteImages.player,
          (player.w - player.h) / 2,
          screenY,
          player.h,
          player.h
        );
      } else {
        ctx.drawImage(
          spriteImages.player,
          screenX + (player.w - player.h) / 2,
          screenY,
          player.h,
          player.h
        );
      }
      ctx.restore();
      ctx.globalAlpha = 1;
      return;
    }

    ctx.fillStyle = "#2846aa";
    ctx.fillRect(screenX + 6, screenY + 32, 10, 10);
    ctx.fillRect(screenX + 20, screenY + 32, 10, 10);

    ctx.fillStyle = "#5a3018";
    ctx.fillRect(screenX + 4, screenY + 41, 13, 5);
    ctx.fillRect(screenX + 19, screenY + 41, 13, 5);

    ctx.fillStyle = "#14a096";
    ctx.fillRect(screenX + 5, screenY + 18, 26, 18);

    ctx.fillStyle = "#ffcd9c";
    ctx.beginPath();
    ctx.arc(screenX + 18, screenY + 15, 12, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "#000";
    ctx.beginPath();
    ctx.arc(screenX + (player.right ? 23 : 13), screenY + 15, 2, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "#14a096";
    ctx.beginPath();
    ctx.arc(screenX + 18, screenY + 9, 14, Math.PI, Math.PI * 2);
    ctx.fill();
    ctx.fillRect(screenX + (player.right ? 18 : 2), screenY + 7, 17, 5);

    ctx.fillStyle = "#fff";
    ctx.font = "bold 11px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("M", screenX + 18, screenY + 8);
    ctx.globalAlpha = 1;
  }

  function drawHud(stage) {
    const remainingSeconds = Math.max(0, Math.floor(timeLeftFrames / 60));
    const soundLabel = window.MaoriAudio.isMuted() ? "   Sound OFF" : "";

    ctx.fillStyle = "rgba(0,0,0,.35)";
    ctx.fillRect(14, 12, 560, 58);

    ctx.fillStyle = "#fff";
    ctx.textAlign = "left";
    ctx.font = "bold 20px sans-serif";
    ctx.fillText("MAORI  " + stage.name, 28, 38);

    ctx.font = "17px sans-serif";
    ctx.fillText(
      "Score " + score +
      "   Coins " + coinCount +
      "   Lives " + lives +
      "   Time " + remainingSeconds +
      soundLabel,
      28,
      62
    );
  }

  function drawOverlays() {
    if (isPaused && !isGameOver && !isCleared) {
      ctx.fillStyle = "rgba(0,0,0,.45)";
      ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
      ctx.fillStyle = "#fff";
      ctx.font = "bold 44px sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("PAUSE", CANVAS_WIDTH / 2, CANVAS_HEIGHT / 2);
    }

    if (isGameOver || isCleared) {
      const isLastStage = currentStageIndex >= stages.length - 1;
      const headingText = isCleared
        ? (isLastStage ? "ALL CLEAR!" : "STAGE CLEAR!")
        : "GAME OVER";
      const actionHint = isCleared && !isLastStage
        ? "    Press Enter for next stage"
        : "    Press R to retry";

      ctx.fillStyle = "rgba(0,0,0,.6)";
      ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

      ctx.fillStyle = isCleared ? "#ffdc50" : "#ff6464";
      ctx.font = "bold 52px sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(headingText, CANVAS_WIDTH / 2, CANVAS_HEIGHT / 2 - 16);

      ctx.fillStyle = "#fff";
      ctx.font = "22px sans-serif";
      ctx.fillText("Score: " + score + actionHint, CANVAS_WIDTH / 2, CANVAS_HEIGHT / 2 + 34);
    }
  }

  function draw() {
    const stage = stages[currentStageIndex];
    const camX = Math.round(cameraX);

    drawBackground(stage, camX);
    drawBlocks(camX);
    drawCoins(camX);
    drawEnemies(camX);
    drawPlayer(camX);
    drawHud(stage);
    drawOverlays();
  }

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
      const selectedStageIndex = Number(digitMatch[1]) - 1;
      if (selectedStageIndex < stages.length) {
        resetStage(selectedStageIndex, false);
      }
    }
  });

  addEventListener("keyup", function (event) {
    pressedKeys[event.code] = false;
  });

  const stageParam = Number(new URLSearchParams(location.search).get("stage"));
  const initialStageIndex = sharedStageFromLink
    ? stages.length - 1
    : (Number.isInteger(stageParam) && stageParam >= 0 ? stageParam : 0);

  resetStage(Math.min(initialStageIndex, stages.length - 1), false);

  // 共有ステージ（stages.json）を読み込めたら差し替える。
  // ダブルクリックで開いた場合など読めないときは公式ステージのまま遊べる。
  if (window.fetch) {
    fetch("stages.json", { cache: "no-store" })
      .then(function (response) {
        return response.ok ? response.json() : Promise.reject(new Error("no stages.json"));
      })
      .then(function (sharedStages) {
        const isValidSharedList =
          Array.isArray(sharedStages) &&
          sharedStages.length > 0 &&
          sharedStages.every(function (stage) {
            return stage && Array.isArray(stage.map);
          });

        if (!isValidSharedList) {
          return;
        }

        stages = sharedStages.concat(localStages);
        if (sharedStageFromLink) {
          stages.push(sharedStageFromLink);
        }

        const targetIndex = sharedStageFromLink ? stages.length - 1 : initialStageIndex;
        resetStage(Math.min(targetIndex, stages.length - 1), false);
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

  requestAnimationFrame(gameLoop);
})();
