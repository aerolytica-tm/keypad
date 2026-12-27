"""Puts a built program into a copy of the keypad's original flash.
  python tools/make-image.py original-copy.bin app.bin p11_code.bin output.bin

These change: the program, the small power-management file that must match it (p11_code.bin, from the same SDK), their checksums, and
the saved settings, which are blanked. The bootloader, chip settings, file positions and calibration stay exactly as they were.
The program is padded to the original's length so nothing moves.
"""
import hashlib, importlib.util, re, struct, sys
from pathlib import Path

_s = importlib.util.spec_from_file_location('unscramble', Path(__file__).with_name('unscramble-firmware.py'))
u = importlib.util.module_from_spec(_s)
_s.loader.exec_module(u)
AREA, HEAD = 0x1400, 32


def entry(b):
    crc, data_crc, at, size = struct.unpack('<HHII', b[:12])
    if u.crc16(b[2:32]) != crc:
        raise ValueError('A file entry in the original copy is damaged')
    return b[16:32].split(b'\xff')[0].split(b'\0')[0].decode('ascii'), data_crc, at, size


def files(area):
    out = {}
    for i in range(0, 0x100, HEAD):
        if area[i:i + HEAD] == b'\xff' * HEAD:
            break
        name, *rest = entry(area[i:i + HEAD])
        out[name] = (i, *rest)
    return out


def set_crc(area, i, data_crc):
    area[i + 2:i + 4] = data_crc.to_bytes(2, 'little')
    area[i:i + 2] = u.crc16(area[i + 2:i + HEAD]).to_bytes(2, 'little')


def make(original, key, app, p11):
    area_len = struct.unpack('<I', u.enc(original[:HEAD])[8:12])[0]
    area = bytearray(u.sfc(original[AREA:AREA + area_len], key))
    f = files(area)
    (i, crc, at, size), (h, head_crc, _, head_len) = f['app.bin'], f['app_area_head']
    vm_at, vm_len = f['VM'][2:]
    if u.crc16(area[at:at + size]) != crc or u.crc16(area[HEAD:head_len]) != head_crc:
        raise ValueError('The program in the original copy does not match its checksum')
    if len(app) > size:
        raise ValueError(f'The new program is too big: {len(app)} of {size} bytes')
    p, end = head_len, head_len + HEAD + len(p11)           # p11_code.bin follows the program's files, with its own entry
    name, p11_crc, p11_at, p11_len = entry(area[p:p + HEAD])
    if (name, p11_at, p11_len, len(p11)) != ('p11_code.bin', HEAD, HEAD + 4096, 4096) or u.crc16(area[p + HEAD:end]) != p11_crc:
        raise ValueError('p11_code.bin is not where expected')
    if AREA + end > vm_at - 32 or original[AREA + end:vm_at - 32] != b'\xff' * (vm_at - 32 - AREA - end):
        raise ValueError('There is something unexpected between the program and the saved settings')
    area[at:at + size] = app.ljust(size, b'\xff')
    set_crc(area, i, u.crc16(area[at:at + size]))
    set_crc(area, h, u.crc16(area[HEAD:head_len]))
    area[p + HEAD:end] = p11
    set_crc(area, p, u.crc16(p11))
    out = bytearray(original)
    out[AREA:AREA + end] = u.sfc(bytes(area[:end + 32]), key)[:end]
    out[vm_at:vm_at + vm_len] = b'\xff' * vm_len
    return bytes(out)


if __name__ == '__main__':
    if len(sys.argv) != 5:
        sys.exit(__doc__)
    src, app, p11, dst = map(Path, sys.argv[1:])
    note = src.with_suffix('.txt').read_text(encoding='utf-8')
    data = src.read_bytes()
    if hashlib.sha256(data).hexdigest() != re.search(r'SHA-256 (\w{64})', note)[1]:
        sys.exit('The original copy does not match its recorded hash')
    img = make(data, u.chip_key(bytes.fromhex(re.search(r'chip key (\w+)', note)[1])), app.read_bytes(), p11.read_bytes())
    dst.write_bytes(img)
    sha = hashlib.sha256(img).hexdigest()
    dst.with_suffix('.txt').write_text(re.sub(r'SHA-256 \w{64}', 'SHA-256 ' + sha, note).replace('Read twice, identical', f'Made from {src.name} and {app.name}'), encoding='utf-8')
    print(dst, len(img), 'bytes, SHA-256', sha)
