// Pure state + key handling. No DOM, no audio — see ui.js / engine.js.
(function (root) {
  const INSTS = [
    { id: 'kick',  name: 'KICK',    key: 'KeyZ', letter: 'Z', params: ['TUNE', 'DECAY', 'BRIGHT', 'SWEEP'] },
    { id: 'snare', name: 'SNARE',   key: 'KeyX', letter: 'X', params: ['TUNE', 'DECAY', 'BRIGHT', 'NOISE'] },
    { id: 'chat',  name: 'CL HAT',  key: 'KeyC', letter: 'C', params: ['TUNE', 'DECAY', 'BRIGHT', 'SPREAD'] },
    { id: 'ohat',  name: 'OP HAT',  key: 'KeyV', letter: 'V', params: ['TUNE', 'DECAY', 'BRIGHT', 'SPREAD'] },
  ];
  const INST_KEYS = ['KeyZ', 'KeyX', 'KeyC', 'KeyV', 'KeyB', 'KeyN', 'KeyM']; // 7 slots, 4 used
  const PARAM_KEYS = ['KeyA', 'KeyS', 'KeyD', 'KeyF', 'KeyG']; // 5th (G) = volume
  const FILTER_PARAMS = ['CUTOFF', 'RESO'];
  const STEPS = 16;
  const MAX_HISTORY = 10;

  function createState() {
    return {
      bpm: 120,
      inst: INSTS.map((_, i) => ({
        p: [5, 4, 6, i === 3 ? 5 : 4], // tune, decay, bright, character (0-9)
        vol: 7,
        sel: 0,                         // selected param 0-3, 4 = volume
        steps: Array(STEPS).fill(0),
        disp: '',                       // 7-seg text, 2 chars
      })),
      mute: INSTS.map(() => false),
      filter: { p: [9, 0], sel: 0 },    // cutoff wide open, no resonance
      focus: { kind: null, i: 0 },      // null | 'inst' | 'mute' | 'filter'
      stepMode: false,
      buf: '',
    };
  }

  const digitOf = (code) => { const m = /^Digit(\d)$/.exec(code); return m ? +m[1] : null; };
  const knobOf = (d) => (d === 0 ? 9 : d - 1); // 1..9,0 -> 0..9, left to right

  function endStepMode(s) {
    if (s.stepMode) { s.inst[s.focus.i].disp = ''; }
    s.stepMode = false; s.buf = '';
  }

  // Mutates state; returns effects: {t:'preview',i} | {t:'shake',i}
  function handleKey(s, code, shift) {
    const fx = [];
    const f = s.focus;

    // --- global keys (work with nothing selected) ---
    if (code === 'ArrowUp' || code === 'ArrowDown' || code === 'ArrowRight' || code === 'ArrowLeft') {
      const d = (code === 'ArrowUp' || code === 'ArrowRight' ? 1 : -1) * (shift ? 10 : 1);
      s.bpm = Math.max(40, Math.min(240, s.bpm + d));
      return fx;
    }
    if (code === 'Escape') { endStepMode(s); f.kind = null; return fx; }
    if (code === 'BracketLeft') { endStepMode(s); f.kind = 'mute'; return fx; }
    if (code === 'BracketRight') { endStepMode(s); f.kind = 'filter'; return fx; }

    // --- instrument keys: toggle mute in mute mode, otherwise select ---
    const slot = INST_KEYS.indexOf(code);
    if (slot !== -1) {
      if (slot >= INSTS.length) return fx; // reserved
      if (f.kind === 'mute') { s.mute[slot] = !s.mute[slot]; return fx; }
      if (s.stepMode && f.kind === 'inst') s.inst[f.i].disp = '';
      s.buf = '';
      f.kind = 'inst'; f.i = slot;
      if (s.stepMode) s.inst[slot].disp = '  ';
      fx.push({ t: 'preview', i: slot });
      return fx;
    }

    if (f.kind === 'inst') {
      const it = s.inst[f.i];
      if (code === 'Enter') {
        if (s.stepMode) endStepMode(s);
        else { s.stepMode = true; s.buf = ''; it.disp = '  '; }
        return fx;
      }
      if (s.stepMode) {
        const d = digitOf(code);
        if (d === null) return fx;
        if (s.buf === '') {
          if (d === 0 || d === 1) { s.buf = String(d); it.disp = d + '_'; }
          else { it.disp = '  '; fx.push({ t: 'shake', i: f.i }); }
        } else {
          const n = +(s.buf + d);
          s.buf = '';
          if (n >= 1 && n <= STEPS) {
            it.steps[n - 1] = it.steps[n - 1] ? 0 : 1;
            it.disp = String(n).padStart(2, '0');
          } else { it.disp = '  '; fx.push({ t: 'shake', i: f.i }); }
        }
        return fx;
      }
      const pi = PARAM_KEYS.indexOf(code);
      if (pi !== -1) { it.sel = pi; return fx; }
      const d = digitOf(code);
      if (d !== null) {
        if (it.sel === 4) it.vol = knobOf(d); else it.p[it.sel] = knobOf(d);
        fx.push({ t: 'preview', i: f.i });
      }
      return fx;
    }

    if (f.kind === 'filter') {
      const pi = PARAM_KEYS.indexOf(code);
      if (pi !== -1 && pi < FILTER_PARAMS.length) { s.filter.sel = pi; return fx; }
      const d = digitOf(code);
      if (d !== null) s.filter.p[s.filter.sel] = knobOf(d);
      return fx;
    }

    return fx; // mute mode or nothing selected: everything else is inert
  }

  // Undo/redo of whole-keypress state snapshots.
  function createHistory() {
    return { undo: [], redo: [] };
  }
  const snap = (s) => JSON.stringify(s);
  function press(s, h, code, shift) {
    const before = snap(s);
    const fx = handleKey(s, code, shift);
    if (snap(s) !== before) {
      h.undo.push(before);
      if (h.undo.length > MAX_HISTORY) h.undo.shift();
      h.redo.length = 0;
    }
    return fx;
  }
  function restore(s, json) {
    const o = JSON.parse(json);
    for (const k of Object.keys(o)) s[k] = o[k];
  }
  function undo(s, h) {
    if (!h.undo.length) return false;
    h.redo.push(snap(s)); restore(s, h.undo.pop()); return true;
  }
  function redo(s, h) {
    if (!h.redo.length) return false;
    h.undo.push(snap(s)); restore(s, h.redo.pop()); return true;
  }

  const api = { INSTS, INST_KEYS, PARAM_KEYS, FILTER_PARAMS, STEPS, MAX_HISTORY,
    createState, handleKey, createHistory, press, undo, redo, restore, snap };
  if (typeof module !== 'undefined') module.exports = api;
  else root.DM = Object.assign(root.DM || {}, { logic: api });
})(typeof window !== 'undefined' ? window : globalThis);
