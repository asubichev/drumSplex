const assert = require('node:assert/strict');
const L = require('../logic.js');

const fresh = () => ({ s: L.createState(), h: L.createHistory() });
const keys = (c, ...codes) => codes.flatMap((k) => L.press(c.s, c.h, k, false));

// nothing selected: only globals do anything
{
  const c = fresh(); const before = L.snap(c.s);
  keys(c, 'KeyA', 'KeyG', 'Digit5', 'Enter', 'KeyH');
  assert.equal(L.snap(c.s), before);
  assert.equal(c.h.undo.length, 0);
}
// select + param + knob
{
  const c = fresh();
  keys(c, 'KeyZ', 'KeyS', 'Digit1');
  assert.equal(c.s.inst[0].p[1], 0);
  keys(c, 'Digit0'); assert.equal(c.s.inst[0].p[1], 9);
  keys(c, 'KeyG', 'Digit5'); assert.equal(c.s.inst[0].vol, 4);
}
// step entry
{
  const c = fresh();
  keys(c, 'KeyX', 'Enter', 'Digit0', 'Digit1');
  assert.equal(c.s.inst[1].steps[0], 1);
  assert.equal(c.s.inst[1].disp, '01');
  keys(c, 'Digit1', 'Digit6'); assert.equal(c.s.inst[1].steps[15], 1);
  keys(c, 'Digit0', 'Digit1'); assert.equal(c.s.inst[1].steps[0], 0); // toggles off
  const fx1 = keys(c, 'Digit2'); assert.deepEqual(fx1, [{ t: 'shake', i: 1 }]);
  const fx2 = keys(c, 'Digit1', 'Digit7'); assert.deepEqual(fx2, [{ t: 'shake', i: 1 }]);
  const fx3 = keys(c, 'Digit0', 'Digit0'); assert.deepEqual(fx3, [{ t: 'shake', i: 1 }]);
  keys(c, 'KeyA'); // inert in step mode
  assert.equal(c.s.inst[1].sel, 0);
  keys(c, 'Enter'); assert.equal(c.s.stepMode, false);
}
// mute: multiple keys, only when in mute mode
{
  const c = fresh();
  keys(c, 'BracketLeft', 'KeyZ', 'KeyC');
  assert.deepEqual(c.s.mute, [true, false, true, false]);
  keys(c, 'KeyB', 'KeyH', 'Digit3'); // reserved slot + unmapped
  assert.deepEqual(c.s.mute, [true, false, true, false]);
}
// filter
{
  const c = fresh();
  keys(c, 'BracketRight', 'Digit3', 'KeyS', 'Digit8');
  assert.deepEqual(c.s.filter.p, [2, 7]);
}
// undo/redo: one keypress at a time, capped at 10
{
  const c = fresh();
  keys(c, 'KeyZ', 'Digit1');
  assert.equal(c.s.inst[0].p[0], 0);
  L.undo(c.s, c.h); assert.equal(c.s.inst[0].p[0], 5);
  L.redo(c.s, c.h); assert.equal(c.s.inst[0].p[0], 0);
  for (let i = 0; i < 15; i++) keys(c, i % 2 ? 'Digit1' : 'Digit2');
  assert.equal(c.h.undo.length, 10);
}
console.log('ok');
