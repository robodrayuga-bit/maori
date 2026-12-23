// 管理者用ステージエディタ（editor.html）です。
// 作ったステージはブラウザの localStorage に保存され、ゲーム側（js/game.js）が
// 公式ステージの後ろに追加して読み込みます。
(function () {
  "use strict";
  var COLS = 90, ROWS = 12, VIEW_COLS = 30, TILE = 32;
  var STORAGE_KEY = "maori-custom-stages-v1";
  var BUILTIN = window.MAORI_STAGES;
  var THEMES = BUILTIN.map(function (s) {
    return { skyTop: s.skyTop, skyBottom: s.skyBottom, hill: s.hill, sun: s.sun };
  });
  var TOOLS = [
    ["#", "地面"], ["B", "レンガ"], ["?", "？ブロック"], ["P", "土管"],
    ["o", "コイン"], ["E", "敵"], ["G", "ゴール"], ["S", "スタート"], [" ", "消す"]
  ];
  var COLORS = {
    "#": "#a65c2c", "B": "#c45428", "?": "#f8b820", "P": "#2ca840",
    "o": "#ffcd28", "E": "#7e54c4", "G": "#24be5a", "S": "#14a096"
  };

  function $(id) { return document.getElementById(id); }
  var canvas = $("editorCanvas"), ctx = canvas.getContext("2d");
  var tool = "#", scrollCol = 0, painting = false, paintValue = null;
  // 編集中のステージ。customIndex が -1 なら公式ステージのコピー（保存時に新規追加）
  var current = null, customIndex = -1;

  function loadCustom() {
    try {
      var list = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
      return Array.isArray(list) ? list.filter(function (s) { return s && Array.isArray(s.map); }) : [];
    } catch (e) { return []; }
  }
  function saveCustom(list) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
  }
  function blankMap() {
    var rows = [];
    for (var r = 0; r < ROWS; r++) {
      var line = "";
      for (var c = 0; c < COLS; c++) line += r >= 8 ? "#" : " ";
      rows.push(line);
    }
    rows = rows.map(function (line) { return line.split(""); });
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
    BUILTIN.forEach(function (s, i) {
      var opt = document.createElement("option");
      opt.value = "builtin:" + i;
      opt.textContent = "公式: " + s.name + "（コピーして編集）";
      select.appendChild(opt);
    });
    loadCustom().forEach(function (s, i) {
      var opt = document.createElement("option");
      opt.value = "custom:" + i;
      opt.textContent = "自作: " + (s.name || "自作ステージ");
      select.appendChild(opt);
    });
    if (selectedValue) select.value = selectedValue;
  }

  function loadStage(stage, idx) {
    current = normalize(JSON.parse(JSON.stringify(stage)));
    customIndex = idx;
    $("stageName").value = current.name;
    for (var i = 0; i < THEMES.length; i++) {
      if (THEMES[i].skyTop === current.skyTop) $("themeSelect").value = String(i);
    }
    draw();
  }

  function draw() {
    ctx.fillStyle = current.skyBottom;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    for (var r = 0; r < ROWS; r++) {
      for (var c = 0; c < VIEW_COLS; c++) {
        var ch = current.map[r][scrollCol + c];
        var x = c * TILE, y = r * TILE;
        if (ch !== " ") {
          ctx.fillStyle = COLORS[ch] || "#888";
          ctx.fillRect(x + 1, y + 1, TILE - 2, TILE - 2);
          ctx.fillStyle = "#fff";
          ctx.font = "bold 15px sans-serif";
          ctx.textAlign = "center";
          ctx.fillText(ch, x + TILE / 2, y + TILE / 2 + 5);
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
      // スタートは1つだけ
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
    var starts = (text.match(/S/g) || []).length;
    var goals = (text.match(/G/g) || []).length;
    if (starts !== 1) return "スタート（S）を1つ置いてください。";
    if (goals === 0) return "ゴール（G）を置いてください。";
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

  // 保存して、自作ステージ一覧の中の番号を返す。失敗したら -1。
  function save() {
    var problem = validate();
    if (problem) { setStatus(problem); return -1; }
    var list = loadCustom();
    var stage = collect();
    if (customIndex >= 0 && customIndex < list.length) list[customIndex] = stage;
    else { list.push(stage); customIndex = list.length - 1; }
    saveCustom(list);
    current = normalize(stage);
    refreshSelect("custom:" + customIndex);
    setStatus("保存しました。ゲームで数字キー「" + (BUILTIN.length + customIndex + 1) + "」を押すとこのステージで遊べます。");
    return customIndex;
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
    if (parts[0] === "builtin") {
      var copy = JSON.parse(JSON.stringify(BUILTIN[idx]));
      copy.name = copy.name + "（自作）";
      loadStage(copy, -1);
      setStatus("公式ステージのコピーを編集中です。「保存する」で自作ステージとして追加されます。");
    } else {
      loadStage(loadCustom()[idx], idx);
      setStatus("");
    }
  });
  $("newBtn").addEventListener("click", function () {
    loadStage({ name: "自作ステージ", map: blankMap() }, -1);
    setStatus("新しいステージを作っています。「保存する」で追加されます。");
  });
  $("saveBtn").addEventListener("click", save);
  $("testBtn").addEventListener("click", function () {
    var idx = save();
    if (idx >= 0) location.href = "index.html?stage=" + (BUILTIN.length + idx);
  });
  $("deleteBtn").addEventListener("click", function () {
    if (customIndex < 0) { setStatus("公式ステージは削除できません。自作ステージを選んでください。"); return; }
    var list = loadCustom();
    list.splice(customIndex, 1);
    saveCustom(list);
    refreshSelect("builtin:0");
    var copy = JSON.parse(JSON.stringify(BUILTIN[0]));
    copy.name = copy.name + "（自作）";
    loadStage(copy, -1);
    setStatus("自作ステージを削除しました。");
  });
  $("exportBtn").addEventListener("click", function () {
    var problem = validate();
    if (problem) { setStatus(problem); return; }
    var json = JSON.stringify(collect(), null, 2);
    $("jsonBox").value = json;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(json).then(function () {
        setStatus("JSONをコピーしました。js/stages.js に追加すると全員に公開できます。");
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
      loadStage(stage, -1);
      setStatus("読み込みました。「保存する」で自作ステージとして追加されます。");
    } catch (e) {
      setStatus("JSONを読み込めませんでした。形式を確認してください。");
    }
  });

  refreshSelect("builtin:0");
  var first = JSON.parse(JSON.stringify(BUILTIN[0]));
  first.name = first.name + "（自作）";
  loadStage(first, -1);
})();
