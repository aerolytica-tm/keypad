// Runs the real firmware module (compiled by firmware/build-test.sh) against the app's own character table.
const test = require('node:test'), assert = require('node:assert'), fs = require('node:fs'), path = require('node:path');
const P = require('../protocol.js');
const module_ = new WebAssembly.Module(fs.readFileSync(path.join(__dirname, '../firmware/longtext.test.wasm')));
const pairs = t => P.textSteps({ text: t, layout: 'uk' }).flatMap(s => [s.mods, s.usage]);
const crc = b => b.reduce((c, x) => { c ^= x << 8; for (let i = 0; i < 8; i++) c = (c & 0x8000 ? (c << 1) ^ 0x1021 : c << 1) & 0xffff; return c; }, 0xffff);
function pad(flash = new Map()) {
  let x; const mem = () => new Uint8Array(x.memory.buffer);
  x = new WebAssembly.Instance(module_, { env: { js_save: (n, p, size) => flash.set(n, mem().slice(p, p + size)) } }).exports;
  x.t_init(); for (const [n, b] of flash) { mem().set(b, x.t_flash()); x.t_load(n); }
  const send = (...b) => { const m = new Uint8Array(64); m.set(b); mem().set(m, x.t_msg()); const n = x.t_send(); return n ? [...mem().slice(x.t_reply(), x.t_reply() + n)] : null; };
  const parts = (id, layer, k) => { const out = []; for (let i = 0; i < k.length / 2; i += 28) { const c = k.slice(2 * i, 2 * i + 56); out.push([3, 0xfa, 0x30, id, layer, k.length / 2, i, c.length / 2, ...c]); } return out; };
  const commit = (id, layer, k, c = crc(k)) => send(3, 0xfa, 0x31, id, layer, k.length / 2, c & 255, c >> 8);
  const write = (id, layer, t) => { const k = pairs(t); parts(id, layer, k).forEach(m => assert.equal(send(...m)[4], 0)); return commit(id, layer, k); };
  const type = (id, layer) => { if (!x.t_start(id, layer)) return null; const got = []; let s = 0; while (x.t_tick()) { assert.ok(++s < 1000); got.push([...mem().slice(x.t_step(), x.t_step() + 2)]); } return got; };
  return { x, send, parts, commit, write, type, flash };
}
const typed = steps => { // checks each press is followed by a release, then turns presses back into text
  steps.forEach((s, i) => { if (i % 2) assert.deepEqual(s, [0, 0]); });
  const all = Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i));
  return steps.filter((_, i) => i % 2 === 0).map(([m, u]) => all.find(c => { const p = pairs(c); return p[0] === m && p[1] === u; })).join('');
};
test('types an email address longer than 18 characters', () => {
  const p = pad(), t = 'firstname.lastname@example-company.co.uk';
  assert.equal(p.write(1, 1, t)[4], 0); assert.equal(typed(p.type(1, 1)), t);
  assert.equal(p.type(1, 2), null); assert.equal(p.type(2, 1), null);
});
test('holds the full 120, and repeats letters properly', () => {
  const p = pad(), t = 'aab@'.repeat(30); p.write(24, 3, t); assert.equal(typed(p.type(24, 3)), t);
  assert.equal(p.send(3, 0xfa, 0x30, 1, 1, 121, 0, 1)[4], 1);
});
test('survives a restart, and ignores a damaged save', () => {
  const p = pad(); p.write(5, 2, 'someone@example.com'); assert.equal(typed(pad(p.flash).type(5, 2)), 'someone@example.com');
  const b = p.flash.get(0); b[20] ^= 1; assert.equal(pad(new Map([[0, b]])).type(5, 2), null);
});
test('a failed update keeps the old text', () => {
  const p = pad(); p.write(1, 1, 'old text that stays'); const k = pairs('x'.repeat(60)), m = p.parts(1, 1, k);
  p.send(...m[0]); p.send(...m[2]); assert.equal(p.commit(1, 1, k)[4], 2);
  m.forEach(q => p.send(...q)); assert.equal(p.commit(1, 1, k, 1)[4], 3);
  assert.equal(typed(p.type(1, 1)), 'old text that stays');
});
test('16 texts fit, a 17th is refused, removing one frees it', () => {
  const p = pad(); for (let i = 1; i <= 16; i++) assert.equal(p.write(i, 1, 'text ' + i)[4], 0);
  assert.equal(p.write(17, 1, 'no room')[4], 4); assert.equal(p.write(3, 1, 'replaced')[4], 0); assert.equal(typed(p.type(3, 1)), 'replaced');
  p.send(3, 0xfa, 0x33, 9, 1); assert.equal(p.type(9, 1), null); assert.equal(p.write(17, 1, 'fits')[4], 0);
});
test('bad messages are refused, and other commands are left alone', () => {
  const p = pad(); assert.equal(p.send(3, 0xfa, 0x30, 0, 1, 5, 0, 5)[4], 1); assert.equal(p.send(3, 0xfa, 0x30, 1, 4, 5, 0, 5)[4], 1);
  assert.equal(p.send(3, 0xfa, 0x30, 1, 1, 100, 99, 2)[4], 1); assert.equal(p.send(3, 0xfa, 0x30, 1, 1, 100, 0, 29)[4], 1);
  assert.equal(p.send(3, 0xfa, 12, 3, 1), null); assert.equal(p.send(3, 0xfe, 1, 1, 1), null); assert.equal(p.send(3, 0xfa, 0xf0, 0x55, 0xaa), null);
});
test('reprogramming or pressing again while typing does not mix texts', () => {
  const p = pad(); p.write(1, 1, 'abc'); p.write(2, 1, 'xyz'); p.x.t_start(1, 1); p.x.t_tick(); p.write(1, 1, 'new'); p.x.t_start(2, 1);
  let n = 1; while (p.x.t_tick()) n++; assert.equal(n, 6); assert.equal(typed(p.type(1, 1)), 'new');
});
