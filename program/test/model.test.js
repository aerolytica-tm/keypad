// The program's setup logic against the real firmware code (firmware/keypad.test.wasm), with a pretend PC and flash.
const test = require('node:test'), assert = require('node:assert'), fs = require('node:fs'), path = require('node:path');
const P = require('../../protocol.js'), D = require('../../device.js'), M = require('../ui/model.js');
const wasm = new WebAssembly.Module(fs.readFileSync(path.join(__dirname, '../../firmware/keypad.test.wasm')));
function pad() {
  let x; const inputs = new Set(), log = [], keys = [], mem = () => new Uint8Array(x.memory.buffer);
  const js_out = (kind, p, size) => { const b = mem().slice(p, p + size); if (kind === 0) keys.push([...b]); if (kind === 3) setTimeout(() => inputs.forEach(f => f({ reportId: b[0], data: new DataView(b.buffer, 1) }))); return 1; };
  x = new WebAssembly.Instance(wasm, { env: { js_out } }).exports; x.k_init();
  return { log, keys, x, addEventListener: (_, f) => inputs.add(f), removeEventListener: (_, f) => inputs.delete(f),
    async sendReport(id, data) { const m = new Uint8Array(64); m.set([id, ...data.slice(0, 63)]); log.push([...m]); mem().set(m, x.k_msg()); x.k_receive(64); for (let i = 0; i < 80; i++) x.k_tick(); } };
}
const NONE = [null, null, null], read = async (p, opens) => M.fromPad(await D.read(p, 40), opens);
const layers = (b, light) => { const l = M.blankLayers(); l[0].bindings = b; if (light) l[0].light = light; return l; };
const b = (action, label = '') => ({ label, action });
const text = (t, enter = false) => b({ type: 'text', text: t, layout: 'uk', enter });
async function save(p, l, lights = NONE, opens = {}) { const before = await read(p, opens), c = M.compare(l, before, lights, opens); assert.deepEqual(c.blocked, []); const r = await M.write(p, c.changes, before, 0, 40); return { ...r, changes: c.changes }; }

test('what the keypad holds shows as a setup with nothing to save', async () => {
  const p = pad(), now = await read(p); assert.equal(now.takesLong, true);
  assert.deepEqual(M.compare(now.layers, now, NONE, {}), { changes: [], blocked: [] });
  assert.equal(M.labelOf(now.layers[0].bindings.k1), 'F13'); assert.equal(now.layers[1].bindings.k1, undefined);
});
test('every kind of action saves, reads back, and then shows nothing left to do', async () => {
  const p = pad(), l = layers({ k1: text('someone@example.com'), k2: text('a@b.co', true), k3: b({ type: 'keys', steps: [{ mods: 1, usage: 6 }, { mods: 1, usage: 25 }], delay: 500 }), k4: b({ type: 'media', id: 'mute' }), k5: b({ type: 'mouse', id: 'right' }), d3cw: b({ type: 'media', id: 'volumeup' }), k6: b({ type: 'open', kind: 'web', target: 'example.com' }) }, { mode: 'shock', colour: 'red' });
  const r = await save(p, l); assert.deepEqual([r.wrong, r.others], [[], []]);
  const opens = M.opensOf(l), after = M.fromPad(r.after, opens);
  assert.deepEqual(M.compare(l, after, [{ mode: 'shock', colour: 'red' }, null, null], opens).changes, []);
  assert.equal(after.layers[0].bindings.k6.action.type, 'open'); assert.deepEqual(after.layers[0].bindings.k2.action, l[0].bindings.k2.action);
});
test('a key set to nothing is cleared on the keypad', async () => {
  const p = pad(), r = await save(p, layers({})); assert.equal(r.changes.length, 12); assert.deepEqual(r.wrong, []);
  assert.deepEqual((await read(p)).layers[0].bindings, {});
});
test('clearing removes a long text too', async () => {
  const p = pad(); await save(p, layers({ k1: text('x'.repeat(100)) })); const r = await save(p, layers({})); assert.deepEqual(r.wrong, []); assert.equal((await read(p)).layers[0].bindings.k1, undefined);
});
test('sixteen long texts can be swapped for sixteen others; seventeen are held back', async () => {
  const p = pad(), many = (ids, t) => layers(Object.fromEntries(ids.map(i => [i, text(t + i + '-'.repeat(20))]))), ids = P.CONTROLS.map(c => c.id);
  await save(p, many(ids.slice(0, 16), 'first')); const r = await save(p, many(ids.slice(5, 21), 'second')); assert.deepEqual([r.wrong, r.others], [[], []]);
  assert.match(M.compare(many(ids.slice(0, 17), 'x'), await read(p), NONE, {}).blocked[0].why, /holds 16/);
});
test('each control on each layer has its own key press for opening things', () => {
  const all = [0, 1, 2].flatMap(l => P.CONTROLS.map(c => M.trigger(l, c.id)));
  assert.equal(new Set(all.map(t => t.mods + ' ' + t.usage)).size, 63); assert.ok(all.every(t => t.mods && t.usage >= 104 && t.usage <= 115));
});
test('the keypad sends the key press Windows is told to listen for', async () => {
  const p = pad(), a = b({ type: 'open', kind: 'file', target: 'C:\\Work' }); await save(p, layers({ k1: a })); p.keys.length = 0;
  for (let i = 0; i < 5; i++) p.x.k_column(0, 1); for (let i = 0; i < 9; i++) p.x.k_tick();
  const [item] = M.openItems(M.opensOf(layers({ k1: a }))), [, mods, , key] = p.keys[0];
  assert.equal(key - 104, item.Key - 0x7c); assert.equal((mods & 1 ? 2 : 0) | (mods & 2 ? 4 : 0) | (mods & 4 ? 1 : 0), item.Mods); assert.equal(item.Target, 'C:\\Work');
});
test('changing only what a key opens sends nothing to the keypad', async () => {
  const p = pad(), a = t => layers({ k1: b({ type: 'open', kind: 'web', target: t }) }), opens = M.opensOf(a('one.com')); await save(p, a('one.com'));
  const c = M.compare(a('two.com'), await read(p, opens), NONE, opens).changes.filter(c => c.id === 'k1'); assert.equal(c.length, 1); assert.equal(c[0].kind, 'open'); assert.equal(c[0].messages, undefined);
});
test('unfinished actions block saving and say why', async () => {
  const now = await read(pad());
  for (const [a, why] of [[text(''), /./], [text('x'.repeat(121)), /./], [text('日本'), /./], [b({ type: 'open', kind: 'app', target: '' }), /Choose/], [b({ type: 'open', kind: 'file', target: 'notes.txt' }), /full path/], [b({ type: 'open', kind: 'web', target: 'javascript:alert(1)' }), /website/], [b({ type: 'open', kind: 'web', target: 'file:///c:/x' }), /website/]]) {
    const { blocked } = M.compare(layers({ k1: a }), now, NONE, {}); assert.equal(blocked.length, 1, JSON.stringify(a)); assert.match(blocked[0].why, why);
  }
  for (const t of ['example.com', 'https://example.com/a?b=1', 'localhost:3000']) assert.equal(M.problem({ type: 'open', kind: 'web', target: t }), '');
});
test('lights are sent only when they differ from the last ones sent', async () => {
  const p = pad(), l = layers({}, { mode: 'press', colour: 'blue' }), now = await read(p), lights = x => M.compare(l, now, x, {}).changes.filter(c => c.kind === 'light').length;
  assert.equal(lights(NONE), 1); assert.equal(lights([{ mode: 'press', colour: 'blue' }, null, null]), 0); assert.equal(lights([{ mode: 'press', colour: 'red' }, null, null]), 1);
});
test("a setup exported by the older page opens, and unfinished work survives closing the window", () => {
  const old = { name: 'Old', layers: [{ bindings: { k1: { label: '', action: { type: 'keys', steps: [{ mods: 2, usage: 4 }], delay: 0 } } }, light: null }, { bindings: {}, light: null }, { bindings: {}, light: null }] };
  const s = M.clean(old); assert.equal(s.layers.length, 3); assert.ok(s.layers[0].bindings.k1);
  const half = { name: 'x', layers: layers({ k1: text(''), k2: b({ type: 'open', kind: 'app', target: '' }), k3: b({ type: 'keys', steps: [{ mods: 0, usage: 0 }], delay: 0 }) }) };
  const again = M.clean(JSON.parse(JSON.stringify(half))); assert.deepEqual(Object.keys(again.layers[0].bindings).sort(), ['k1', 'k2', 'k3']);
  for (const bad of [null, {}, { layers: [1] }, 'x']) assert.throws(() => M.clean(bad));
});
test('no message this program makes can be the update command', async () => {
  const p = pad(); await save(p, layers({ k1: text('y'.repeat(60)), k2: b({ type: 'media', id: 'mute' }) }, { mode: 'off', colour: 'blue' }));
  assert.ok(p.log.every(m => m[0] === 3 && [0xfa, 0xfb, 0xfd, 0xfe, 0xaa].includes(m[1])));
});
