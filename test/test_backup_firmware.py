# Runs the backup tool against a simulated chip.  python test/test_backup_firmware.py
import contextlib, importlib.util, io, os, random, tempfile, unittest
from pathlib import Path
spec = importlib.util.spec_from_file_location('bf', Path(__file__).parent.parent / 'tools' / 'backup-firmware.py')
bf = importlib.util.module_from_spec(spec); spec.loader.exec_module(bf)
LOADER = bytes(random.Random(1).randbytes(23040))

class FakeDrive:
    def __init__(self, flash, name=b'BD19    UBOOT1.00       ', flaky=False):
        self.flash, self.name, self.flaky, self.ram, self.running, self.log, self.reads = flash, name, flaky, {}, False, [], 0
    def execute(self, cdb, out, want):
        op, at = cdb[:2], int.from_bytes(cdb[2:6], 'big'); self.log.append(op)
        if cdb[0] == 0x12: return b'\0' * 8 + self.name + b'1.00'
        if op == b'\xfb\x06':
            assert bf.crc16(out).to_bytes(2, 'little') == cdb[9:11] and len(out) == int.from_bytes(cdb[6:8], 'big')
            self.ram[at] = out; return None
        if op == b'\xfb\x08':
            assert b''.join(self.ram[k] for k in sorted(self.ram)) == LOADER and cdb[6:8] == b'\0\x01'
            self.running = True; return (op + b'\0' * 14)
        assert self.running
        if op == b'\xfc\x14': return op + (4096).to_bytes(4, 'big') + b'\0' * 10
        if op == b'\xfc\x09': return op + b'\0\0\0\0\x12\x34' + b'\0' * 8
        if op == b'\xfc\x0a': return op + b'\x03\0' + b'\x13\x60\x85\0' + b'\0' * 8
        if op == b'\xfd\x05':
            self.reads += 1; d = bytearray(self.flash[at:at + want])
            if self.flaky and self.reads == 200: d[5] ^= 1
            return bytes(d)
        raise AssertionError(op)

class T(unittest.TestCase):
    def go(self, **kw):
        flash = random.Random(2).randbytes(512 * 1024) if 'flash' not in kw else kw.pop('flash')
        d, t = FakeDrive(flash, **kw), tempfile.TemporaryDirectory(); self.addCleanup(t.cleanup)
        with contextlib.redirect_stdout(io.StringIO()):
            try: r = bf.backup(bf.Chip(d, LOADER), Path(t.name))
            except RuntimeError as e: r = e
        return d, flash, r, os.listdir(t.name)
    def test_good_copy(self):
        d, flash, out, files = self.go(); self.assertEqual(out.read_bytes(), flash); self.assertEqual(len(files), 2)
        self.assertEqual(set(d.log), {b'\x12\0', b'\xfb\x06', b'\xfb\x08', b'\xfc\x14', b'\xfc\x09', b'\xfc\x0a', b'\xfd\x05'})
    def test_mismatch_is_not_a_backup(self):
        _, _, r, files = self.go(flaky=True); self.assertIn('NOT a good backup', str(r)); self.assertTrue(all('MISMATCH' in f for f in files))
    def test_blank_flash(self): self.assertIn('blank', str(self.go(flash=b'\xff' * 524288)[2]))
    def test_other_drive_is_left_alone(self):
        d, _, r, files = self.go(name=b'BR17    UBOOT1.00       '); self.assertIn('Nothing was sent', str(r)); self.assertEqual(d.log, [b'\x12\0']); self.assertEqual(files, [])
    def test_erase_and_write_are_refused(self):
        for stage in ('start', 'helper'):
            for op in (0xFB00, 0xFB01, 0xFB02, 0xFB04, 0xFC12, 0xFC0D, 0xFC0C, 0xFB31):
                self.assertFalse(bf.allowed(op.to_bytes(2, 'big') + bf.LOADER_AT.to_bytes(4, 'big') + b'\0' * 10, stage, len(LOADER)))
        self.assertFalse(bf.allowed(b'\xfb\x06' + (0x9000).to_bytes(4, 'big') + b'\2\0' + b'\0' * 8, 'start', len(LOADER)))
        self.assertFalse(bf.allowed(b'\xfb\x06' + bf.LOADER_AT.to_bytes(4, 'big') + b'\2\0' + b'\0' * 8, 'helper', len(LOADER)))
unittest.main() if __name__ == '__main__' else None
