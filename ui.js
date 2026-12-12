// DOM rendering, key wiring, sequencer clock, autosave.
(function () {
  const L = DM.logic;
  const SAVE_KEY = 'drum-machine:v1';
  const state = L.createState();
  const history = L.createHistory();
  let engine = null, playing = false, playStep = -1;

  // restore autosave (pattern + sounds only; not focus)
  try {
    const saved = JSON.parse(localStorage.getItem(SAVE_KEY));
    if (saved) for (const k of ['bpm', 'inst', 'mute', 'filter']) if (saved[k]) state[k] = saved[k];
    state.inst.forEach((it) => { it.disp = ''; });
  } catch (_) {}

  // ---------- DOM ----------
  const $ = (tag, cls, parent, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    if (parent) parent.appendChild(e);
    return e;
  };
  const SEG = { a: [6, 2, 28, 6], g: [6, 32, 28, 6], d: [6, 62, 28, 6], f: [2, 6, 6, 26], b: [32, 6, 6, 26], e: [2, 36, 6, 26], c: [32, 36, 6, 26] };
  const GLYPH = { '0': 'abcdef', '1': 'bc', '2': 'abdeg', '3': 'abcdg', '4': 'bcfg', '5': 'acdfg', '6': 'acdefg', '7': 'abc', '8': 'abcdefg', '9': 'abcdfg', '_': 'd', '-': 'g', ' ': '' };
  function sevenSeg(parent) {
    const wrap = $('div', 'seg7', parent), digits = [];
    for (let n = 0; n < 2; n++) {
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('viewBox', '0 0 40 70');
      const segs = {};
      for (const [k, [x, y, w, h]] of Object.entries(SEG)) {
        const r = document.createElementNS(svg.namespaceURI, 'rect');
        r.setAttribute('x', x); r.setAttribute('y', y); r.setAttribute('width', w); r.setAttribute('height', h); r.setAttribute('rx', 2);
        svg.appendChild(r); segs[k] = r;
      }
      wrap.appendChild(svg); digits.push(segs);
    }
    wrap.set = (text) => {
      const t = text.padEnd(2, ' ');
      digits.forEach((segs, n) => {
        const on = GLYPH[t[n]] || '';
        for (const k in segs) segs[k].classList.toggle('on', on.includes(k));
      });
    };
    return wrap;
  }
  function meter(parent, keyLabel, name) {
    const m = $('div', 'param', parent);
    $('div', 'plabel', m).innerHTML = `<b>${keyLabel}</b> ${name}`;
    const bar = $('div', 'pips', m);
    const pips = Array.from({ length: 10 }, () => $('i', '', bar));
    m.set = (v, active) => {
      pips.forEach((p, i) => p.classList.toggle('on', i <= v));
      m.classList.toggle('active', active);
    };
    return m;
  }

  const app = document.getElementById('app');
  const top = $('header', 'box transport', app);
  const bpmEl = $('div', 'bpm', top), playEl = $('div', 'play', top);
  $('div', 'hint', top, 'SPACE play · ↑↓ tempo (⇧ ×10) · Z X C V pick · A S D F G param · 1–0 value · ENTER steps · [ mute · ] filter · ESC deselect · ⌘Z / ⇧⌘Z undo/redo');

  const strips = L.INSTS.map((def, i) => {
    const box = $('section', 'box strip', app);
    const head = $('div', 'name', box);
    $('kbd', '', head, def.letter); $('span', '', head, def.name);
    const params = def.params.map((n, k) => meter(box, 'ASDF'[k], n));
    params.push(meter(box, 'G', 'VOL'));
    const seg = sevenSeg(box);
    const steps = $('div', 'steps', box);
    const cells = Array.from({ length: L.STEPS }, (_, n) => $('div', 'cell', steps, String(n + 1).padStart(2, '0')));
    return { box, params, seg, cells };
  });

  const bottom = $('div', 'row', app);
  const muteBox = $('section', 'box mute', bottom);
  $('div', 'title', muteBox, '[  MUTE');
  const muteTiles = L.INSTS.map((d) => {
    const t = $('div', 'tile', muteBox); $('kbd', '', t, d.letter); $('span', '', t, d.name); return t;
  });
  const filterBox = $('section', 'box filter', bottom);
  $('div', 'title', filterBox, ']  FILTER');
  const fMeters = L.FILTER_PARAMS.map((n, k) => meter(filterBox, 'AS'[k], n));

  // ---------- render ----------
  function render() {
    const f = state.focus;
    bpmEl.textContent = state.bpm + ' BPM';
    playEl.textContent = playing ? '■ PLAYING' : '▶ STOPPED';
    playEl.classList.toggle('on', playing);
    strips.forEach((st, i) => {
      const it = state.inst[i], focused = f.kind === 'inst' && f.i === i;
      st.box.classList.toggle('focus', focused);
      st.box.classList.toggle('stepmode', focused && state.stepMode);
      st.box.classList.toggle('muted', state.mute[i]);
      st.params.forEach((m, k) => m.set(k < 4 ? it.p[k] : it.vol, focused && it.sel === k));
      st.seg.set(it.disp);
      st.cells.forEach((c, n) => {
        c.classList.toggle('on', !!it.steps[n]);
        c.classList.toggle('now', playing && n === playStep);
      });
    });
    muteBox.classList.toggle('focus', f.kind === 'mute');
    muteTiles.forEach((t, i) => t.classList.toggle('off', state.mute[i]));
    filterBox.classList.toggle('focus', f.kind === 'filter');
    fMeters.forEach((m, k) => m.set(state.filter.p[k], f.kind === 'filter' && state.filter.sel === k));
  }

  function shake(i) {
    const el = strips[i].seg;
    el.classList.remove('shake'); void el.offsetWidth; el.classList.add('shake');
  }

  // ---------- audio plumbing ----------
  function ensureEngine() {
    if (!engine) engine = new DM.Engine();
    engine.resume();
    return engine;
  }
  function syncFilter() { if (engine) engine.setFilter(state.filter.p[0], state.filter.p[1]); }
  function preview(i) {
    const it = state.inst[i];
    ensureEngine().trigger(i, it.p, it.vol, engine.ctx.currentTime + 0.005);
  }

  // ---------- sequencer clock (lookahead scheduler) ----------
  let nextStep = 0, nextTime = 0, timer = null;
  const queue = [];
  function scheduler() {
    const ctx = engine.ctx;
    while (nextTime < ctx.currentTime + 0.1) {
      state.inst.forEach((it, i) => {
        if (it.steps[nextStep] && !state.mute[i]) engine.trigger(i, it.p, it.vol, nextTime);
      });
      queue.push({ step: nextStep, time: nextTime });
      nextTime += 60 / state.bpm / 4;
      nextStep = (nextStep + 1) % L.STEPS;
    }
  }
  function togglePlay() {
    ensureEngine();
    playing = !playing;
    if (playing) {
      nextStep = 0; nextTime = engine.ctx.currentTime + 0.06; queue.length = 0;
      timer = setInterval(scheduler, 25); scheduler();
    } else {
      clearInterval(timer); playStep = -1;
    }
    render();
  }
  function frame() {
    if (playing) {
      const now = engine.ctx.currentTime; let changed = false;
      while (queue.length && queue[0].time <= now) { playStep = queue.shift().step; changed = true; }
      if (changed) render();
    }
    requestAnimationFrame(frame);
  }

  // ---------- keys ----------
  function save() {
    try { localStorage.setItem(SAVE_KEY, JSON.stringify({ bpm: state.bpm, inst: state.inst, mute: state.mute, filter: state.filter })); } catch (_) {}
  }
  function afterChange() { syncFilter(); render(); save(); }

  window.addEventListener('keydown', (e) => {
    if (e.metaKey && e.code === 'KeyZ') {
      e.preventDefault();
      if (e.shiftKey ? L.redo(state, history) : L.undo(state, history)) afterChange();
      return;
    }
    if (e.metaKey || e.ctrlKey || e.altKey) return; // leave browser shortcuts alone
    if (e.code === 'Space') { e.preventDefault(); if (!e.repeat) togglePlay(); return; }
    if (e.repeat && !/^Arrow/.test(e.code)) return;
    if (/^(Arrow|Bracket|Enter|Escape|Key|Digit)/.test(e.code)) e.preventDefault();
    ensureEngine();
    for (const fx of L.press(state, history, e.code, e.shiftKey)) {
      if (fx.t === 'preview') preview(fx.i);
      else if (fx.t === 'shake') shake(fx.i);
    }
    afterChange();
  });

  render();
  requestAnimationFrame(frame);
})();
