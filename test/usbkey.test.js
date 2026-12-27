// Runs the Raspberry Pi signal code (compiled by firmware/pi/build-test.sh) against a simulated chip and PC port.
const test = require('node:test'), assert = require('node:assert'), fs = require('node:fs'), path = require('node:path');
const wasm = new WebAssembly.Module(fs.readFileSync(path.join(__dirname, '../firmware/pi/usbkey.test.wasm')));
const DP = 17, DM = 22;
function run({ powerAt = Infinity, key = 0x16ef, limit = 100000, stopAt = Infinity, glitchAt = Infinity, step = 1 } = {}) {
  let t = 0, x, shift = 0, prev = 0, up = false, foundAt = null, bits = 0;
  const out = { [DP]: 0, [DM]: 0 }, driven = { [DP]: false, [DM]: false }, s = { highRelease: 0, late: 0 };
  const level = p => driven[p] ? out[p] : p === DP && (up || (t >= glitchAt && t < glitchAt + 2)) ? 1 : 0;
  const edge = () => { // the chip reads D- as D+ rises
    const now = level(DP);
    if (now && !prev && t >= powerAt && !up) { shift = ((shift << 1) | level(DM)) & 0xffff; bits++; if (shift === key) { up = true; foundAt = t; } }
    prev = now;
  };
  const tick = us => { t += us; if (t >= stopAt) new Int32Array(x.memory.buffer)[x.__heap_base.value / 4] = 1; if (up && t > foundAt + 60 && (driven[DP] || driven[DM])) s.late++; edge(); };
  x = new WebAssembly.Instance(wasm, { env: {
    line_level: (p, h) => { out[p] = h; edge(); }, line_drive: p => { driven[p] = true; edge(); },
    line_release: p => { if (p === DP && driven[p] && out[p]) s.highRelease++; driven[p] = false; edge(); },
    line_read: level, wait_us: us => { for (let i = 0; i < us; i++) tick(step); }, now_us: () => t } }).exports;
  const found = x.send_key(limit, x.__heap_base.value);
  return { found, t, foundAt, bits, driven, ...s };
}
const released = r => assert.deepEqual(r.driven, { [DP]: false, [DM]: false });
test('the chip hears 0x16EF whenever it powers up, and both wires are let go quickly', () => {
  for (let at = 0; at < 1500; at += 7) {
    const r = run({ powerAt: 500 + at });
    assert.equal(r.found, 1); assert.ok(r.t - r.foundAt < 40, `${r.t - r.foundAt} us`); assert.equal(r.late, 0); assert.equal(r.highRelease, 0); released(r);
  }
});
test('still works when the Pi runs three times slower than asked', () => { const r = run({ powerAt: 900, step: 3 }); assert.equal(r.found, 1); released(r); });
test('gives up after the time limit, with the wires released', () => { const r = run({ limit: 20000 }); assert.equal(r.found, 0); assert.ok(r.t >= 20000 && r.t < 21000); released(r); });
test('a chip expecting another signal is not reported as found', () => { const r = run({ powerAt: 0, key: 0x1234 }); assert.equal(r.found, 0); released(r); });
test('ignores a 2 microsecond glitch on D+', () => { for (let g = 1000; g < 1100; g++) assert.equal(run({ glitchAt: g, limit: 5000 }).found, 0); });
test('stops early when asked, with the wires released', () => { const r = run({ stopAt: 3000 }); assert.equal(r.found, 0); assert.ok(r.t < 4000); released(r); });
