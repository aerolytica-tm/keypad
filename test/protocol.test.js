const test = require('node:test'), assert = require('node:assert');
const P = require('../protocol.js');
const same = (msgs, want) => {
  assert.equal(msgs.length, want.length);
  msgs.forEach((m, i) => { const e = new Uint8Array(64); e.set(want[i]); assert.deepEqual(m, e, 'message ' + i); });
};
const END = [[3, 0xaa, 0xaa], [3, 0xfd, 0xfe, 0xff], [3, 0xaa, 0xaa]];
const keys = (steps, delay = 0) => ({ type: 'keys', steps, delay });

// The first three expected results are the reference project's own test cases.
test('Ctrl+A on key 1', () => same(P.encodeAction('k1', 0, keys([{ mods: 1, usage: 4 }])),
  [[3, 0xfe, 1, 1, 1, 0, 0, 0, 0, 0, 1, 1, 4], ...END]));
test('volume up on key 2', () => same(P.encodeAction('k2', 0, { type: 'media', id: 'volumeup' }),
  [[3, 0xfe, 2, 1, 2, 0, 0, 0, 0, 0, 0, 0xe9, 0], ...END]));
test('left click on key 3', () => same(P.encodeAction('k3', 0, { type: 'mouse', id: 'left' }),
  [[3, 0xfe, 3, 1, 3, 0, 0, 0, 0, 0, 1, 0, 1], ...END]));
test('lone modifier has a zero count', () => assert.equal(P.encodeAction('k1', 0, keys([{ mods: 2, usage: 0 }]))[0][10], 0));
test('delay is a second message, low byte first', () => {
  const m = P.encodeAction('k1', 2, keys([{ mods: 0, usage: 4 }, { mods: 0, usage: 5 }], 1000));
  assert.deepEqual([...m[1].slice(0, 7)], [3, 0xfe, 1, 3, 5, 0xe8, 3]);
});
test('dials use ids 16 to 24', () => assert.deepEqual(P.CONTROLS.slice(12).map(c => c.keyId), [16, 17, 18, 19, 20, 21, 22, 23, 24]));
test('lights', () => {
  assert.equal(P.encodeLight(0, 'backlight', 'white')[0][12], 5);
  assert.equal(P.encodeLight(0, 'press', 'blue')[0][12], 0x64);
  assert.equal(P.encodeLight(0, 'off', 'blue')[0][12], 0);
  assert.throws(() => P.encodeLight(0, 'press', 'white'));
});
test('bad input is refused', () => {
  assert.throws(() => P.encodeAction('k13', 0, keys([{ mods: 0, usage: 4 }])));
  assert.throws(() => P.encodeAction('k1', 3, keys([{ mods: 0, usage: 4 }])));
  assert.throws(() => P.encodeAction('k1', 0, keys([])));
  assert.throws(() => P.encodeAction('k1', 0, keys(Array(19).fill({ mods: 0, usage: 4 }))));
  assert.throws(() => P.encodeAction('k1', 0, keys([{ mods: 0, usage: 4 }], 6001)));
});
test('key codes: no duplicates, known anchors', () => {
  assert.equal(new Set(P.KEY_LIST.map(k => k.usage)).size, P.KEY_LIST.length);
  assert.equal(new Set(P.KEY_LIST.map(k => k.code)).size, P.KEY_LIST.length);
  const u = c => P.KEY_LIST.find(k => k.code === c).usage;
  assert.deepEqual(['KeyZ', 'Digit1', 'Digit0', 'F1', 'F12', 'F13', 'F24', 'Numpad1', 'Numpad0'].map(u), [29, 30, 39, 58, 69, 104, 115, 89, 98]);
});
const reply = (...b) => Array.from({ length: 65 }, (_, i) => (b[i] || 0).toString(16).padStart(2, '0').toUpperCase()).join('-');
const text = (t, layout = 'uk', enter = false) => ({ type: 'text', text: t, layout, enter });
test('text: @ depends on the layout', () => {
  assert.deepEqual(P.textSteps(text('a@B')), [{ mods: 0, usage: 4 }, { mods: 2, usage: 52 }, { mods: 2, usage: 5 }]);
  assert.deepEqual(P.textSteps(text('@', 'us')), [{ mods: 2, usage: 31 }]);
});
test('text: every printable ASCII character works on both layouts', () => {
  const all = Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i));
  for (const l of ['uk', 'us']) for (const c of all) assert.equal(P.problem(text(c, l)), '', l + ' ' + c);
});
test('text: limits, and no message for lengths that are not worked out', () => {
  assert.equal(P.encodeAction('k1', 0, text('a'.repeat(17), 'uk', true))[0][10], 18);
  assert.equal(P.problem(text('a'.repeat(120))), '');
  assert.match(P.problem(text('a'.repeat(120), 'uk', true)), /Too long/);
  assert.match(P.problem(text('é')), /é/);
  assert.throws(() => P.encodeAction('k1', 0, text('a'.repeat(19))), /not possible/);
});
test('read replies', () => {
  assert.deepEqual(P.decodeReply(reply(3, 0xfa, 5, 1, 1, 0, 0, 0, 0, 0, 1, 0, 8)), { controlId: 'k5', layer: 0, action: keys([{ mods: 0, usage: 8 }]), note: '' });
  assert.deepEqual(P.decodeReply(reply(3, 0xfa, 0x18, 1, 2, 0, 0, 0, 0, 0, 1, 0xe9)).action, { type: 'media', id: 'volumeup' });
  assert.deepEqual(P.decodeReply(reply(3, 0xfa, 12, 1, 2, 0, 0, 0, 0, 0, 1, 0x92, 1)).action, { type: 'media', id: 'calculator' });
  const long = P.decodeReply(reply(3, 0xfa, 1, 1, 1, 0, 0, 0, 0, 0, 32, ...Array(18).fill([1, 4]).flat()));
  assert.match(long.note, /32 steps/); assert.equal(long.action.steps.length, 18);
  assert.deepEqual(P.decodeReply(reply(3, 0xfa, 1, 1, 1, 0, 0, 0, 0, 0, 3, 0, 4, 2, 52, 0, 5)).action, text('a@b'));
  assert.equal(P.decodeReply(reply(3, 0xfa, 16, 1, 0, 0, 0, 0, 0, 0, 1, 0, 0x1e)).action, null);
  assert.throws(() => P.decodeReply(reply(3, 0xfb, 12, 3)));
});
test('profiles: round trip and rejection', () => {
  const p = { name: 'A', layers: [{ bindings: { k1: { label: 'x', action: keys([{ mods: 1, usage: 4 }]) } }, light: { mode: 'press', colour: 'red' } }, { bindings: {}, light: null }, { bindings: {}, light: null }] };
  assert.deepEqual(P.cleanProfile(JSON.parse(JSON.stringify(p))), p);
  assert.throws(() => P.cleanProfile({ layers: [] }));
  p.layers[0].bindings.k1.action.steps[0].usage = 999;
  assert.throws(() => P.cleanProfile(p));
});
