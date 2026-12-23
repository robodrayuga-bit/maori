// ゲーム本体（動き・当たり判定・描画）を担当します。
// マップは js/stages.js、効果音は js/audio.js、見た目は css/style.css です。
(function () {
  "use strict";
  const TILE = 48, W = 960, H = 576;
  // ステージは3種類あります。
  // 1. 共有ステージ: stages.json（エディタから公開すると全員のゲームに反映される）
  // 2. 公式ステージ: js/stages.js（stages.json が読めないときの予備）
  // 3. 下書きステージ: エディタでこのブラウザに保存したもの（共有の後ろに追加）
  let localStages = [];
  try {
    const custom = JSON.parse(localStorage.getItem("maori-custom-stages-v1") || "[]");
    if (Array.isArray(custom)) {
      localStages = custom.filter(s => s && Array.isArray(s.map));
    }
  } catch (e) { /* 保存データが壊れていても公式ステージで遊べるようにする */ }
  let STAGES = window.MAORI_STAGES.concat(localStages);
  // 共有リンク（#stage=...）で送られてきたステージ
  const sharedFromLink = { stage: null };
  try {
    const hash = location.hash || "";
    const decodeShare = text => JSON.parse(decodeURIComponent(escape(
      atob(text.replace(/-/g, "+").replace(/_/g, "/")))));
    const stageMatch = /#stage=([A-Za-z0-9_-]+)/.exec(hash);
    if (stageMatch) {
      const stage = decodeShare(stageMatch[1]);
      if (stage && Array.isArray(stage.map)) sharedFromLink.stage = stage;
    }
  } catch (e) { /* 壊れた共有リンクは無視する */ }
  if (sharedFromLink.stage) STAGES.push(sharedFromLink.stage);
  // オリジナル画像（assets/ フォルダ）。読み込めない場合は図形描画に切り替わります。
  const SPRITES = {};
  [["player", "assets/player.svg"], ["enemy", "assets/enemy.svg"],
   ["#", "assets/ground.svg"], ["B", "assets/brick.svg"],
   ["?", "assets/star-block.svg"], ["U", "assets/used-block.svg"],
   ["P", "assets/pipe.svg"], ["o", "assets/coin.svg"], ["G", "assets/flag.svg"],
   ["background", "assets/background.svg"]
  ].forEach(([name, src]) => {
    const img = new Image();
    img.src = src;
    SPRITES[name] = img;
    // GitHubの assets/ に同じ名前のPNG/JPGを置くと、そちらが優先されます。
    // 例: assets/player.png をアップロードすると主人公の画像が変わります。
    const uploaded = [src.replace(/\.svg$/, ".png"), src.replace(/\.svg$/, ".jpg")];
    const tryUploaded = index => {
      if (index >= uploaded.length) return;
      const candidate = new Image();
      candidate.onload = () => {
        SPRITES[name] = candidate;
      };
      candidate.onerror = () => tryUploaded(index + 1);
      candidate.src = uploaded[index];
    };
    tryUploaded(0);
  });
  const spriteReady = name => {
    const img = SPRITES[name];
    return img && img.complete && img.naturalWidth > 0;
  };
  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingEnabled = false;
  const keys = {};
  let blocks, coins, enemies, player, cameraX, levelWidth;
  let stageIndex = 0, coinCount = 0, score = 0;
  let stageStartScore = 0, stageStartCoins = 0;
  let timeLeft, frame, gameOver, cleared, paused = false;
  let lives = 3, invincible = 0, coyote = 0, jumpBuffer = 0;
  let startX = 96, startY = 300;

  function resetStage(index, keepTotals) {
    stageIndex = index;
    if (!keepTotals) { score = 0; coinCount = 0; lives = 3; }
    invincible = 0; coyote = 0; jumpBuffer = 0;
    stageStartScore = score;
    stageStartCoins = coinCount;
    blocks = []; coins = []; enemies = [];
    player = { x: 96, y: 300, w: 36, h: 44, vx: 0, vy: 0, ground: false, right: true };
    cameraX = 0; timeLeft = 300 * 60; frame = 0;
    gameOver = false; cleared = false; paused = false;
    let maxCols = 0;
    STAGES[stageIndex].map.forEach((line, row) => {
      maxCols = Math.max(maxCols, line.length);
      [...line].forEach((c, col) => {
        const x = col * TILE, y = row * TILE;
        if ("#B?PG".includes(c)) blocks.push({ x, y, type: c, bump: 0 });
        else if (c === "o") coins.push({ x: x + 24, y: y + 24, taken: false });
        else if (c === "E") enemies.push({ x: x + 4, y: y + 16, w: 40, h: 32, vx: -(0.9 + Math.min(stageIndex, 4) * 0.15), vy: 0, alive: true });
        else if (c === "S") { player.x = x; player.y = y; startX = x; startY = y; }
      });
    });
    levelWidth = maxCols * TILE;
  }

  function retryStage() {
    score = stageStartScore;
    coinCount = stageStartCoins;
    lives = 3;
    resetStage(stageIndex, true);
  }

  // 敵に当たっても即ゲームオーバーにはせず、残機を1つ減らして無敵時間をつける
  function hurt(bounce) {
    if (invincible > 0 || gameOver || cleared) return;
    lives--;
    window.MaoriAudio.play("over");
    if (lives <= 0) { gameOver = true; return; }
    invincible = 140;
    if (bounce) player.vy = -7.5;
  }

  const hit = (a, b) => a.x < b.x + TILE && a.x + a.w > b.x && a.y < b.y + TILE && a.y + a.h > b.y;

  function update() {
    if (gameOver || cleared || paused) return;
    frame++;
    if (--timeLeft <= 0) { gameOver = true; window.MaoriAudio.play("over"); }
    const p = player;
    if (invincible > 0) invincible--;
    if (jumpBuffer > 0) jumpBuffer--;
    if (player.ground) coyote = 7; else if (coyote > 0) coyote--;
    const speed = keys.Shift ? 6.8 : 4.4;
    p.vx = 0;
    if (keys.ArrowLeft || keys.KeyA) { p.vx = -speed; p.right = false; }
    if (keys.ArrowRight || keys.KeyD) { p.vx = speed; p.right = true; }
    // コヨーテタイム（崖を離れた直後でも跳べる）とジャンプ先行入力で操作をやさしくする
    if (jumpBuffer > 0 && (p.ground || coyote > 0)) {
      p.vy = -12.6; p.ground = false; coyote = 0; jumpBuffer = 0;
      window.MaoriAudio.play("jump");
    }
    // ジャンプボタンを離すと上昇が弱まる（小ジャンプができる）
    const rising = p.vy < 0 && (keys.Space || keys.ArrowUp || keys.KeyW);
    // ふんわり跳べるように重力を弱め、落下速度にも上限をつける
    p.vy = Math.min(p.vy + (rising ? 0.34 : 0.46), 10.5);

    p.x += p.vx;
    p.x = Math.max(cameraX, Math.min(p.x, levelWidth - p.w));
    for (const b of blocks) {
      if (b.type !== "G" && hit(p, b)) p.x = p.vx > 0 ? b.x - p.w : b.x + TILE;
    }
    p.y += p.vy;
    p.ground = false;
    for (const b of blocks) {
      if (b.type === "G" || !hit(p, b)) continue;
      if (p.vy > 0) { p.y = b.y - p.h; p.vy = 0; p.ground = true; }
      else if (p.vy < 0) {
        p.y = b.y + TILE; p.vy = 0;
        if (b.type === "?") {
          b.type = "U"; b.bump = -10; coinCount++; score += 200;
          window.MaoriAudio.play("coin");
        } else if (b.type === "B") {
          b.bump = -6; score += 50; window.MaoriAudio.play("bump");
        }
      }
    }
    blocks.forEach(b => { if (b.bump < 0) b.bump++; });
    coins.forEach(c => {
      if (!c.taken && Math.abs(c.x - (p.x + 18)) < 30 && Math.abs(c.y - (p.y + 22)) < 34) {
        c.taken = true; coinCount++; score += 100; window.MaoriAudio.play("coin");
      }
    });
    if (blocks.some(b => b.type === "G" && hit(p, b))) {
      cleared = true;
      score += Math.max(0, Math.floor(timeLeft / 60)) * 10;
      window.MaoriAudio.play("clear");
    }
    if (p.y > H + 80 && !gameOver) {
      lives--;
      window.MaoriAudio.play("over");
      if (lives <= 0) gameOver = true;
      else {
        // 落ちたらスタート地点に戻る（集めたコインとスコアはそのまま）
        p.x = startX; p.y = startY; p.vx = 0; p.vy = 0;
        cameraX = 0; invincible = 90;
      }
    }

    for (const e of enemies) {
      if (!e.alive || Math.abs(e.x - p.x) > W) continue;
      e.vy = Math.min(e.vy + 0.45, 11);
      e.x += e.vx;
      for (const b of blocks) {
        if (b.type !== "G" && hit(e, b)) { e.x = e.vx < 0 ? b.x + TILE : b.x - e.w; e.vx = -e.vx; }
      }
      e.y += e.vy;
      for (const b of blocks) {
        if (b.type !== "G" && e.vy > 0 && hit(e, b)) { e.y = b.y - e.h; e.vy = 0; }
      }
      if (p.x < e.x + e.w && p.x + p.w > e.x && p.y < e.y + e.h && p.y + p.h > e.y) {
        if (p.vy > 0 && p.y + p.h - p.vy <= e.y + e.h * 0.6) {
          e.alive = false; p.vy = -8.5; score += 200; window.MaoriAudio.play("stomp");
        } else {
          hurt(true);
        }
      }
      if (e.y > H + 80) e.alive = false;
    }
    cameraX = Math.min(Math.max(cameraX, p.x - W * 0.38), Math.max(0, levelWidth - W));
  }

  function draw() {
    const stage = STAGES[stageIndex];
    const cam = Math.round(cameraX);
    // 背景はドット絵タイルの繰り返し。assets/background.png を置くと差し替わります。
    if (spriteReady("background")) {
      const tile = 192;
      const offset = -Math.floor(cam * 0.3) % tile;
      for (let bx = offset - tile; bx < W; bx += tile) {
        for (let by = 0; by < H; by += tile) {
          ctx.drawImage(SPRITES.background, bx, by, tile, tile);
        }
      }
    } else {
      const sky = ctx.createLinearGradient(0, 0, 0, H);
      sky.addColorStop(0, stage.skyTop); sky.addColorStop(1, stage.skyBottom);
      ctx.fillStyle = sky; ctx.fillRect(0, 0, W, H);
    }
    for (const b of blocks) {
      if (b.type !== "G" && hit(p, b)) p.x = p.vx > 0 ? b.x - p.w : b.x + TILE;
    }
    p.y += p.vy;
    p.ground = false;
    for (const b of blocks) {
      if (b.type === "G" || !hit(p, b)) continue;
      if (p.vy > 0) { p.y = b.y - p.h; p.vy = 0; p.ground = true; }
      else if (p.vy < 0) {
        p.y = b.y + TILE; p.vy = 0;
        if (b.type === "?") {
          b.type = "U"; b.bump = -10; coinCount++; score += 200;
          window.MaoriAudio.play("coin");
        } else if (b.type === "B") {
          b.bump = -6; score += 50; window.MaoriAudio.play("bump");
        }
      }
    }
    blocks.forEach(b => { if (b.bump < 0) b.bump++; });
    coins.forEach(c => {
      if (!c.taken && Math.abs(c.x - (p.x + 18)) < 30 && Math.abs(c.y - (p.y + 22)) < 34) {
        c.taken = true; coinCount++; score += 100; window.MaoriAudio.play("coin");
      }
    });
    if (blocks.some(b => b.type === "G" && hit(p, b))) {
      cleared = true;
      score += Math.max(0, Math.floor(timeLeft / 60)) * 10;
      window.MaoriAudio.play("clear");
    }
    if (p.y > H + 80 && !gameOver) {
      lives--;
      window.MaoriAudio.play("over");
      if (lives <= 0) gameOver = true;
      else {
        // 落ちたらスタート地点に戻る（集めたコインとスコアはそのまま）
        p.x = startX; p.y = startY; p.vx = 0; p.vy = 0;
        cameraX = 0; invincible = 90;
      }
    }

    for (const e of enemies) {
      if (!e.alive || Math.abs(e.x - p.x) > W) continue;
      e.vy = Math.min(e.vy + 0.45, 11);
      e.x += e.vx;
      for (const b of blocks) {
        if (b.type !== "G" && hit(e, b)) { e.x = e.vx < 0 ? b.x + TILE : b.x - e.w; e.vx = -e.vx; }
      }
      e.y += e.vy;
      for (const b of blocks) {
        if (b.type !== "G" && e.vy > 0 && hit(e, b)) { e.y = b.y - e.h; e.vy = 0; }
      }
      if (p.x < e.x + e.w && p.x + p.w > e.x && p.y < e.y + e.h && p.y + p.h > e.y) {
        if (p.vy > 0 && p.y + p.h - p.vy <= e.y + e.h * 0.6) {
          e.alive = false; p.vy = -8.5; score += 200; window.MaoriAudio.play("stomp");
        } else {
          hurt(true);
        }
      }
      if (e.y > H + 80) e.alive = false;
    }
    cameraX = Math.min(Math.max(cameraX, p.x - W * 0.38), Math.max(0, levelWidth - W));
  }

  function draw() {
    const stage = STAGES[stageIndex];
    const cam = Math.round(cameraX);
    const sky = ctx.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, stage.skyTop); sky.addColorStop(1, stage.skyBottom);
    ctx.fillStyle = sky; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = stage.sun; ctx.beginPath(); ctx.arc(W - 94, 78, 36, 0, 7); ctx.fill();
    ctx.fillStyle = "rgba(255,255,255,.9)";
    for (let i = 0; i < 10; i++) {
      let x = (i * 340 - cam * 0.35) % (W + 260); if (x < -260) x += W + 260;
      const y = 48 + (i % 3) * 42;
      ctx.beginPath(); ctx.ellipse(x + 48, y + 17, 52, 19, 0, 0, 7); ctx.fill();
    }
    ctx.fillStyle = stage.hill;
    for (let i = 0; i < 8; i++) {
      let x = (i * 430 - cam * 0.55) % (W + 420); if (x < -420) x += W + 420;
      ctx.beginPath(); ctx.ellipse(x + 180, H - 60, 190, 120, 0, Math.PI, 7); ctx.fill();
    }
    for (const b of blocks) {
      const x = b.x - cam, y = b.y + b.bump;
      if (x + TILE < 0 || x > W) continue;
      if (spriteReady(b.type)) {
        ctx.drawImage(SPRITES[b.type], x, y, TILE, TILE);
      } else if (b.type === "#") {
        ctx.fillStyle = "#a65c2c"; ctx.fillRect(x, y, TILE, TILE);
        ctx.fillStyle = "#4cbe48"; ctx.fillRect(x, y, TILE, 14);
      } else if (b.type === "B") {
        ctx.fillStyle = "#c45428"; ctx.fillRect(x, y, TILE, TILE);
        ctx.strokeStyle = "#782c14"; ctx.strokeRect(x + .5, y + .5, TILE - 1, TILE - 1);
        ctx.beginPath(); ctx.moveTo(x, y + 16); ctx.lineTo(x + TILE, y + 16);
        ctx.moveTo(x, y + 32); ctx.lineTo(x + TILE, y + 32); ctx.stroke();
      } else if (b.type === "?" || b.type === "U") {
        ctx.fillStyle = b.type === "U" ? "#966c48" : "#f8b820";
        ctx.fillRect(x + 2, y + 2, TILE - 4, TILE - 4);
        if (b.type === "?") {
          ctx.fillStyle = "#fff"; ctx.font = "bold 30px sans-serif";
          ctx.textAlign = "center"; ctx.fillText("?", x + 24, y + 35);
        }
      } else if (b.type === "P") {
        ctx.fillStyle = "#2ca840"; ctx.fillRect(x + 4, y, TILE - 8, TILE);
        ctx.fillStyle = "#70dc80"; ctx.fillRect(x + 11, y + 3, 7, TILE - 6);
      } else if (b.type === "G") {
        ctx.fillStyle = "#464650"; ctx.fillRect(x + 21, y, 6, TILE);
        ctx.fillStyle = "#24be5a"; ctx.beginPath();
        ctx.moveTo(x + 27, y + 4); ctx.lineTo(x + 45, y + 16); ctx.lineTo(x + 27, y + 28); ctx.fill();
      }
    }
    for (const c of coins) {
      if (c.taken) continue;
      if (spriteReady("o")) {
        const squash = 0.35 + 0.65 * Math.abs(Math.sin(frame * 0.08));
        ctx.drawImage(SPRITES.o, c.x - cam - 15 * squash, c.y - 15, 30 * squash, 30);
        continue;
      }
      const w = 18 + 8 * Math.abs(Math.sin(frame * 0.08));
      ctx.fillStyle = "#ffcd28"; ctx.beginPath();
      ctx.ellipse(c.x - cam, c.y, w / 2, 14, 0, 0, 7); ctx.fill();
      ctx.strokeStyle = "#be820a"; ctx.stroke();
    }
    for (const e of enemies) {
      if (!e.alive) continue;
      const x = e.x - cam, y = e.y;
      if (spriteReady("enemy")) {
        ctx.drawImage(SPRITES.enemy, x, y + e.h - e.w, e.w, e.w);
        continue;
      }
      ctx.fillStyle = "#7e54c4"; ctx.beginPath();
      ctx.ellipse(x + 20, y + 18, 20, 14, 0, 0, 7); ctx.fill();
      ctx.fillStyle = "#fff";
      ctx.beginPath(); ctx.ellipse(x + 13, y + 16, 5, 6, 0, 0, 7); ctx.fill();
      ctx.beginPath(); ctx.ellipse(x + 27, y + 16, 5, 6, 0, 0, 7); ctx.fill();
      ctx.fillStyle = "#000";
      ctx.beginPath(); ctx.arc(x + 13, y + 17, 2, 0, 7); ctx.fill();
      ctx.beginPath(); ctx.arc(x + 27, y + 17, 2, 0, 7); ctx.fill();
    }
    const p = player, x = p.x - cam, y = p.y;
    if (invincible > 0 && Math.floor(frame / 4) % 2 === 0) ctx.globalAlpha = 0.35;
    if (spriteReady("player")) {
      ctx.save();
      if (!p.right) {
        ctx.translate(x + p.w, 0);
        ctx.scale(-1, 1);
        ctx.drawImage(SPRITES.player, (p.w - p.h) / 2, y, p.h, p.h);
      } else {
        ctx.drawImage(SPRITES.player, x + (p.w - p.h) / 2, y, p.h, p.h);
      }
      ctx.restore();
      ctx.globalAlpha = 1;
    } else {
    ctx.fillStyle = "#2846aa"; ctx.fillRect(x + 6, y + 32, 10, 10); ctx.fillRect(x + 20, y + 32, 10, 10);
    ctx.fillStyle = "#5a3018"; ctx.fillRect(x + 4, y + 41, 13, 5); ctx.fillRect(x + 19, y + 41, 13, 5);
    ctx.fillStyle = "#14a096"; ctx.fillRect(x + 5, y + 18, 26, 18);
    ctx.fillStyle = "#ffcd9c"; ctx.beginPath(); ctx.arc(x + 18, y + 15, 12, 0, 7); ctx.fill();
    ctx.fillStyle = "#000"; ctx.beginPath(); ctx.arc(x + (p.right ? 23 : 13), y + 15, 2, 0, 7); ctx.fill();
    ctx.fillStyle = "#14a096"; ctx.beginPath(); ctx.arc(x + 18, y + 9, 14, Math.PI, 7); ctx.fill();
    ctx.fillRect(x + (p.right ? 18 : 2), y + 7, 17, 5);
    ctx.fillStyle = "#fff"; ctx.font = "bold 11px sans-serif"; ctx.textAlign = "center";
    ctx.fillText("M", x + 18, y + 8);
    ctx.globalAlpha = 1;
    }

    ctx.fillStyle = "rgba(0,0,0,.35)"; ctx.fillRect(14, 12, 560, 58);
    ctx.fillStyle = "#fff"; ctx.textAlign = "left";
    ctx.font = "bold 20px sans-serif"; ctx.fillText("MAORI  " + stage.name, 28, 38);
    ctx.font = "17px sans-serif";
    ctx.fillText("Score " + score + "   Coins " + coinCount + "   Lives " + lives +
      "   Time " + Math.max(0, Math.floor(timeLeft / 60)) +
      (window.MaoriAudio.isMuted() ? "   Sound OFF" : ""), 28, 62);

    if (paused && !gameOver && !cleared) {
      ctx.fillStyle = "rgba(0,0,0,.45)"; ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = "#fff"; ctx.font = "bold 44px sans-serif"; ctx.textAlign = "center";
      ctx.fillText("PAUSE", W / 2, H / 2);
    }
    if (gameOver || cleared) {
      const last = stageIndex >= STAGES.length - 1;
      ctx.fillStyle = "rgba(0,0,0,.6)"; ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = cleared ? "#ffdc50" : "#ff6464";
      ctx.font = "bold 52px sans-serif"; ctx.textAlign = "center";
      ctx.fillText(cleared ? (last ? "ALL CLEAR!" : "STAGE CLEAR!") : "GAME OVER", W / 2, H / 2 - 16);
      ctx.fillStyle = "#fff"; ctx.font = "22px sans-serif";
      ctx.fillText("Score: " + score + (cleared && !last
        ? "    Press Enter for next stage"
        : "    Press R to retry"), W / 2, H / 2 + 34);
    }
  }

  addEventListener("keydown", e => {
    keys[e.code] = true;
    window.MaoriAudio.unlock();
    if (["ArrowLeft", "ArrowRight", "ArrowUp", "Space"].includes(e.code)) e.preventDefault();
    if (e.code === "KeyR") retryStage();
    if (e.code === "KeyP") paused = !paused;
    if (e.code === "KeyM") window.MaoriAudio.toggleMute();
    if (e.code === "Enter" && cleared && stageIndex < STAGES.length - 1) {
      resetStage(stageIndex + 1, true);
    }
    if (["Space", "ArrowUp", "KeyW"].includes(e.code) && !e.repeat) jumpBuffer = 9;
    // 数字キーでステージ選択（4以降は自作ステージ）
    const num = /^Digit([1-9])$/.exec(e.code);
    if (num && Number(num[1]) <= STAGES.length) resetStage(Number(num[1]) - 1, false);
  });
  addEventListener("keyup", e => { keys[e.code] = false; });

  const startParam = Number(new URLSearchParams(location.search).get("stage"));
  const wantedStage = sharedFromLink.stage
    ? STAGES.length - 1
    : (Number.isInteger(startParam) && startParam >= 0 ? startParam : 0);
  resetStage(Math.min(wantedStage, STAGES.length - 1), false);
  // 共有ステージ（stages.json）を読み込めたら差し替える。
  // ダブルクリックで開いた場合など読めないときは公式ステージのまま遊べる。
  if (window.fetch) {
    fetch("stages.json", { cache: "no-store" })
      .then(r => (r.ok ? r.json() : Promise.reject(new Error("no stages.json"))))
      .then(shared => {
        if (Array.isArray(shared) && shared.length &&
            shared.every(s => s && Array.isArray(s.map))) {
          STAGES = shared.concat(localStages);
          if (sharedFromLink.stage) STAGES.push(sharedFromLink.stage);
          resetStage(Math.min(
            sharedFromLink.stage ? STAGES.length - 1 : wantedStage,
            STAGES.length - 1), false);
        }
      })
      .catch(() => { /* 公式ステージで続行 */ });
  }
  (function loop() { update(); draw(); requestAnimationFrame(loop); })();
})();
