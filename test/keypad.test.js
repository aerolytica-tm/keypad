// Runs the real firmware code (compiled by firmware/build-test.sh) with a pretend PC, pins and flash.
const test = require('node:test'), assert = require('node:assert'), fs = require('node:fs'), path = require('node:path');
const P = require('../protocol.js');
const wasm = new WebAssembly.Module(fs.readFileSync(path.join(__dirname, '../firmware/keypad.test.wasm')));
const crc = b => b.reduce((c, x) => { c ^= x << 8; for (let i = 0; i < 8; i++) c = (c & 0x8000 ? (c << 1) ^ 0x1021 : c << 1) & 0xffff; return c; }, 0xffff);
const pairs = t => P.textSteps({ text: t, layout: 'uk' }).flatMap(s => [s.mods, s.usage]);
const MATRIX = [[1, 2, 3, 4], [5, 6, 7, 8], [9, 10, 11, 12], [17, 20, 23]];
function pad(flash = new Map()) {
  let x, pc = true; const mem = () => new Uint8Array(x.memory.buffer);
  const out = { keys: [], media: [], mouse: [], replies: [], update: 0 };
  const js_out = (kind, p, size) => {
    const b = [...mem().slice(p, p + size)];
    if (kind >= 10) { flash.set(kind, b); return 1; }
    if (kind === 4) { out.update++; return 1; }
    if (!pc) return 0;
    [out.keys, out.media, out.mouse, out.replies][kind].push(b); return 1;
  };
  x = new WebAssembly.Instance(wasm, { env: { js_out } }).exports; x.k_init();
  for (const [k, b] of flash) { mem().set(b, k < 20 ? x.k_flash_layer() : x.k_flash_text()); k < 20 ? x.k_load_layer(k - 10) : x.k_load_text(k - 20); }
  const tick = (n = 1) => { while (n--) x.k_tick(); };
  const send = m => { mem().set(Uint8Array.from({ length: 64 }, (_, i) => m[i] || 0), x.k_msg()); x.k_receive(64); x.k_receive(1); tick(3); };
  const rows = [0, 0, 0, 0], scan = n => { while (n--) for (let c = 0; c < 4; c++) x.k_column(c, rows[c]); };
  const set = (id, down) => { const c = MATRIX.findIndex(r => r.includes(id)); rows[c] = down ? rows[c] | 1 << MATRIX[c].indexOf(id) : rows[c] & ~(1 << MATRIX[c].indexOf(id)); scan(4); };
  const press = id => { set(id, 1); tick(4); set(id, 0); tick(4); };
  const turn = (d, right) => { for (const [a, b] of right ? [[1, 0], [0, 0], [0, 1], [1, 1]] : [[0, 1], [0, 0], [1, 0], [1, 1]]) x.k_dial(d, a, b); };
  const button = () => { for (let i = 0; i < 30; i++) x.k_button(1); for (let i = 0; i < 30; i++) x.k_button(0); tick(2); };
  const read = l => { out.replies.length = 0; send([3, 0xfa, 12, 3, l]); tick(60); return out.replies.map(r => r.map(v => v.toString(16).padStart(2, '0')).join('-').toUpperCase()); };
  const text = (id, layer, t) => { const k = pairs(t); for (let i = 0; i < k.length / 2; i += 28) { const c = k.slice(2 * i, 2 * i + 56); send([3, 0xfa, 0x30, id, layer, k.length / 2, i, c.length / 2, ...c]); } const c = crc(k); send([3, 0xfa, 0x31, id, layer, k.length / 2, c & 255, c >> 8]); return out.replies.at(-1); };
  const lights = () => { const p = x.k_lights(); return Array.from({ length: 12 }, (_, i) => [...mem().slice(p + 3 * i, p + 3 * i + 3)]); };
  return { x, out, tick, send, set, press, turn, button, read, text, lights, flash, pc: v => { pc = v; }, action: (id, l, a) => P.encodeAction(id, l, a).forEach(send) };
}
const all = Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i));
const typed = keys => keys.filter(k => k[3]).map(k => all.find(c => { const p = pairs(c); return p[0] === k[1] && p[1] === k[3]; })).join('');

test('a key is held for as long as it is pressed', () => {
  const p = pad(); p.set(1, 1); p.tick(50); assert.deepEqual(p.out.keys, [[1, 0, 0, 0x68, 0, 0, 0, 0, 0]]);
  p.set(1, 0); p.tick(5); assert.deepEqual(p.out.keys[1], [1, 0, 0, 0, 0, 0, 0, 0, 0]);
});
test('a very quick tap still sends press and release', () => {
  const p = pad(); p.set(3, 1); p.set(3, 0); p.tick(10); assert.deepEqual(p.out.keys.map(k => k[3]), [0x6a, 0]);
});
test('contact bounce is ignored', () => { const p = pad(); for (let i = 0; i < 9; i++) p.x.k_column(0, i % 2); p.tick(9); assert.equal(p.out.keys.length, 0); });
test('every control on every layer types what it was given', () => {
  const p = pad(); for (let l = 0; l < 3; l++) {
    P.CONTROLS.forEach((c, i) => p.action(c.id, l, { type: 'keys', steps: [{ mods: l, usage: 4 + i }], delay: 0 }));
    P.CONTROLS.forEach((c, i) => {
      p.out.keys.length = 0; const d = Math.floor((c.keyId - 16) / 3), a = (c.keyId - 16) % 3;
      if (c.keyId < 16 || a === 1) p.press(c.keyId); else { p.turn(d, a === 2); p.tick(10); }
      assert.deepEqual(p.out.keys.map(k => [k[1], k[3]]), [[l, 4 + i], [0, 0]], c.id + ' layer ' + (l + 1));
    }); p.button();
  } assert.equal(p.x.k_layer(), 0);
});
test('a long email address types in full, and survives a restart', () => {
  const p = pad(), t = 'firstname.lastname+Orders@a-rather-long-company-name.co.uk';
  assert.equal(p.text(1, 1, t)[5], 0); p.press(1); p.tick(1000); assert.equal(typed(p.out.keys), t);
  p.out.keys.forEach((k, i) => assert.equal(!!k[3], i % 2 === 0));
  const q = pad(p.flash); q.press(1); q.tick(1000); assert.equal(typed(q.out.keys), t);
});
test('the longest text works on a dial, and two presses do not mix', () => {
  const p = pad(), t = 'aab@'.repeat(30); p.text(18, 1, t); p.text(2, 1, 'Second one'); p.turn(0, true); p.tick(20); p.press(2); p.tick(2000);
  assert.equal(typed(p.out.keys), t + 'Second one');
});
test('an ordinary setting replaces a long text for good', () => {
  const p = pad(); p.text(1, 1, 'x'.repeat(40)); p.action('k1', 0, { type: 'keys', steps: [{ mods: 0, usage: 4 }], delay: 0 });
  for (const q of [p, pad(p.flash)]) { q.out.keys.length = 0; q.press(1); q.tick(50); assert.equal(typed(q.out.keys), 'a'); }
});
test('a long text can be read back', () => {
  const p = pad(), t = 'Read me back, all of me, please: 0123456789'; p.text(5, 2, t); const got = [];
  for (let o = 0; o < t.length; o += 28) { p.send([3, 0xfa, 0x34, 5, 2, o]); const r = p.out.replies.at(-1); assert.deepEqual(r.slice(1, 7), [0xfa, 0x34, 5, 2, t.length, o]); got.push(...r.slice(8, 8 + 2 * r[7])); }
  assert.deepEqual(got, pairs(t));
});
test('macros keep their order and delay', () => {
  const p = pad(); p.action('k1', 0, { type: 'keys', steps: [{ mods: 1, usage: 4 }, { mods: 0, usage: 5 }], delay: 500 }); p.press(1); p.tick(80);
  assert.equal(p.out.keys.length, 2); p.tick(60); assert.deepEqual(p.out.keys.map(k => [k[1], k[3]]), [[1, 4], [0, 0], [0, 5], [0, 0]]);
});
test('media, clicks and scrolling', () => {
  const p = pad(); p.action('k1', 0, { type: 'media', id: 'mute' }); p.action('k2', 0, { type: 'mouse', id: 'right' }); p.action('d3cw', 0, { type: 'mouse', id: 'wheeldown' }); p.action('d1cw', 0, { type: 'media', id: 'volumeup' });
  p.press(1); assert.deepEqual(p.out.media, [[5, 0xe2, 0], [5, 0, 0]]); p.press(2); assert.deepEqual(p.out.mouse, [[2, 2, 0, 0, 0], [2, 0, 0, 0, 0]]);
  p.turn(2, true); p.turn(2, true); p.tick(30); assert.deepEqual(p.out.mouse.slice(2), [[2, 0, 0, 0, 255], [2, 0, 0, 0, 255]]);
  for (let i = 0; i < 5; i++) p.turn(0, true); p.tick(100); assert.equal(p.out.media.filter(m => m[1] === 0xe9).length, 5);
});
test('changing layer while a key is down does not leave it stuck', () => { const p = pad(); p.set(1, 1); p.tick(5); p.button(); p.set(1, 0); p.tick(5); assert.equal(p.out.keys.at(-1)[3], 0); });
// These two need a copy of a real keypad's settings, which isn't shared. They are skipped without one.
const BACKUP = { skip: !fs.existsSync(path.join(__dirname, '../backups/2026-12-23-original-raw.json')) && 'needs your own backup' };
test('saved settings can be written back and read out identically', BACKUP, () => {
  const raw = JSON.parse(fs.readFileSync(path.join(__dirname, '../backups/2026-12-23-original-raw.json'), 'utf8').replace(/^\uFEFF/, '')), p = pad();
  raw.layers.flat().forEach(r => { const b = r.split('-').map(h => parseInt(h, 16)); p.send([3, 0xfe, ...b.slice(2)]); }); p.send([3, 0xfd, 0xfe, 0xff]);
  for (const q of [p, pad(p.flash)]) for (let l = 1; l <= 3; l++) assert.deepEqual(q.read(l).sort(), raw.layers[l - 1].map(r => r.split('-').slice(0, 64).join('-')).sort());
});
test('says which firmware it is, and answers the hidden update command', () => {
  const p = pad(); p.send([3, 0xfb, 0xfb, 0xfb]); assert.deepEqual(p.out.replies.at(-1).slice(0, 10), [3, 0xfb, 12, 3, 75, 80, 1, 120, 16, 1]); p.send([3, 0xef, 0xef]); assert.equal(p.out.update, 1);
});
test('lights: each layer keeps its own setting', () => {
  const p = pad(); P.encodeLight(1, 'press', 'red').forEach(p.send); assert.deepEqual(p.lights()[0], [0, 0, 120]); p.button(); assert.ok(p.lights().flat().every(v => v === 0));
  p.set(4, 1); p.tick(3); const on = p.lights(); assert.deepEqual(on[3], [120, 0, 0]); assert.equal(on.flat().filter(Boolean).length, 1);
  p.set(4, 0); p.tick(3); for (let i = 0; i < 40; i++) p.lights(); assert.ok(p.lights().flat().every(v => v === 0));
});
test('presses made while the PC is asleep are not typed later', () => {
  const p = pad(); p.text(1, 1, 'secret text that is long'); p.pc(false); p.press(1); p.press(2); p.tick(900); p.pc(true); p.tick(900); assert.equal(typed(p.out.keys), '');
  assert.ok(!p.out.keys.some(k => k[3])); p.press(1); p.tick(900); assert.equal(typed(p.out.keys), 'secret text that is long');
});

// The real app code talking to the real firmware code, through a pretend USB connection.
const D = require('../device.js');
function usb(p) {
  const fns = new Set(); let sent = p.out.replies.length;
  return { opened: true, addEventListener: (_, f) => fns.add(f), removeEventListener: (_, f) => fns.delete(f),
    async sendReport(id, data) {
      p.send([id, ...data.slice(0, 63)]); p.tick(60);
      for (; sent < p.out.replies.length; sent++) for (const f of [...fns]) f({ reportId: 3, data: new DataView(Uint8Array.from([...p.out.replies[sent].slice(1), 0]).buffer) });
    } };
}
test('the app writes long texts, short texts and delays to this firmware and reads them back', async () => {
  const p = pad(), dev = usb(p), before = await D.read(dev, 50), t = 'firstname.lastname@a-rather-long-company-name.co.uk';
  assert.equal(before.takesLong, true);
  const bindings = { k1: { action: { type: 'text', text: t, layout: 'uk', enter: true } }, d2cw: { action: { type: 'text', text: 'z'.repeat(120), layout: 'uk', enter: false } },
    k2: { action: { type: 'text', text: 'short', layout: 'uk', enter: false } }, k3: { action: { type: 'keys', steps: [{ mods: 1, usage: 4 }, { mods: 0, usage: 5 }], delay: 1000 } } };
  const profile = { name: 'x', layers: [{ bindings }, { bindings: {} }, { bindings: {} }] }, { changes, blocked } = D.plan(profile, before);
  assert.deepEqual([changes.length, blocked.length], [4, 0]); assert.deepEqual(await D.write(dev, changes, before), { wrong: [], others: [] });
  const after = await D.read(usb(pad(p.flash)), 50); assert.equal(D.plan(profile, after).changes.length, 0);
  assert.deepEqual(after.flat().map(r => P.decodeReply(r)).find(r => r.controlId === 'k1' && r.layer === 0).action, bindings.k1.action);
  p.out.keys.length = 0; p.press(1); p.tick(1000); assert.equal(typed(p.out.keys.filter(k => k[3] !== 40)), t); assert.equal(p.out.keys.at(-2)[3], 40);
});
test('after installing, the app puts the saved original settings back', BACKUP, async () => {
  const fs = require('node:fs'), read = f => fs.readFileSync(__dirname + '/../backups/' + f, 'utf8').replace(/^\uFEFF/, '');
  const saved = P.cleanProfile(JSON.parse(read('2026-12-23-original.keypad.json'))), dev = usb(pad()), before = await D.read(dev, 50);
  const { changes, blocked } = D.plan(saved, before); assert.equal(blocked.length, 0);
  assert.deepEqual(await D.write(dev, changes, before), { wrong: [], others: [] });
  const actions = layers => Object.fromEntries(layers.flat().map(r => P.decodeReply(r)).map(r => [r.layer + r.controlId, r.action]));
  const was = actions(JSON.parse(read('2026-12-23-original-raw.json')).layers), now = actions(await D.read(dev, 50)), unset = Object.keys(was).filter(k => !was[k]);
  console.log('controls in the backup:', Object.keys(was).length, 'empty or unreadable there:', unset.join(' ') || 'none');
  for (const k of Object.keys(was)) if (was[k]) assert.deepEqual(now[k], was[k], k);
});
