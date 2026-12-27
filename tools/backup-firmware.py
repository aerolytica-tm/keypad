"""Copies the original firmware from a JieLi AC632N chip in USB update mode ("BD19 UBOOT1.00"). It only reads the flash memory.

The chip can't read out its own flash until a small helper, bd19loader.bin, is put in its temporary memory. That helper comes
from github.com/kagaimiq/jl-uboot-tool (MIT) and is gone when the power goes. The order of the commands follows deck_dump.py in
github.com/vv7r/deck-macropad (MIT). Every command goes through allowed(), which refuses anything that erases or writes flash.

Run as administrator:  python backup-firmware.py F: bd19loader.bin output-folder
"""
import ctypes, hashlib, sys, time
from pathlib import Path

LOADER_SHA256 = 'faa1b519a3ff1b082f11ccafac8c73d31150161ac972ef9f1934002bcbb8df4f'
LOADER_AT = 0x2000
READS = {0xFD05, 0xFC09, 0xFC0A, 0xFC14}  # read flash, chip key, flash details, buffer size


def allowed(cdb, stage, loader_len):
    if cdb[0] == 0x12:
        return True  # "who are you?"
    op, at = int.from_bytes(cdb[:2], 'big'), int.from_bytes(cdb[2:6], 'big')
    if stage == 'start':
        n = int.from_bytes(cdb[6:8], 'big')
        return (op == 0xFB06 and LOADER_AT <= at and at + n <= LOADER_AT + loader_len) or (op == 0xFB08 and at == LOADER_AT)
    return stage == 'helper' and op in READS


def crc16(data):
    c = 0
    for b in data:
        c ^= b << 8
        for _ in range(8):
            c = ((c << 1) ^ 0x1021 if c & 0x8000 else c << 1) & 0xFFFF
    return c


class Chip:
    def __init__(self, drive, loader):
        self.drive, self.loader, self.stage = drive, loader, 'start'

    def run(self, cdb, out=None, want=0):
        cdb = cdb if cdb[0] == 0x12 else cdb.ljust(16, b'\xff')
        if not allowed(cdb, self.stage, len(self.loader)):
            raise RuntimeError('Refused: ' + cdb.hex())
        return self.drive.execute(cdb, out, want)

    def ask(self, op, args=b''):
        r = self.run(op.to_bytes(2, 'big') + args, want=16)
        if r[:2] != op.to_bytes(2, 'big'):
            raise RuntimeError(f'Unexpected answer to {op:04x}: {r.hex()}')
        return r[2:]

    def name(self):
        r = self.run(b'\x12\0\0\0\x24\0', want=36)
        return r[8:16].decode('ascii', 'replace').strip(), r[16:32].decode('ascii', 'replace').strip()

    def start_helper(self):
        for i in range(0, len(self.loader), 512):
            part = self.loader[i:i + 512]
            self.run(b'\xfb\x06' + (LOADER_AT + i).to_bytes(4, 'big') + len(part).to_bytes(2, 'big') + b'\0'
                     + crc16(part).to_bytes(2, 'little'), out=part)
        self.ask(0xFB08, LOADER_AT.to_bytes(4, 'big') + b'\0\x01')
        self.stage = 'helper'
        time.sleep(0.3)

    def read(self, size, step):
        got = bytearray()
        while len(got) < size:
            n = min(step, size - len(got))
            part = self.run(b'\xfd\x05' + len(got).to_bytes(4, 'big') + n.to_bytes(2, 'big'), want=n)
            if len(part) != n:
                raise RuntimeError(f'Short read at {len(got):#x}')
            got += part
        return bytes(got)


def backup(chip, folder):
    who = chip.name()
    print('The drive says it is:', *who)
    if who != ('BD19', 'UBOOT1.00'):
        raise RuntimeError('This is not the expected chip in update mode. Nothing was sent to it.')
    chip.start_helper()
    step = int.from_bytes(chip.ask(0xFC14)[:4], 'big')
    key = chip.ask(0xFC09, (0xAC6900).to_bytes(4, 'big'))[4:6].hex()
    flash = chip.ask(0xFC0A)
    ident = flash[2:6]
    print(f'Buffer {step}, scrambled chip key {key}, flash type {flash[0]:#x}, id {ident.hex()}')
    # The id's size code may sit at either end, depending on the byte order.
    size = next((1 << c for c in (ident[0], ident[2]) if 0x10 <= c <= 0x18), None)
    if size is None:
        size = 0x100000
        print('Flash size not recognised, so reading 1 MB. A smaller flash will show up as repeats.')
    step = step if 256 <= step <= 0x8000 else 512
    a = chip.read(size, step)
    b = chip.read(size, step)
    folder.mkdir(parents=True, exist_ok=True)
    stamp = time.strftime('%Y-%m-%d-%H%M%S')
    if a != b:
        (folder / f'{stamp}-MISMATCH-1.bin').write_bytes(a)
        (folder / f'{stamp}-MISMATCH-2.bin').write_bytes(b)
        raise RuntimeError('The two reads differ, so this is NOT a good backup.')
    if len(set(a)) < 16:
        raise RuntimeError('The flash reads as blank, so this is NOT a good backup. Nothing was saved.')
    sha = hashlib.sha256(a).hexdigest()
    out = folder / f'{stamp}-original-firmware.bin'
    out.write_bytes(a)
    half = '\nThe second half repeats the first, so the real size may be half.' if a[:size // 2] == a[size // 2:] else ''
    out.with_suffix('.txt').write_text(f'{who[0]} {who[1]}\nSize {size}\nSHA-256 {sha}\nScrambled chip key {key}\n'
                                       f'Flash id bytes {ident.hex()}\nRead twice, identical{half}\n', encoding='utf-8')
    print(f'GOOD BACKUP: {out}\n{size // 1024} KB, read twice and identical. SHA-256 {sha}{half}')
    return out


class Drive:
    """Sends raw commands to a Windows drive letter."""
    class Pass(ctypes.Structure):
        _fields_ = [('len', ctypes.c_uint16), ('status', ctypes.c_uint8), ('path', ctypes.c_uint8), ('target', ctypes.c_uint8),
                    ('lun', ctypes.c_uint8), ('cdb_len', ctypes.c_uint8), ('sense_len', ctypes.c_uint8), ('dir', ctypes.c_uint8),
                    ('data_len', ctypes.c_uint32), ('timeout', ctypes.c_uint32), ('data', ctypes.c_void_p),
                    ('sense_at', ctypes.c_uint32), ('cdb', ctypes.c_uint8 * 16)]

    def __init__(self, letter):
        self.k = ctypes.WinDLL('kernel32', use_last_error=True)
        self.k.CreateFileW.restype = ctypes.c_void_p
        self.k.CreateFileW.argtypes = [ctypes.c_wchar_p, ctypes.c_uint32, ctypes.c_uint32, ctypes.c_void_p, ctypes.c_uint32,
                                       ctypes.c_uint32, ctypes.c_void_p]
        self.k.DeviceIoControl.argtypes = [ctypes.c_void_p, ctypes.c_uint32, ctypes.c_void_p, ctypes.c_uint32, ctypes.c_void_p,
                                           ctypes.c_uint32, ctypes.c_void_p, ctypes.c_void_p]
        self.k.CloseHandle.argtypes = [ctypes.c_void_p]
        self.h = self.k.CreateFileW(f'\\\\.\\{letter}:', 0xC0000000, 3, None, 3, 0, None)
        if self.h == ctypes.c_void_p(-1).value:
            raise ctypes.WinError(ctypes.get_last_error())

    def execute(self, cdb, out, want):
        n = len(out) if out else want
        buf = ctypes.create_string_buffer(bytes(out) if out else b'', n)
        p = self.Pass(len=ctypes.sizeof(self.Pass), target=1, cdb_len=len(cdb), dir=0 if out else 1, data_len=n, timeout=5,
                      data=ctypes.addressof(buf))
        p.cdb[:len(cdb)] = cdb
        done = ctypes.c_uint32()
        if not self.k.DeviceIoControl(self.h, 0x4D014, ctypes.byref(p), p.len, ctypes.byref(p), p.len, ctypes.byref(done), None):
            raise ctypes.WinError(ctypes.get_last_error())
        if p.status:
            raise RuntimeError(f'The chip refused {bytes(cdb[:2]).hex()} (status {p.status})')
        return None if out else buf.raw[:p.data_len]

    def close(self):
        self.k.CloseHandle(self.h)


def main():
    if len(sys.argv) != 4 or len(sys.argv[1].rstrip(':')) != 1 or sys.argv[1][0].upper() in 'C':
        sys.exit(__doc__)
    loader = Path(sys.argv[2]).read_bytes()
    if hashlib.sha256(loader).hexdigest() != LOADER_SHA256:
        sys.exit('bd19loader.bin is not the expected file. Nothing was done.')
    drive = Drive(sys.argv[1][0].upper())
    try:
        backup(Chip(drive, loader), Path(sys.argv[3]))
    except (RuntimeError, OSError) as e:
        sys.exit(f'STOPPED: {e}')
    finally:
        drive.close()


if __name__ == '__main__':
    main()
