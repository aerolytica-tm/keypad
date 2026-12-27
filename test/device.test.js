const test = require('node:test'), assert = require('node:assert');
const P = require('../protocol.js'), D = require('../device.js');
// A stand-in keypad that stores what it is sent and answers read requests the way the real one does.
function fakePad({ dead = false, corrupt = false } = {}) {
  const mem = new Map(), log = []; let fn = null;
  for (let l = 1; l <= 3; l++) for (const c of P.CONTROLS) { const b = new Uint8Array(64); b.set([0xfa, c.keyId, l, 1, 0, 0, 0, 0, 0, 1, 0, 4]); mem.set(l + ' ' + c.keyId, b); }
  return { mem, log, addEventListener: (_, f) => { fn = f; }, removeEventListener: () => { fn = null; },
    async sendReport(id, data) {
      assert.equal(id, 3); assert.equal(data.length, 64); log.push([...data]);
      if (data[0] === 0xfa && !dead) for (const c of P.CONTROLS) fn({ reportId: 3, data: new DataView(mem.get(data[3] + ' ' + c.keyId).buffer) });
      if (data[0] === 0xfe && data[3] <= 3) {
        const b = new Uint8Array(64); b.set(data); b[0] = 0xfa; if (data[3] === 2) b[9] = 1; if (corrupt) b[11] ^= 1;
        mem.set(data[2] + ' ' + data[1], b);
      }
    } };
}
const profile = b => ({ name: 'x', layers: [{ bindings: b }, { bindings: {} }, { bindings: {} }] });
const text = t => ({ label: '', action: { type: 'text', text: t, layout: 'uk', enter: false } });

test('writes only what differs, and confirms it', async () => {
  const pad = fakePad(), before = await D.read(pad, 50);
  const p = profile({ k1: { action: { type: 'keys', steps: [{ mods: 0, usage: 4 }], delay: 0 } }, k2: text('a@b.co'), d3cw: { action: { type: 'media', id: 'calculator' } } });
  const { changes, blocked } = D.plan(p, before);
  assert.deepEqual(changes.map(c => c.id), ['k2', 'd3cw']); assert.equal(blocked.length, 0);
  assert.deepEqual(await D.write(pad, changes, before), { wrong: [], others: [] });
  assert.equal(D.plan(p, await D.read(pad, 50)).changes.length, 0);
});
test('text that is too long is held back, not cut short', async () => {
  const { changes, blocked } = D.plan(profile({ k1: text('name.surname@example.com') }), await D.read(fakePad(), 50));
  assert.equal(changes.length, 0); assert.match(blocked[0].why, /not possible/);
});
test('a failed write is reported', async () => {
  const pad = fakePad({ corrupt: true }), before = await D.read(pad, 50);
  const r = await D.write(pad, D.plan(profile({ k2: text('hi') }), before).changes, before);
  assert.deepEqual(r.wrong, ['Layer 1, Key 2']);
});
test('a silent keypad is an error', () => assert.rejects(D.read(fakePad({ dead: true }), 30), /only reported 0/));
test('the read request matches the one proven on the real keypad', async () => {
  const pad = fakePad(); await D.read(pad, 30);
  const want = require('node:fs').readFileSync(__dirname + '/../tools/read-keypad.ps1', 'utf8').match(/\$tail = '([^']+)'/)[1].split(' ').map(x => parseInt(x, 16));
  const expect = new Array(64).fill(0); [0xfa, 12, 3, 1, ...want].forEach((v, i) => { expect[i] = v; });
  assert.deepEqual(pad.log[0], expect);
});
test('lights: sends the setting for that layer, saves it, and leaves the keys alone', async () => {
  const pad = fakePad(), before = await D.read(pad, 30); pad.log.length = 0;
  assert.deepEqual(await D.light(pad, 1, { mode: 'press', colour: 'blue' }, before), []);
  const sent = pad.log.filter(m => m[0] !== 0xfa && m[0] !== 0xfb), pad64 = a => [...a, ...new Array(64 - a.length).fill(0)];
  assert.deepEqual(sent, [pad64([0xfe, 0xb0, 2, 8, 0, 0, 0, 0, 0, 1, 0, 0x64]), pad64([0xfd, 0xfe, 0xff])]);
});
test('lights: a key setting that changes is reported', async () => {
  const pad = fakePad(), before = await D.read(pad, 30), real = pad.sendReport;
  pad.sendReport = (id, d) => { if (d[1] === 0xb0) pad.mem.get('1 3')[11] = 9; return real(id, d); };
  assert.deepEqual(await D.light(pad, 0, { mode: 'off', colour: 'white' }, before), ['Layer 1, Key 3']);
});
