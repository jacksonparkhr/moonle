(() => {
  "use strict";

  const MOON = "moon";
  const MAX_HINTS = 3;
  const EPOCH = new Date(2026, 10, 30); // Nov 30 2026 = Daily #1 (local time)
  const STORE_KEY = "moonle-v1";

  // ---------- word data ----------
  const COMMON_SET = new Set(COMMON);
  const DICT4_SET = new Set(DICT4);
  const ALPHA = "abcdefghijklmnopqrstuvwxyz";

  // The one gate for every guess: DICT4 = common words + Feetle list + Poople list + modern words
  function isWord(w) {
    return DICT4_SET.has(w);
  }

  function neighbors(w, set) {
    const out = [];
    for (let i = 0; i < 4; i++) {
      for (const c of ALPHA) {
        if (c === w[i]) continue;
        const x = w.slice(0, i) + c + w.slice(i + 1);
        if (set.has(x)) out.push(x);
      }
    }
    return out;
  }

  // Words most players know (FAMILIAR in words.js) + the daily start words.
  // Hints and give-up paths prefer these, but par uses every accepted word (like Feetle).
  const FAMILIAR_SET = new Set([...FAMILIAR, ...DAILY]);

  // BFS over every accepted word from a target -> distance map
  const bfsCache = new Map();
  function distancesTo(target) {
    if (bfsCache.has(target)) return bfsCache.get(target);
    const dist = new Map([[target, 0]]);
    const q = [target];
    for (let h = 0; h < q.length; h++) {
      const w = q[h];
      for (const x of neighbors(w, DICT4_SET)) {
        if (!dist.has(x)) { dist.set(x, dist.get(w) + 1); q.push(x); }
      }
    }
    bfsCache.set(target, dist);
    return dist;
  }

  // Among all shortest paths to target, pick the one with the fewest unfamiliar words
  const scoreCache = new Map();
  function unfamiliarScore(w, target, dist) {
    const key = target + ":" + w;
    if (scoreCache.has(key)) return scoreCache.get(key);
    let best = 0, bestNext = null;
    if (w !== target) {
      best = Infinity;
      for (const x of neighbors(w, DICT4_SET)) {
        if (dist.get(x) !== dist.get(w) - 1) continue;
        const sc = unfamiliarScore(x, target, dist)[0] + (FAMILIAR_SET.has(x) || x === target ? 0 : 1);
        if (sc < best) { best = sc; bestNext = x; }
      }
    }
    const r = [best, bestNext];
    scoreCache.set(key, r);
    return r;
  }
  function shortestPath(from, target) {
    const dist = distancesTo(target);
    if (!dist.has(from)) return null;
    const path = [from];
    let cur = from;
    while (cur !== target) {
      cur = unfamiliarScore(cur, target, dist)[1];
      path.push(cur);
    }
    return path;
  }

  function parFrom(start, target) {
    const d = distancesTo(target).get(start);
    return d == null ? null : d;
  }

  // Path for hints / give-up: never steps back onto a word already on the ladder
  // (so a hint can't send you back to the start word). Falls back to any path if needed.
  function forwardPath(from, target, used) {
    const banned = new Set(used); banned.delete(from); banned.delete(target);
    const dist = new Map([[target, 0]]);
    const q = [target];
    for (let h = 0; h < q.length && !dist.has(from); h++) {
      for (const x of neighbors(q[h], DICT4_SET)) {
        if (!dist.has(x) && !banned.has(x)) { dist.set(x, dist.get(q[h]) + 1); q.push(x); }
      }
    }
    if (!dist.has(from)) return shortestPath(from, target);
    const path = [from];
    let cur = from;
    while (cur !== target) {
      const d = dist.get(cur);
      const next = neighbors(cur, DICT4_SET).filter(x => dist.get(x) === d - 1);
      // prefer a well-known word, ideally one that keeps the rest of the route well-known too
      next.sort((a, b) =>
        (FAMILIAR_SET.has(b) || b === target) - (FAMILIAR_SET.has(a) || a === target) ||
        unfamiliarScore(a, target, distancesTo(target))[0] - unfamiliarScore(b, target, distancesTo(target))[0]);
      cur = next[0];
      path.push(cur);
    }
    return path;
  }

  // ---------- puzzle selection ----------
  // DAILY (words.js) is one year of start words whose par spread matches Feetle's:
  // 4 steps 23%, 5 steps 42%, 6 steps 29%, 7 steps 5%, 8 steps 1%.
  function todayNumber() {
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    return Math.round((today - EPOCH) / 86400000) + 1;
  }
  function dailyWord(n) {
    const len = DAILY.length;
    return DAILY[(((n - 1) % len) + len) % len];
  }

  // ---------- storage ----------
  function load() {
    try { return JSON.parse(localStorage.getItem(STORE_KEY)) || {}; } catch { return {}; }
  }
  function save() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(store)); } catch { /* ignore */ }
  }
  const store = load();
  store.games = store.games || {};
  store.stats = store.stats || {
    played: 0, won: 0, streak: 0, maxStreak: 0, lastDay: null,
    dist: { under: 0, par: 0, p1: 0, p2: 0, p3: 0, lost: 0 },
  };

  // ---------- game state ----------
  let mode = "daily";
  let game = null;   // {mode, day, start, target, par, path[], status, hints}
  let buffer = "";
  let busy = false;

  function newGame(m) {
    const day = todayNumber();
    let start, target;
    if (m === "daily") { start = dailyWord(day); target = MOON; }
    else if (m === "reverse") { start = MOON; target = dailyWord(day); }
    else {
      start = DAILY[Math.floor(Math.random() * DAILY.length)];
      target = MOON;
    }
    return { mode: m, day, start, target, par: parFrom(start, target),
             path: [start], status: "playing", hints: 0 };
  }

  function getGame(m) {
    const saved = store.games[m];
    const day = todayNumber();
    const fresh = saved && (m === "unlimited" ||
      (saved.day === day && saved.start === newGame(m).start && saved.target === newGame(m).target));
    if (fresh) return saved;
    const g = newGame(m);
    store.games[m] = g; save();
    return g;
  }

  // ---------- DOM ----------
  const $ = id => document.getElementById(id);
  const ladderEl = $("ladder");
  const toastEl = $("toast");
  let toastTimer = null;

  function toast(msg, kind = "", ms = 2200) {
    toastEl.textContent = msg;
    toastEl.className = "toast " + kind;
    clearTimeout(toastTimer);
    if (ms) toastTimer = setTimeout(() => { toastEl.textContent = ""; }, ms);
  }

  function makeRow(word, opts = {}) {
    const row = document.createElement("div");
    row.className = "row" + (opts.cls ? " " + opts.cls : "");
    if (opts.num != null) {
      const n = document.createElement("span");
      n.className = "num"; n.textContent = opts.num;
      row.appendChild(n);
    }
    for (let i = 0; i < 4; i++) {
      const t = document.createElement("div");
      t.className = "tile";
      const ch = word[i] || "";
      t.textContent = ch;
      if (opts.input) {
        t.classList.add("input");
        if (ch) t.classList.add("filled");
        if (i === word.length) t.classList.add("cursor");
      } else if (opts.isTarget) {
        t.classList.add("target");
      } else {
        if (ch === game.target[i]) t.classList.add("match");
        if (opts.prev && opts.prev[i] !== ch) t.classList.add("changed");
      }
      row.appendChild(t);
    }
    return row;
  }

  function render(animateLast = false) {
    ladderEl.innerHTML = "";
    const p = game.path;
    p.forEach((w, i) => {
      const last = i === p.length - 1;
      let cls = i === 0 ? "start" : "";
      if (last && game.status === "won") cls += " win";
      if (last && animateLast && i > 0) cls += " flip";
      ladderEl.appendChild(makeRow(w, { prev: p[i - 1], num: i === 0 ? "" : i, cls }));
    });

    if (game.status === "playing") {
      ladderEl.appendChild(makeRow(buffer, { input: true, num: p.length }));
    } else if (game.status === "lost") {
      const sol = forwardPath(p[p.length - 1], game.target, p) || [];
      sol.slice(1).forEach((w, i) => {
        ladderEl.appendChild(makeRow(w, { prev: sol[i], cls: "solution" }));
      });
    }

    // meta + controls
    const label = game.mode === "daily" ? `Daily #${game.day}`
      : game.mode === "reverse" ? `Reverse #${game.day}` : "Unlimited";
    $("puzzle-label").textContent = label;
    $("par").textContent = game.par ?? "–";
    $("steps").textContent = p.length - 1;
    $("tagline").innerHTML = game.mode === "reverse"
      ? `Start on the <b>MOON</b> and climb down to <b>${game.target.toUpperCase()}</b>.`
      : `Get to <b>MOON</b> in as few steps as possible.`;

    const playing = game.status === "playing";
    $("btn-hint").disabled = !playing || game.hints >= MAX_HINTS;
    $("hint-count").textContent = `(${MAX_HINTS - game.hints})`;
    $("btn-hint").classList.toggle("hidden", !playing);
    $("btn-next").classList.toggle("hidden", playing || game.mode !== "unlimited");

    document.querySelectorAll(".modes button").forEach(b =>
      b.classList.toggle("active", b.dataset.mode === mode));
    document.querySelectorAll(".key[data-k]").forEach(k =>
      k.classList.toggle("moon", game.target.includes(k.dataset.k)));

    requestAnimationFrame(() => {
      const anchor = ladderEl.querySelector(".input, .win, .solution:last-child");
      const row = anchor && anchor.closest(".row");
      if (row) row.scrollIntoView({ block: "nearest", behavior: "smooth" });
    });
  }

  function shakeInput() {
    const row = ladderEl.querySelector(".tile.input")?.parentElement;
    if (!row) return;
    row.classList.remove("shake"); void row.offsetWidth; row.classList.add("shake");
  }

  // ---------- input ----------
  function press(k) {
    if (busy || game.status !== "playing") return;
    if (k === "enter") return submit();
    if (k === "back") { buffer = buffer.slice(0, -1); return render(); }
    if (/^[a-z]$/.test(k) && buffer.length < 4) { buffer += k; render(); }
  }

  function submit() {
    const w = buffer;
    const cur = game.path[game.path.length - 1];
    if (w.length < 4) { toast("Not enough letters", "bad"); return shakeInput(); }
    let diff = 0;
    for (let i = 0; i < 4; i++) if (w[i] !== cur[i]) diff++;
    if (diff === 0) { toast("That’s the same word", "bad"); return shakeInput(); }
    if (diff > 1) { toast("Change exactly one letter", "bad"); return shakeInput(); }
    if (!isWord(w)) { toast(`${w.toUpperCase()} bounced off the moon — not a word`, "bad"); return shakeInput(); }

    game.path.push(w);
    buffer = "";
    if (w === game.target) return finish(true);
    save();
    render(true);
  }

  function finish(won) {
    game.status = won ? "won" : "lost";
    if (game.mode === "daily") recordDaily(won);
    save();
    render(true);
    if (won) {
      const steps = game.path.length - 1;
      const d = steps - game.par;
      const msg = d < 0 ? "Shortcut through the stars! Under par! 🌠"
        : d === 0 ? "Right on par — perfect landing! 🌕"
        : d === 1 ? "Touchdown! One over par. 🚀" : `Made it! ${d} over par. 🚀`;
      toast(msg, "good", 0);
      setTimeout(openStats, 1400);
    } else {
      toast("Here’s a path to the moon 👇", "", 0);
    }
  }

  function recordDaily(won) {
    const s = store.stats;
    if (s.lastPlayedDay === game.day) return; // only once per day
    s.lastPlayedDay = game.day;
    s.played++;
    if (won) {
      s.won++;
      s.streak = s.lastDay === game.day - 1 ? s.streak + 1 : 1;
      s.maxStreak = Math.max(s.maxStreak, s.streak);
      s.lastDay = game.day;
      const d = game.path.length - 1 - game.par;
      s.dist[d < 0 ? "under" : d === 0 ? "par" : d === 1 ? "p1" : d === 2 ? "p2" : "p3"]++;
    } else {
      s.streak = 0;
      s.dist.lost++;
    }
  }

  // ---------- actions ----------
  $("btn-hint").onclick = () => {
    if (game.status !== "playing" || game.hints >= MAX_HINTS) return;
    const cur = game.path[game.path.length - 1];
    const sp = forwardPath(cur, game.target, game.path);
    if (!sp) { toast("No path to the moon from here", "bad"); return; }
    game.hints++; save(); render();
    toast(`💡 Try ${sp[1].toUpperCase()}`, "good", 4000);
  };
  $("btn-next").onclick = () => {
    store.games.unlimited = newGame("unlimited"); save();
    game = store.games.unlimited; buffer = ""; toast(""); render();
  };

  document.querySelectorAll(".modes button").forEach(b => b.onclick = () => {
    mode = b.dataset.mode; game = getGame(mode); buffer = ""; toast(""); render();
    if (game.status === "won") toast("Solved! 🌕", "good", 0);
  });

  // keyboard
  const kb = $("keyboard");
  ["qwertyuiop", "asdfghjkl", "<zxcvbnm>"].forEach(r => {
    const row = document.createElement("div");
    row.className = "kb-row";
    if (r === "asdfghjkl") row.appendChild(Object.assign(document.createElement("div"), { className: "kb-spacer" }));
    for (const ch of r) {
      const b = document.createElement("button");
      b.className = "key";
      if (ch === "<") { b.textContent = "Enter"; b.classList.add("wide"); b.onclick = () => press("enter"); }
      else if (ch === ">") { b.textContent = "⌫"; b.classList.add("wide"); b.setAttribute("aria-label", "Backspace"); b.onclick = () => press("back"); }
      else { b.textContent = ch; b.dataset.k = ch; b.onclick = () => press(ch); }
      row.appendChild(b);
    }
    if (r === "asdfghjkl") row.appendChild(Object.assign(document.createElement("div"), { className: "kb-spacer" }));
    kb.appendChild(row);
  });
  document.addEventListener("keydown", e => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (!document.querySelector(".modal:not(.hidden)")) {
      if (e.key === "Enter") { e.preventDefault(); press("enter"); }
      else if (e.key === "Backspace") press("back");
      else if (/^[a-zA-Z]$/.test(e.key)) press(e.key.toLowerCase());
    }
    if (e.key === "Escape") closeModals();
  });

  // ---------- modals ----------
  function closeModals() { document.querySelectorAll(".modal").forEach(m => m.classList.add("hidden")); }
  document.querySelectorAll(".modal").forEach(m => {
    m.addEventListener("click", e => { if (e.target === m || e.target.hasAttribute("data-close")) closeModals(); });
  });
  $("btn-help").onclick = () => $("modal-help").classList.remove("hidden");
  $("btn-stats").onclick = openStats;

  function currentStreak() {
    const s = store.stats;
    return s.lastDay != null && s.lastDay >= todayNumber() - 1 ? s.streak : 0;
  }

  function openStats() {
    const s = store.stats;
    $("st-played").textContent = s.played;
    $("st-won").textContent = s.played ? Math.round((s.won / s.played) * 100) : 0;
    $("st-streak").textContent = currentStreak();
    $("st-max").textContent = s.maxStreak;
    const labels = [["under", "Under par"], ["par", "Par"], ["p1", "+1"], ["p2", "+2"], ["p3", "+3 or more"]];
    const max = Math.max(1, ...Object.values(s.dist));
    $("st-dist").innerHTML = labels.map(([k, l]) =>
      `<div class="bar-row"><span class="lbl">${l}</span><span class="bar ${k === "under" || k === "par" ? "gold" : ""}" style="width:${8 + (s.dist[k] / max) * 80}%">${s.dist[k]}</span></div>`
    ).join("");
    const done = game.status !== "playing";
    $("result-box").classList.toggle("hidden", !done);
    if (done) renderResultCard($("result-box"));
    $("btn-share").disabled = !done;
    updateCountdown();
    $("modal-stats").classList.remove("hidden");
  }

  // The page runs inside a sandboxed frame, so location.href is not a link people can open.
  const SHARE_URL = "https://jacksonparkhr.github.io/moonle/";

  // The result shown in the Statistics window: a real mini board, not text.
  // (Share results still copies the spoiler-free emoji version below.)
  function renderResultCard(box) {
    const steps = game.path.length - 1;
    const label = game.mode === "daily" ? `Daily #${game.day}`
      : game.mode === "reverse" ? `Reverse #${game.day}` : "Unlimited";
    const verdict = steps < game.par ? "Under par 🌠" : steps === game.par ? "On par ⭐"
      : `${steps - game.par} over par`;
    const el = (tag, cls, text) => {
      const e = document.createElement(tag);
      if (cls) e.className = cls;
      if (text != null) e.textContent = text;
      return e;
    };
    box.innerHTML = "";
    const head = el("div", "rc-head");
    head.append(el("span", "rc-title", label), el("span", "rc-verdict", verdict));
    const chips = el("div", "rc-chips");
    for (const [n, l] of [[steps, "Steps"], [game.par, "Par"], [game.hints, "Hints"]]) {
      const c = el("div", "rc-chip");
      c.append(el("b", null, n), el("span", null, l));
      chips.append(c);
    }
    const board = el("div", "rc-board");
    game.path.forEach((w, i) => {
      const row = el("div", "rc-row" + (i === 0 ? " start" : ""));
      [...w].forEach((ch, j) => row.append(el("div", "rc-tile" + (ch === game.target[j] ? " match" : ""), ch)));
      board.append(row);
    });
    box.append(head, chips, board);
  }

  function shareText(withLink = true) {
    const label = game.mode === "daily" ? `Moonle #${game.day}`
      : game.mode === "reverse" ? `Moonle Reverse #${game.day}` : "Moonle Unlimited";
    const steps = game.path.length - 1;
    const badge = steps < game.par ? " 🌠" : steps === game.par ? " ⭐" : "";
    const head = `${game.start.toUpperCase()} → ${game.target.toUpperCase()} in ${steps} (par ${game.par})${badge}`;
    const hints = game.hints ? `\n💡 ${game.hints} hint${game.hints === 1 ? "" : "s"}` : "";
    // one row per step you played (the start word isn't yours, so it's left out)
    const grid = game.path.slice(1).map(w =>
      [...w].map((c, j) => c === game.target[j] ? "🟨" : "⬛").join("")).join("\n");
    return `${label} 🌙\n${head}${hints}\n\n${grid}${withLink ? "\n\n" + SHARE_URL : ""}`;
  }

  async function copy(text) {
    try {
      if (navigator.share && matchMedia("(pointer: coarse)").matches) { await navigator.share({ text }); return; }
      await navigator.clipboard.writeText(text);
      toast("Copied to clipboard 📋", "good");
    } catch {
      prompt("Copy your result:", text);
    }
  }
  $("btn-share").onclick = () => copy(shareText());
  $("btn-share-streak").onclick = () =>
    copy(`🌙 I'm on a ${currentStreak()}-day Moonle streak (best ${store.stats.maxStreak})! Can you reach the MOON?\n${SHARE_URL}`);

  function updateCountdown() {
    const now = new Date();
    const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    const ms = next - now;
    const h = Math.floor(ms / 3600000), m = Math.floor(ms / 60000) % 60, s = Math.floor(ms / 1000) % 60;
    $("countdown").textContent = `Next daily moonrise in ${h}h ${String(m).padStart(2, "0")}m ${String(s).padStart(2, "0")}s`;
  }
  setInterval(() => {
    if (!$("modal-stats").classList.contains("hidden")) updateCountdown();
  }, 1000);

  // ---------- boot ----------
  game = getGame(mode);
  render();
  if (game.status === "won") toast("You’ve already landed today! 🌕", "good", 0);
  if (!store.seenHelp) { store.seenHelp = true; save(); $("modal-help").classList.remove("hidden"); }
})();
