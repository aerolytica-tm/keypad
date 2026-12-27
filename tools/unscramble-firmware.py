"""Unscrambles the app inside a firmware copy, for reading only. python tools/unscramble-firmware.py copy.bin output.bin"""
import re, sys
from pathlib import Path

def crc16(data, c=0):
    for b in data:
        c ^= b << 8
        for _ in range(8):
            c = ((c << 1) ^ 0x1021 if c & 0x8000 else c << 1) & 0xFFFF
    return c

def enc(data, key=0xFFFF):
    o = bytearray(data)
    for i in range(len(o)):
        o[i] ^= key & 255
        key = ((key << 1) ^ (0x1021 if key & 0x8000 else 0)) & 0xFFFF
    return bytes(o)

def chip_key(scrambled):
    """The loader sends the 16-bit key through JieLi's 'CrcDecode' scrambling."""
    magic = '孟黎我爱你，玉林'.encode('gb2312')
    crc, out = crc16(b'\xff\xff', 0xFFFF), bytearray(scrambled[::-1])
    for i in range(len(out)):
        crc = crc16(magic[i % len(magic):i % len(magic) + 1], crc)
        out[i] ^= crc & 255
    return int.from_bytes(out, 'little')

def sfc(data, key, base=0):
    """Flash is scrambled in 32-byte blocks, each with the key XOR (address / 4)."""
    return b''.join(enc(data[i:i + 32], (key ^ ((base + i) >> 2)) & 0xFFFF) for i in range(0, len(data), 32))

if __name__ == '__main__':
    p = Path(sys.argv[1]); d = p.read_bytes()
    key = chip_key(bytes.fromhex(re.search(r'chip key (\w+)', p.with_suffix('.txt').read_text())[1]))
    print(f'chip key {key:#06x}')
    app = d[0x1400:0x1400 + 261888]
    for base in (0, 0x1400):
        for a in (0, 0x20, 0x100, 0x120):
            h = sfc(d[0x1400:0x2000], key, base)[a:a + 48]
            print(hex(base), hex(a), h.hex(), re.sub(rb'[^ -~]', b'.', h).decode())
