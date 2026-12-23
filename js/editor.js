// 管理者用ステージエディタ（editor.html）です。
//
// ステージの置き場所は2つあります。
// - 共有ステージ: リポジトリの stages.json。全員のゲームに表示されます。
//   編集・削除・追加は「全員に公開」で GitHub API 経由で stages.json を更新します。
// - 下書きステージ: このブラウザの localStorage。自分だけ遊べます。
(function () {
  "use strict";
  var COLS = 90, ROWS = 12, VIEW_COLS = 30, TILE = 32;
  var STORAGE_KEY = "maori-custom-stages-v1";
  var TOKEN_KEY = "maori-github-token";
  var REPO = "robodrayuga-bit/maori";
  var BUILTIN = window.MAORI_STAGES;
  var THEMES = BUILTIN.map(function (s) {
    return { skyTop: s.skyTop, skyBottom: s.skyBottom, hill: s.hill, sun: s.sun };
  });
  var TOOLS = [
    ["#", "地面"], ["B", "レンガ"], ["?", "星ブロック"], ["P", "土管"],
    ["o", "コイン"], ["E", "敵"], ["G", "ゴール"], ["S", "スタート"], [" ", "消す"]
  ];
  var COLORS = {
    "#": "#a65c2c", "B": "#c45428", "?": "#f8b820", "P": "#2ca840",
    "o": "#ffcd28", "E": "#7e54c4", "G": "#24be5a", "S": "#14a096"
  };
  var SPRITE_SRC = {
    "#": "assets/ground.svg", "B": "assets/brick.svg", "?": "assets/star-block.svg",
    "P": "assets/pipe.svg", "o": "assets/coin.svg", "E": "assets/enemy.svg",
    "G": "assets/flag.svg", "S": "assets/player.svg"
  };
  var sprites = {};
  Object.keys(SPRITE_SRC).forEach(function (ch) {
    var img = new Image();
    img.src = SPRITE_SRC[ch];
    img.onload = function () { draw(); };
    sprites[ch] = img;
    // GitHubの assets/ に置いたPNG/JPGがあればそちらを表示する
    [SPRITE_SRC[ch].replace(/\.svg$/, ".png"),
     SPRITE_SRC[ch].replace(/\.svg$/, ".jpg")].forEach(function (src) {
      var candidate = new Image();
      candidate.onload = function () { sprites[ch] = candidate; draw(); };
      candidate.src = src;
    });
  });

  function $(id) { return document.getElementById(id); }
  var canvas = $("editorCanvas"), ctx = canvas.getContext("2d");
  var tool = "#", scrollCol = 0, painting = false, paintValue = null;
  var sharedStages = BUILTIN.slice();
  // 編集中ステージの出どころ: kind は "shared" / "custom" / "new"
  var current = null, origin = { kind: "new", index: -1 };

  function loadCustom() {
    try {
      var list = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
      return Array.isArray(list) ? list.filter(function (s) { return s && Array.isArray(s.map); }) : [];
    } catch (e) { return []; }
  }
  function saveCustom(list) { localStorage.setItem(STORAGE_KEY, JSON.stringify(list)); }
  function blankMap() {
    var rows = [];
    for (var r = 0; r < ROWS; r++) {
      var line = "";
      for (var c = 0; c < COLS; c++) line += r >= 8 ? "#" : " ";
      rows.push(line.split(""));
    }
    rows[7][2] = "S";
    for (var g = 5; g < ROWS; g++) rows[g][80] = "G";
    return rows.map(function (line) { return line.join(""); });
  }
  function normalize(stage) {
    var map = [];
    for (var r = 0; r < ROWS; r++) {
      var line = (stage.map[r] || "").slice(0, COLS);
      while (line.length < COLS) line += " ";
      map.push(line);
    }
    var theme = THEMES[0];
    for (var i = 0; i < THEMES.length; i++) {
      if (THEMES[i].skyTop === stage.skyTop) theme = THEMES[i];
    }
    return {
      name: stage.name || "自作ステージ",
      skyTop: theme.skyTop, skyBottom: theme.skyBottom,
      hill: theme.hill, sun: theme.sun, map: map
    };
  }
  function setStatus(msg) { $("status").textContent = msg; }

  function refreshSelect(selectedValue) {
    var select = $("stageSelect");
    select.innerHTML = "";
    sharedStages.forEach(function (s, i) {
      var opt = document.createElement("option");
      opt.value = "shared:" + i;
      opt.textContent = "共有: " + (s.name || "ステージ" + (i + 1));
      select.appendChild(opt);
    });
    loadCustom().forEach(function (s, i) {
      var opt = document.createElement("option");
      opt.value = "custom:" + i;
      opt.textContent = "下書き: " + (s.name || "自作ステージ");
      select.appendChild(opt);
    });
    if (selectedValue) select.value = selectedValue;
  }

  function loadStage(stage, kind, index) {
    current = normalize(JSON.parse(JSON.stringify(stage)));
    origin = { kind: kind, index: index };
    $("stageName").value = current.name;
    for (var i = 0; i < THEMES.length; i++) {
      if (THEMES[i].skyTop === current.skyTop) $("themeSelect").value = String(i);
    }
    draw();
  }

  function draw() {
    if (!current) return;
    ctx.fillStyle = current.skyBottom;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    for (var r = 0; r < ROWS; r++) {
      for (var c = 0; c < VIEW_COLS; c++) {
        var ch = current.map[r][scrollCol + c];
        var x = c * TILE, y = r * TILE;
        if (ch !== " ") {
          var img = sprites[ch];
          if (img && img.complete && img.naturalWidth > 0) {
            ctx.drawImage(img, x + 1, y + 1, TILE - 2, TILE - 2);
          } else {
            ctx.fillStyle = COLORS[ch] || "#888";
            ctx.fillRect(x + 1, y + 1, TILE - 2, TILE - 2);
            ctx.fillStyle = "#fff";
            ctx.font = "bold 15px sans-serif";
            ctx.textAlign = "center";
            ctx.fillText(ch, x + TILE / 2, y + TILE / 2 + 5);
          }
        }
        ctx.strokeStyle = "rgba(255,255,255,.35)";
        ctx.strokeRect(x + .5, y + .5, TILE - 1, TILE - 1);
      }
    }
    $("scrollLabel").textContent = (scrollCol + 1) + "〜" + (scrollCol + VIEW_COLS) + " 列目 / 全" + COLS + "列";
  }

  function paintAt(event) {
    var rect = canvas.getBoundingClientRect();
    var scaleX = canvas.width / rect.width, scaleY = canvas.height / rect.height;
    var col = scrollCol + Math.floor((event.clientX - rect.left) * scaleX / TILE);
    var row = Math.floor((event.clientY - rect.top) * scaleY / TILE);
    if (col < 0 || col >= COLS || row < 0 || row >= ROWS) return;
    var value = event.button === 2 || paintValue === " " ? " " : tool;
    var grid = current.map.map(function (line) { return line.split(""); });
    if (value === "S") {
      grid.forEach(function (line) {
        line.forEach(function (ch, i) { if (ch === "S") line[i] = " "; });
      });
    }
    grid[row][col] = value;
    current.map = grid.map(function (line) { return line.join(""); });
    draw();
  }

  function validate() {
    var text = current.map.join("");
    if ((text.match(/S/g) || []).length !== 1) return "スタート（S）を1つ置いてください。";
    if ((text.match(/G/g) || []).length === 0) return "ゴール（G）を置いてください。";
    return "";
  }
  function collect() {
    var theme = THEMES[Number($("themeSelect").value)] || THEMES[0];
    return {
      name: $("stageName").value.trim() || "自作ステージ",
      skyTop: theme.skyTop, skyBottom: theme.skyBottom,
      hill: theme.hill, sun: theme.sun, map: current.map.slice()
    };
  }

  // 下書きに保存して、下書き一覧の中の番号を返す。失敗したら -1。
  function saveDraft() {
    var problem = validate();
    if (problem) { setStatus(problem); return -1; }
    var list = loadCustom();
    var stage = collect();
    var idx;
    if (origin.kind === "custom" && origin.index < list.length) {
      list[origin.index] = stage;
      idx = origin.index;
    } else {
      list.push(stage);
      idx = list.length - 1;
    }
    saveCustom(list);
    origin = { kind: "custom", index: idx };
    current = normalize(stage);
    refreshSelect("custom:" + idx);
    setStatus("下書きに保存しました。ゲームで数字キー「" + (sharedStages.length + idx + 1) + "」を押すとこのステージで遊べます。");
    return idx;
  }

  // --- GitHub へ公開（stages.json を更新） ---
  function getToken() {
    // 貼り付けで混ざった空白・改行を取り除く
    var token = $("tokenInput").value.replace(/\s+/g, "");
    if (token) localStorage.setItem(TOKEN_KEY, token);
    return token;
  }
  // リポジトリのファイルを1つ更新して公開する（stages.json / sprites.json 共通）
  function publishFile(path, contentText, message) {
    var token = getToken();
    if (!token) {
      setStatus("公開にはGitHubトークンが必要です。下の欄に貼ってください。");
      return Promise.resolve(false);
    }
    var api = "https://api.github.com/repos/" + REPO + "/contents/" + path;
    var headers = {
      "Authorization": "Bearer " + token,
      "Accept": "application/vnd.github+json"
    };
    setStatus("公開中です…");
    return fetch(api + "?ref=main", { headers: headers })
      .then(function (r) {
        if (r.status === 404) return { sha: null };
        if (!r.ok) {
          return r.json().catch(function () { return {}; }).then(function (body) {
            throw new Error("GitHubの確認に失敗しました（" + r.status +
              (body.message ? ": " + body.message : "") +
              "）。トークンが正しいか、期限が切れていないか確認してください。");
          });
        }
        return r.json();
      })
      .then(function (info) {
        var body = {
          message: message,
          content: btoa(unescape(encodeURIComponent(contentText))),
          branch: "main"
        };
        if (info.sha) body.sha = info.sha;
        return fetch(api, {
          method: "PUT",
          headers: Object.assign({ "Content-Type": "application/json" }, headers),
          body: JSON.stringify(body)
        });
      })
      .then(function (r) {
        if (!r.ok) {
          return r.json().catch(function () { return {}; }).then(function (body) {
            throw new Error("公開に失敗しました（" + r.status +
              (body.message ? ": " + body.message : "") +
              "）。トークンの対象リポジトリが robodrayuga-bit/maori で、Contents が Read and write になっているか確認してください。");
          });
        }
        return true;
      })
      .catch(function (e) {
        setStatus(e.message || "公開に失敗しました。");
        return false;
      });
  }

  function publishStages(nextShared, message) {
    return publishFile("stages.json", JSON.stringify(nextShared, null, 2) + "\n", message)
      .then(function (ok) {
        if (ok) sharedStages = nextShared;
        return ok;
      });
  }
  // ドット絵エディタ（下のモジュール）から公開機能を使うための入口
  window.MaoriEditorPublish = { publishFile: publishFile, setStatus: setStatus };

  function publishCurrent() {
    var problem = validate();
    if (problem) { setStatus(problem); return; }
    var stage = collect();
    var next = sharedStages.slice();
    var idx;
    if (origin.kind === "shared" && origin.index < next.length) {
      next[origin.index] = stage;
      idx = origin.index;
    } else {
      next.push(stage);
      idx = next.length - 1;
    }
    publishStages(next, "Update shared Maori stages from editor").then(function (ok) {
      if (!ok) return;
      origin = { kind: "shared", index: idx };
      current = normalize(stage);
      refreshSelect("shared:" + idx);
      setStatus("全員に公開しました。リンク先に反映されるまで1分ほどかかることがあります。");
    });
  }

  function deleteCurrent() {
    if (origin.kind === "custom") {
      var list = loadCustom();
      list.splice(origin.index, 1);
      saveCustom(list);
      refreshSelect("shared:0");
      if (sharedStages.length) loadStage(sharedStages[0], "shared", 0);
      setStatus("下書きステージを削除しました。");
      return;
    }
    if (origin.kind !== "shared") {
      setStatus("まだ保存されていないステージです。削除するものはありません。");
      return;
    }
    if (sharedStages.length <= 1) {
      setStatus("共有ステージが1つだけなので削除できません。先に別のステージを公開してください。");
      return;
    }
    if (!window.confirm("共有ステージ「" + current.name + "」を削除して、全員のゲームから消しますか？")) return;
    var next = sharedStages.slice();
    next.splice(origin.index, 1);
    publishStages(next, "Delete a shared Maori stage from editor").then(function (ok) {
      if (!ok) return;
      refreshSelect("shared:0");
      loadStage(sharedStages[0], "shared", 0);
      setStatus("共有ステージを削除して公開しました。反映まで1分ほどかかることがあります。");
    });
  }

  // パレット
  var palette = $("palette");
  TOOLS.forEach(function (pair) {
    var btn = document.createElement("button");
    btn.type = "button";
    btn.className = "tool" + (pair[0] === tool ? " active" : "");
    btn.textContent = pair[0] === " " ? pair[1] : pair[0] + " " + pair[1];
    btn.addEventListener("click", function () {
      tool = pair[0];
      palette.querySelectorAll(".tool").forEach(function (b) { b.classList.remove("active"); });
      btn.classList.add("active");
    });
    palette.appendChild(btn);
  });

  canvas.addEventListener("pointerdown", function (e) {
    painting = true;
    paintValue = e.button === 2 ? " " : tool;
    canvas.setPointerCapture(e.pointerId);
    paintAt(e);
  });
  canvas.addEventListener("pointermove", function (e) { if (painting) paintAt(e); });
  canvas.addEventListener("pointerup", function () { painting = false; paintValue = null; });
  canvas.addEventListener("contextmenu", function (e) { e.preventDefault(); });

  $("scroll").addEventListener("input", function () {
    scrollCol = Number($("scroll").value);
    draw();
  });
  $("stageSelect").addEventListener("change", function () {
    var parts = $("stageSelect").value.split(":");
    var idx = Number(parts[1]);
    if (parts[0] === "shared") loadStage(sharedStages[idx], "shared", idx);
    else loadStage(loadCustom()[idx], "custom", idx);
    setStatus("");
  });
  $("newBtn").addEventListener("click", function () {
    loadStage({ name: "自作ステージ", map: blankMap() }, "new", -1);
    setStatus("新しいステージを作っています。「下書きに保存」か「全員に公開」で追加されます。");
  });
  $("saveBtn").addEventListener("click", saveDraft);
  $("testBtn").addEventListener("click", function () {
    var idx = saveDraft();
    if (idx >= 0) location.href = "index.html?stage=" + (sharedStages.length + idx);
  });
  $("deleteBtn").addEventListener("click", deleteCurrent);
  // トークンなしで共有できるリンク（ステージのデータをURLに入れる）
  function encodeShare(data) {
    return btoa(unescape(encodeURIComponent(JSON.stringify(data))))
      .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }
  function copyShareLink(hash, label) {
    var url = location.origin + location.pathname.replace(/editor\.html$/, "index.html") + hash;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url).then(function () {
        setStatus(label + "の共有リンクをコピーしました。友達に送ると、そのまま遊べます。");
      }, function () { window.prompt(label + "の共有リンクです。コピーしてください。", url); });
    } else {
      window.prompt(label + "の共有リンクです。コピーしてください。", url);
    }
  }
  window.MaoriShareLink = { encode: encodeShare, copy: copyShareLink };
  $("shareStageBtn").addEventListener("click", function () {
    var problem = validate();
    if (problem) { setStatus(problem); return; }
    copyShareLink("#stage=" + encodeShare(collect()), "ステージ");
  });
  $("publishBtn").addEventListener("click", publishCurrent);
  $("tokenCheckBtn").addEventListener("click", function () {
    var token = getToken();
    if (!token) { setStatus("トークンが入力されていません。"); return; }
    if (token.indexOf("github_pat_") !== 0 && token.indexOf("ghp_") !== 0) {
      setStatus("トークンの形が違います。github_pat_ で始まる文字列を貼ってください。");
      return;
    }
    setStatus("トークンを確認中です…");
    fetch("https://api.github.com/repos/" + REPO, {
      headers: {
        "Authorization": "Bearer " + token,
        "Accept": "application/vnd.github+json"
      }
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (body) {
        if (!r.ok) {
          setStatus("トークン確認に失敗しました（" + r.status +
            (body.message ? ": " + body.message : "") + "）。作り直してみてください。");
          return;
        }
        if (body.permissions && body.permissions.push) {
          setStatus("トークンは使えます。maori リポジトリへの書き込み権限があります。");
        } else {
          setStatus("トークンは読めますが、書き込み権限がありません。対象リポジトリと Contents の Read and write を確認してください。");
        }
      });
    }).catch(function () {
      setStatus("GitHubに接続できませんでした。ネット接続を確認してください。");
    });
  });
  $("exportBtn").addEventListener("click", function () {
    var problem = validate();
    if (problem) { setStatus(problem); return; }
    var json = JSON.stringify(collect(), null, 2);
    $("jsonBox").value = json;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(json).then(function () {
        setStatus("JSONをコピーしました。");
      }, function () { setStatus("下の欄のJSONをコピーしてください。"); });
    } else {
      setStatus("下の欄のJSONをコピーしてください。");
    }
  });
  $("downloadBtn").addEventListener("click", function () {
    var problem = validate();
    if (problem) { setStatus(problem); return; }
    var blob = new Blob([JSON.stringify(collect(), null, 2)], { type: "application/json" });
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "maori-stage.json";
    a.click();
    URL.revokeObjectURL(a.href);
  });
  $("importBtn").addEventListener("click", function () {
    try {
      var data = JSON.parse($("jsonBox").value);
      var stage = Array.isArray(data) ? data[0] : data;
      if (!stage || !Array.isArray(stage.map)) throw new Error("bad format");
      loadStage(stage, "new", -1);
      setStatus("読み込みました。「下書きに保存」か「全員に公開」で追加されます。");
    } catch (e) {
      setStatus("JSONを読み込めませんでした。形式を確認してください。");
    }
  });

  // トークンはこのブラウザにだけ保存する
  try { $("tokenInput").value = localStorage.getItem(TOKEN_KEY) || ""; } catch (e) {}

  refreshSelect("shared:0");
  loadStage(sharedStages[0], "shared", 0);
  // 共有ステージの最新版を読み込む
  if (window.fetch) {
    fetch("stages.json", { cache: "no-store" })
      .then(function (r) { return r.ok ? r.json() : Promise.reject(new Error("no stages.json")); })
      .then(function (shared) {
        if (Array.isArray(shared) && shared.length &&
            shared.every(function (s) { return s && Array.isArray(s.map); })) {
          sharedStages = shared;
          refreshSelect("shared:0");
          loadStage(sharedStages[0], "shared", 0);
        }
      })
      .catch(function () { /* 公式ステージで続行 */ });
  }
})();

// ドット絵エディタ: キャラやブロックの画像を自分たちで描いて差し替えます。
// 保存先はブラウザ（下書き）と sprites.json（全員に公開）の2つです。
(function () {
  "use strict";
  var SPRITE_KEY = "maori-custom-sprites-v1";
  var DEFS = {
    "player": { label: "主人公", cols: 18, rows: 22, src: "assets/player.svg" },
    "enemy": { label: "敵", cols: 20, rows: 16, src: "assets/enemy.svg" },
    "#": { label: "地面", cols: 24, rows: 24, src: "assets/ground.svg" },
    "B": { label: "レンガ", cols: 24, rows: 24, src: "assets/brick.svg" },
    "?": { label: "星ブロック", cols: 24, rows: 24, src: "assets/star-block.svg" },
    "U": { label: "使用済みブロック", cols: 24, rows: 24, src: "assets/used-block.svg" },
    "P": { label: "土管", cols: 24, rows: 24, src: "assets/pipe.svg" },
    "o": { label: "コイン", cols: 18, rows: 18, src: "assets/coin.svg" },
    "G": { label: "旗", cols: 24, rows: 24, src: "assets/flag.svg" }
  };
  var PALETTE = ["#000000", "#ffffff", "#e63b2e", "#ff7a28", "#ffcd28", "#58be60",
    "#14a096", "#2c7be5", "#2846aa", "#7e54c4", "#ff8fb5", "#a65c2c",
    "#5a3018", "#ffcd9c", "#8a8f98", "#17365d"];
  function $(id) { return document.getElementById(id); }
  var canvas = $("spriteCanvas"), ctx = canvas.getContext("2d");
  var currentKey = "player", grid = [], tool = "pen", color = "#14a096", painting = false;
  var sharedSprites = {};   // sprites.json の内容（全員共通）
  var localSprites = loadLocal();

  function loadLocal() {
    try {
      var data = JSON.parse(localStorage.getItem(SPRITE_KEY) || "{}");
      return data && typeof data === "object" ? data : {};
    } catch (e) { return {}; }
  }
  function setStatus(msg) { $("spriteStatus").textContent = msg; }
  function def() { return DEFS[currentKey]; }
  function blankGrid() {
    var g = [];
    for (var r = 0; r < def().rows; r++) {
      var line = [];
      for (var c = 0; c < def().cols; c++) line.push(null);
      g.push(line);
    }
    return g;
  }
  function cellSize() {
    return Math.floor(Math.min(432 / def().cols, 528 / def().rows));
  }
  function draw() {
    var size = cellSize();
    canvas.width = size * def().cols;
    canvas.height = size * def().rows;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    for (var r = 0; r < def().rows; r++) {
      for (var c = 0; c < def().cols; c++) {
        if (grid[r][c]) {
          ctx.fillStyle = grid[r][c];
          ctx.fillRect(c * size, r * size, size, size);
        }
        ctx.strokeStyle = "rgba(23,54,93,.18)";
        ctx.strokeRect(c * size + .5, r * size + .5, size - 1, size - 1);
      }
    }
  }
  function toHex(v) {
    var s = Math.max(0, Math.min(255, v)).toString(16);
    return s.length === 1 ? "0" + s : s;
  }
  // 画像（元のSVGや取り込んだ写真）をドット絵グリッドに変換する
  function imageToGrid(img) {
    var off = document.createElement("canvas");
    off.width = def().cols;
    off.height = def().rows;
    var octx = off.getContext("2d");
    octx.drawImage(img, 0, 0, def().cols, def().rows);
    var data;
    try {
      data = octx.getImageData(0, 0, def().cols, def().rows).data;
    } catch (e) {
      grid = blankGrid();
      draw();
      return;
    }
    grid = blankGrid();
    for (var r = 0; r < def().rows; r++) {
      for (var c = 0; c < def().cols; c++) {
        var i = (r * def().cols + c) * 4;
        if (data[i + 3] > 40) {
          grid[r][c] = "#" + toHex(data[i]) + toHex(data[i + 1]) + toHex(data[i + 2]);
        }
      }
    }
    draw();
  }
  function loadSprite(key) {
    currentKey = key;
    grid = blankGrid();
    draw();
    var candidates = [];
    if (localSprites[key]) candidates.push(localSprites[key]);
    if (sharedSprites[key]) candidates.push(sharedSprites[key]);
    candidates.push(DEFS[key].src.replace(/\.svg$/, ".png"));
    candidates.push(DEFS[key].src.replace(/\.svg$/, ".jpg"));
    candidates.push(DEFS[key].src);
    var tryNext = function (index) {
      if (index >= candidates.length) return;
      var img = new Image();
      img.onload = function () { if (currentKey === key) imageToGrid(img); };
      img.onerror = function () { tryNext(index + 1); };
      img.src = candidates[index];
    };
    tryNext(0);
  }
  function gridToDataUrl() {
    var scale = 4;
    var off = document.createElement("canvas");
    off.width = def().cols * scale;
    off.height = def().rows * scale;
    var octx = off.getContext("2d");
    for (var r = 0; r < def().rows; r++) {
      for (var c = 0; c < def().cols; c++) {
        if (grid[r][c]) {
          octx.fillStyle = grid[r][c];
          octx.fillRect(c * scale, r * scale, scale, scale);
        }
      }
    }
    return off.toDataURL("image/png");
  }
  function saveLocal() {
    localSprites[currentKey] = gridToDataUrl();
    try {
      localStorage.setItem(SPRITE_KEY, JSON.stringify(localSprites));
      setStatus(def().label + "の画像を保存しました。ゲームを開き直すと反映されます。");
      return true;
    } catch (e) {
      setStatus("保存できませんでした。ブラウザの保存容量を確認してください。");
      return false;
    }
  }
  function floodFill(startC, startR, value) {
    var target = grid[startR][startC];
    if (target === value) return;
    var stack = [[startC, startR]];
    while (stack.length) {
      var pos = stack.pop(), c = pos[0], r = pos[1];
      if (c < 0 || r < 0 || c >= def().cols || r >= def().rows) continue;
      if (grid[r][c] !== target) continue;
      grid[r][c] = value;
      stack.push([c + 1, r], [c - 1, r], [c, r + 1], [c, r - 1]);
    }
  }
  function paintAt(event) {
    var rect = canvas.getBoundingClientRect();
    var size = cellSize();
    var col = Math.floor((event.clientX - rect.left) * canvas.width / rect.width / size);
    var row = Math.floor((event.clientY - rect.top) * canvas.height / rect.height / size);
    if (col < 0 || row < 0 || col >= def().cols || row >= def().rows) return;
    var value = tool === "eraser" || event.button === 2 ? null : color;
    if (tool === "fill") floodFill(col, row, value);
    else grid[row][col] = value;
    draw();
  }

  // 色パレット
  var palette = $("spritePalette");
  PALETTE.forEach(function (hex) {
    var btn = document.createElement("button");
    btn.type = "button";
    btn.className = "swatch" + (hex === color ? " active" : "");
    btn.style.background = hex;
    btn.title = hex;
    btn.addEventListener("click", function () {
      color = hex;
      $("spriteColor").value = hex;
      palette.querySelectorAll(".swatch").forEach(function (b) { b.classList.remove("active"); });
      btn.classList.add("active");
      if (tool === "eraser") setTool("pen");
    });
    palette.appendChild(btn);
  });
  $("spriteColor").addEventListener("input", function () {
    color = $("spriteColor").value;
    if (tool === "eraser") setTool("pen");
  });

  function setTool(next) {
    tool = next;
    $("spritePenBtn").classList.toggle("active", next === "pen");
    $("spriteEraserBtn").classList.toggle("active", next === "eraser");
    $("spriteFillBtn").classList.toggle("active", next === "fill");
  }
  $("spritePenBtn").addEventListener("click", function () { setTool("pen"); });
  $("spriteEraserBtn").addEventListener("click", function () { setTool("eraser"); });
  $("spriteFillBtn").addEventListener("click", function () { setTool("fill"); });

  canvas.addEventListener("pointerdown", function (e) {
    painting = true;
    canvas.setPointerCapture(e.pointerId);
    paintAt(e);
  });
  canvas.addEventListener("pointermove", function (e) { if (painting && tool !== "fill") paintAt(e); });
  canvas.addEventListener("pointerup", function () { painting = false; });
  canvas.addEventListener("contextmenu", function (e) { e.preventDefault(); });

  $("spriteSelect").addEventListener("change", function () {
    loadSprite($("spriteSelect").value);
    setStatus("");
  });
  $("spriteSaveBtn").addEventListener("click", saveLocal);
  $("spriteClearBtn").addEventListener("click", function () {
    grid = blankGrid();
    draw();
  });
  $("spriteResetBtn").addEventListener("click", function () {
    delete localSprites[currentKey];
    try { localStorage.setItem(SPRITE_KEY, JSON.stringify(localSprites)); } catch (e) {}
    var img = new Image();
    img.onload = function () { imageToGrid(img); };
    img.src = sharedSprites[currentKey] || def().src;
    setStatus(def().label + "を元の画像に戻しました（保存済みの下書きも消しました）。");
  });
  $("spritePublishBtn").addEventListener("click", function () {
    if (!saveLocal()) return;
    var next = Object.assign({}, sharedSprites, localSprites);
    window.MaoriEditorPublish.publishFile(
      "sprites.json",
      JSON.stringify(next, null, 2) + "\n",
      "Update Maori sprites from editor"
    ).then(function (ok) {
      if (!ok) {
        setStatus("公開できませんでした。上の公開欄のメッセージを確認してください。");
        return;
      }
      sharedSprites = next;
      setStatus("画像を全員に公開しました。リンク先に反映されるまで1分ほどかかることがあります。");
    });
  });
  $("shareSpriteBtn").addEventListener("click", function () {
    if (!saveLocal()) return;
    var data = Object.assign({}, sharedSprites, localSprites);
    window.MaoriShareLink.copy("#sprites=" + window.MaoriShareLink.encode(data), "画像");
  });
  $("spriteFile").addEventListener("change", function () {
    var file = $("spriteFile").files && $("spriteFile").files[0];
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function () {
      var img = new Image();
      img.onload = function () {
        imageToGrid(img);
        setStatus("画像を取り込んでドット絵化しました。直したら「この画像を保存」を押してください。");
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });

  loadSprite("player");
  // 全員共通の画像（sprites.json）があれば読み込む
  if (window.fetch) {
    fetch("sprites.json", { cache: "no-store" })
      .then(function (r) { return r.ok ? r.json() : Promise.reject(new Error("no sprites.json")); })
      .then(function (data) {
        if (data && typeof data === "object") {
          sharedSprites = data;
          if (!localSprites[currentKey]) loadSprite(currentKey);
        }
      })
      .catch(function () { /* 元の画像で続行 */ });
  }
})();
