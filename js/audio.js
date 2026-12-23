// 効果音だけを担当します。音を変えたいときは、このファイルだけ編集すればOKです。
(function () {
  "use strict";
  let ctx = null;
  let muted = false;

  function ensure() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) ctx = new AC();
    }
    if (ctx && ctx.state === "suspended") ctx.resume();
    return ctx;
  }

  function tone(freq, dur, type, delay) {
    const ac = ensure();
    if (!ac || muted) return;
    const osc = ac.createOscillator();
    const gain = ac.createGain();
    const start = ac.currentTime + (delay || 0);
    osc.type = type || "square";
    osc.frequency.setValueAtTime(freq, start);
    gain.gain.setValueAtTime(0.08, start);
    gain.gain.exponentialRampToValueAtTime(0.001, start + dur);
    osc.connect(gain).connect(ac.destination);
    osc.start(start);
    osc.stop(start + dur);
  }

  window.MaoriAudio = {
    unlock: ensure,
    toggleMute: function () { muted = !muted; return muted; },
    isMuted: function () { return muted; },
    play: function (name) {
      if (name === "jump") tone(520, 0.14, "square");
      else if (name === "coin") { tone(988, 0.09, "square"); tone(1319, 0.18, "square", 0.08); }
      else if (name === "stomp") tone(220, 0.14, "triangle");
      else if (name === "bump") tone(160, 0.1, "square");
      else if (name === "clear") [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.18, "square", i * 0.13));
      else if (name === "over") [392, 330, 262, 196].forEach((f, i) => tone(f, 0.22, "triangle", i * 0.16));
    }
  };
})();
