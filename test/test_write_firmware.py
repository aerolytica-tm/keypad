# Installs and restores on a simulated chip, using the real image files.  python test/test_write_firmware.py
# Needs your own copy of a keypad's original firmware and a built image, neither of which is in the repository.
import contextlib, importlib.util, io, random, re, struct, sys, tempfile, unittest
from pathlib import Path
ROOT = Path(__file__).parent.parent
def load(name):
    s = importlib.util.spec_from_file_location(name.replace('-', '_'), ROOT / 'tools' / (name + '.py')); m = importlib.util.module_from_spec(s); s.loader.exec_module(m); return m
wf, mi = load('write-firmware'), load('make-image')
ORIGINAL = next((ROOT / 'backups/firmware').glob('*-original-firmware.bin'), None); IMAGE = ROOT / 'build/keypad-firmware.bin'
if not ORIGINAL or not IMAGE.exists(): sys.exit('Skipped: needs an original firmware copy in backups/firmware and build/keypad-firmware.bin')
OLD, NEW = ORIGINAL.read_bytes(), IMAGE.read_bytes(); LOADER = random.Random(1).randbytes(23040)
SCRAMBLED = bytes.fromhex(re.search(r'chip key (\w+)', ORIGINAL.with_suffix('.txt').read_text(encoding='utf-8'))[1]); KEY = mi.u.chip_key(SCRAMBLED)

class Chip:  # flash that behaves like flash: erase sets bits, writing can only clear them
    def __init__(self, flash, key=SCRAMBLED, die_after=None, bad_write=None, name=b'BD19    UBOOT1.00       '):
        self.f, self.key, self.die, self.bad, self.name, self.n, self.log, self.helper = bytearray(flash), key, die_after, bad_write, name, 0, [], False
        self.ident = bytes.fromhex(wf.load(ORIGINAL)[2])
    def execute(self, cdb, out, want):
        op, at = int.from_bytes(cdb[:2], 'big'), int.from_bytes(cdb[2:6], 'big'); self.log.append((op, at))
        if cdb[0] == 0x12: return b'\0' * 8 + self.name + b'1.00'
        if op == 0xFB06: return None
        if op == 0xFB08: self.helper = True; return cdb[:2] + b'\0' * 14
        assert self.helper
        if op == 0xFC14: return cdb[:2] + (32768).to_bytes(4, 'big') + b'\0' * 10
        if op == 0xFC09: return cdb[:2] + b'\0' * 4 + self.key + b'\0' * 8
        if op == 0xFC0A: return cdb[:2] + b'\3\0' + self.ident + b'\0' * 8
        if op == 0xFD05: return bytes(self.f[at:at + want])
        self.n += 1
        if self.die and self.n > self.die: raise OSError('unplugged')
        if op == 0xFB01: self.f[at:at + 4096] = b'\xff' * 4096; return cdb[:2] + b'\0' * 14
        if op == 0xFB04:
            assert wf.b.crc16(out).to_bytes(2, 'little') == cdb[9:11] and len(out) == int.from_bytes(cdb[6:8], 'big')
            for i, v in enumerate(out): self.f[at + i] &= v
            if self.n == self.bad: self.f[at] ^= 0x55
            return None
        raise AssertionError(hex(op))

class T(unittest.TestCase):
    def go(self, chip, image=IMAGE, write=True):
        t = tempfile.TemporaryDirectory(); self.addCleanup(t.cleanup); self.saved = Path(t.name)
        with contextlib.redirect_stdout(io.StringIO()):
            try: return wf.install(wf.Writer(chip, LOADER), image, ORIGINAL, self.saved, write)
            except RuntimeError as e: return str(e)
    def test_install_then_restore(self):
        c = Chip(OLD); self.go(c); self.assertEqual(c.f, NEW)
        c = Chip(c.f); self.go(c, ORIGINAL); self.assertEqual(c.f, OLD); self.assertEqual(next(self.saved.iterdir()).read_bytes(), NEW)
    def test_check_writes_nothing(self):
        c = Chip(OLD); self.assertGreater(len(self.go(c, write=False)), 10); self.assertEqual(c.f, OLD); self.assertFalse({0xFB01, 0xFB04} & {o for o, _ in c.log})
    def test_unplugging_at_any_moment_leaves_no_startable_program_and_can_be_repaired(self):
        whole = Chip(OLD); self.go(whole)
        for n in range(1, whole.n):
            c = Chip(OLD, die_after=n); self.assertIn('could not be written', self.go(c))
            self.assertTrue(c.f == NEW or c.f[:4096] == b'\xff' * 4096, n)
            if n % 9 == 1:
                for image, want in ((IMAGE, NEW), (ORIGINAL, OLD)): d = Chip(c.f); self.go(d, image); self.assertEqual(d.f, want)
    def test_a_bad_write_is_repeated(self): c = Chip(OLD, bad_write=30); self.go(c); self.assertEqual(c.f, NEW)
    def test_another_chip_is_refused(self):
        for c in (Chip(OLD, key=b'\1\2'), Chip(OLD, name=b'BR17    UBOOT1.00       ')): self.assertIn('Nothing', self.go(c)); self.assertEqual(c.f, OLD)
    def test_dangerous_commands_are_refused(self):
        w = wf.Writer(Chip(OLD), LOADER); w.stage = 'helper'
        for unlocked in (False, True):
            w.unlocked = unlocked
            for op in (0xFB00, 0xFB02, 0xFC12, 0xFC0D, 0xFB06, 0xFB31):
                with self.assertRaises(RuntimeError): w.run(op.to_bytes(2, 'big') + b'\0' * 14)
        w.unlocked = False
        with self.assertRaises(RuntimeError): w.erase(0)
    def test_image_changes_only_the_program_and_saved_settings(self):
        a, b = (mi.u.sfc(x[0x1400:0x1400 + 0x3ff00], KEY) for x in (OLD, NEW)); fa, fb = mi.files(a), mi.files(b)
        self.assertEqual(OLD[:0x1400], NEW[:0x1400]); self.assertEqual(OLD[0x3ef00:], NEW[0x3ef00:])
        i, crc, at, size = fb['app.bin']; app = (ROOT / 'build/app.bin').read_bytes()
        self.assertEqual(b[at:at + len(app)], app); self.assertEqual(mi.u.crc16(b[at:at + size]), crc); self.assertEqual(mi.u.crc16(b[32:fb['app_area_head'][3]]), fb['app_area_head'][1])
        self.assertEqual({k: (v[0], *v[2:]) for k, v in fa.items()}, {k: (v[0], *v[2:]) for k, v in fb.items()})
        h = fb['app_area_head'][3]; p11 = (ROOT / 'vendor/fw-AC63_BT_SDK/cpu/bd19/tools/p11_code.bin').read_bytes(); self.assertEqual(b[h + 32:h + 32 + 4096], p11); self.assertEqual(mi.entry(b[h:h + 32]), ('p11_code.bin', mi.u.crc16(p11), 32, 4128)); self.assertEqual(NEW[0x2a7f2:0x2a900], OLD[0x2a7f2:0x2a900])
        c = fa['cfg_tool.bin']; self.assertEqual(a[c[2]:c[2] + c[3]], b[c[2]:c[2] + c[3]]); self.assertEqual(NEW[0x2a900:0x3ef00], b'\xff' * 0x14600)
    def test_image_builder_reproduces_the_original_program(self):
        a = mi.u.sfc(OLD[0x1400:0x1400 + 0x3ff00], KEY); _, _, at, size = mi.files(a)['app.bin']; h = mi.files(a)['app_area_head'][3]; again = mi.make(OLD, KEY, a[at:at + size], a[h + 32:h + 32 + 4096])
        self.assertEqual(again[:0x2a900], OLD[:0x2a900])
unittest.main() if __name__ == '__main__' else None
