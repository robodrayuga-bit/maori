(function () {
  "use strict";

  const TILE_SIZE = 48;
  const SCREEN_WIDTH = 960;
  const SCREEN_HEIGHT = 576;
  const GRAVITY = 0.65;
  const MOVE_SPEED = 5;
  const JUMP_POWER = -13.5;

  const stages = window.MAORI_STAGES;
  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");

  const pressedKeys = {};
  let blocks = [];
  let coins = [];
  let enemies = [];
  let player = null;

  let currentStageIndex = 0;
  let stageWidth = 0;
  let cameraX = 0;
  let coinCount = 0;
  let score = 0;
  let isGameOver = false;
  let isStageCleared = false;

  const BLOCK_COLORS = {
    "#": "#a65c2c", // 地面
    B: "#c45428",   // レンガ
    "?": "#f8b820", // ハテナブロック
    U: "#966c48",   // 使用済みブロック
    P: "#2ca840",   // 土管
    G: "#24be5a",   // ゴール
  };

  function loadStage(stageIndex) {
    currentStageIndex = stageIndex;
    blocks = [];
    coins = [];
    enemies = [];
    cameraX = 0;
    isGameOver = false;
    isStageCleared = false;

    player = {
      x: 96,
      y: 300,
      width: 36,
      height: 44,
      vx: 0,
      vy: 0,
      onGround: false,
    };

    const stage = stages[currentStageIndex];
    let maxColumns = 0;

    stage.map.forEach((rowText, rowIndex) => {
      maxColumns = Math.max(maxColumns, rowText.length);

      [...rowText].forEach((symbol, colIndex) => {
        const x = colIndex * TILE_SIZE;
        const y = rowIndex * TILE_SIZE;

        if (symbol in BLOCK_COLORS) {
          blocks.push({ x, y, type: symbol });
        } else if (symbol === "o") {
          coins.push({ x: x + TILE_SIZE / 2, y: y + TILE_SIZE / 2, collected: false });
        } else if (symbol === "E") {
          enemies.push({
            x: x + 4,
            y: y + 16,
            width: 40,
            height: 32,
            vx: -1.5,
            vy: 0,
            alive: true,
          });
        } else if (symbol === "S") {
          player.x = x;
          player.y = y;
        }
      });
    });

    stageWidth = maxColumns * TILE_SIZE;
  }

  function isOverlappingTile(entity, block) {
    return (
      entity.x < block.x + TILE_SIZE &&
      entity.x + entity.width > block.x &&
      entity.y < block.y + TILE_SIZE &&
      entity.y + entity.height > block.y
    );
  }

  function isOverlappingRect(a, b) {
    return (
      a.x < b.x + b.width &&
      a.x + a.width > b.x &&
      a.y < b.y + b.height &&
      a.y + a.height > b.y
    );
  }

  function isMoveRightPressed() {
    return Boolean(pressedKeys.ArrowRight || pressedKeys.KeyD);
  }

  function isMoveLeftPressed() {
    return Boolean(pressedKeys.ArrowLeft || pressedKeys.KeyA);
  }

  function isJumpPressed() {
    return Boolean(pressedKeys.Space || pressedKeys.ArrowUp || pressedKeys.KeyW);
  }

  function updatePlayer() {
    const moveDirection = (isMoveRightPressed() ? 1 : 0) - (isMoveLeftPressed() ? 1 : 0);
    player.vx = moveDirection * MOVE_SPEED;

    if (isJumpPressed() && player.onGround) {
      player.vy = JUMP_POWER;
      player.onGround = false;
      window.MaoriAudio.play("jump");
    }

    player.vy = Math.min(player.vy + GRAVITY, 14);

    // 横方向の移動と衝突判定
    player.x = Math.max(cameraX, Math.min(player.x + player.vx, stageWidth - player.width));
    for (const block of blocks) {
      if (block.type === "G") continue;
      if (isOverlappingTile(player, block)) {
        player.x = player.vx > 0 ? block.x - player.width : block.x + TILE_SIZE;
      }
    }

    // 縦方向の移動と衝突判定
    player.y += player.vy;
    player.onGround = false;
    for (const block of blocks) {
      if (block.type === "G") continue;
      if (!isOverlappingTile(player, block)) continue;

      if (player.vy > 0) {
        player.y = block.y - player.height;
        player.vy = 0;
        player.onGround = true;
      } else if (player.vy < 0) {
        player.y = block.y + TILE_SIZE;
        player.vy = 0;
        if (block.type === "?") {
          block.type = "U";
          coinCount += 1;
          score += 200;
          window.MaoriAudio.play("coin");
        }
      }
    }

    // ゴール・落下判定
    const reachedGoal = blocks.some((block) => block.type === "G" && isOverlappingTile(player, block));
    if (reachedGoal) {
      isStageCleared = true;
      window.MaoriAudio.play("clear");
    } else if (player.y > SCREEN_HEIGHT + 80) {
      isGameOver = true;
      window.MaoriAudio.play("over");
    }
  }

  function updateCoins() {
    const playerCenterX = player.x + player.width / 2;
    const playerCenterY = player.y + player.height / 2;

    for (const coin of coins) {
      if (coin.collected) continue;
      const nearX = Math.abs(coin.x - playerCenterX) < 30;
      const nearY = Math.abs(coin.y - playerCenterY) < 34;
      if (nearX && nearY) {
        coin.collected = true;
        coinCount += 1;
        score += 100;
        window.MaoriAudio.play("coin");
      }
    }
  }

  function updateEnemies() {
    for (const enemy of enemies) {
      if (!enemy.alive) continue;

      enemy.vy = Math.min(enemy.vy + 0.6, 13);
      enemy.x += enemy.vx;

      for (const block of blocks) {
        if (block.type === "G") continue;
        if (isOverlappingTile(enemy, block)) {
          enemy.x = enemy.vx < 0 ? block.x + TILE_SIZE : block.x - enemy.width;
          enemy.vx *= -1;
        }
      }

      enemy.y += enemy.vy;
      for (const block of blocks) {
        if (block.type === "G") continue;
        if (enemy.vy > 0 && isOverlappingTile(enemy, block)) {
          enemy.y = block.y - enemy.height;
          enemy.vy = 0;
        }
      }

      if (isOverlappingRect(player, enemy)) {
        const previousBottom = player.y + player.height - player.vy;
        const stompedFromAbove = player.vy > 0 && previousBottom <= enemy.y + enemy.height * 0.6;

        if (stompedFromAbove) {
          enemy.alive = false;
          player.vy = -8.5;
          score += 200;
          window.MaoriAudio.play("stomp");
        } else {
          isGameOver = true;
          window.MaoriAudio.play("over");
        }
      }
    }
  }

  function updateCamera() {
    const targetCameraX = player.x - SCREEN_WIDTH * 0.38;
    const maxCameraX = Math.max(0, stageWidth - SCREEN_WIDTH);
    cameraX = Math.min(Math.max(cameraX, targetCameraX), maxCameraX);
  }

  function update() {
    if (isGameOver || isStageCleared) return;
    updatePlayer();
    updateCoins();
    updateEnemies();
    updateCamera();
  }

  function drawBlocks(cameraOffset) {
    for (const block of blocks) {
      const screenX = block.x - cameraOffset;
      if (screenX + TILE_SIZE < 0 || screenX > SCREEN_WIDTH) continue;
      ctx.fillStyle = BLOCK_COLORS[block.type] || "#888888";
      ctx.fillRect(screenX, block.y, TILE_SIZE, TILE_SIZE);
    }
  }

  function drawCoins(cameraOffset) {
    ctx.fillStyle = "#ffcd28";
    for (const coin of coins) {
      if (coin.collected) continue;
      ctx.beginPath();
      ctx.arc(coin.x - cameraOffset, coin.y, 12, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawEnemies(cameraOffset) {
    ctx.fillStyle = "#7e54c4";
    for (const enemy of enemies) {
      if (!enemy.alive) continue;
      ctx.fillRect(enemy.x - cameraOffset, enemy.y, enemy.width, enemy.height);
    }
  }

  function drawPlayer(cameraOffset) {
    ctx.fillStyle = "#14a096";
    ctx.fillRect(player.x - cameraOffset, player.y, player.width, player.height);
  }

  function drawHud() {
    ctx.fillStyle = "#ffffff";
    ctx.font = "20px sans-serif";
    ctx.textAlign = "left";
    ctx.fillText(`Score: ${score}  Coins: ${coinCount}`, 20, 36);
  }

  function drawOverlay() {
    if (!isGameOver && !isStageCleared) return;

    ctx.fillStyle = "rgba(0, 0, 0, 0.6)";
    ctx.fillRect(0, 0, SCREEN_WIDTH, SCREEN_HEIGHT);

    ctx.fillStyle = isStageCleared ? "#ffdc50" : "#ff6464";
    ctx.font = "bold 48px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(isStageCleared ? "CLEAR!" : "GAME OVER", SCREEN_WIDTH / 2, SCREEN_HEIGHT / 2);

    ctx.fillStyle = "#ffffff";
    ctx.font = "20px sans-serif";
    const guideText = isStageCleared ? "Enter: Next / R: Retry" : "R: Retry";
    ctx.fillText(guideText, SCREEN_WIDTH / 2, SCREEN_HEIGHT / 2 + 40);
  }

  function draw() {
    const cameraOffset = Math.round(cameraX);
    ctx.fillStyle = stages[currentStageIndex].skyTop;
    ctx.fillRect(0, 0, SCREEN_WIDTH, SCREEN_HEIGHT);

    drawBlocks(cameraOffset);
    drawCoins(cameraOffset);
    drawEnemies(cameraOffset);
    drawPlayer(cameraOffset);
    drawHud();
    drawOverlay();
  }

  window.addEventListener("keydown", (event) => {
    pressedKeys[event.code] = true;
    window.MaoriAudio.unlock();

    if (["ArrowLeft", "ArrowRight", "ArrowUp", "Space"].includes(event.code)) {
      event.preventDefault();
    }
    if (event.code === "KeyR") {
      loadStage(currentStageIndex);
    }
    if (event.code === "Enter" && isStageCleared && currentStageIndex < stages.length - 1) {
      loadStage(currentStageIndex + 1);
    }
  });

  window.addEventListener("keyup", (event) => {
    pressedKeys[event.code] = false;
  });

  loadStage(0);

  function gameLoop() {
    update();
    draw();
    requestAnimationFrame(gameLoop);
  }
  requestAnimationFrame(gameLoop);
})();
