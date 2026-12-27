"""Unpacks files from JieLi's compiler installer (Inno Setup 5.5.7) WITHOUT running it, checking each file's SHA-1.

  python unpack-compiler.py installer.exe list
  python unpack-compiler.py installer.exe extract output-folder C:\\JL\\pi32\\
"""
import hashlib, lzma, struct, sys
from pathlib import Path


def blocks(d, at):
    while True:
        crc, size, comp = struct.unpack_from('<IIB', d, at)
        at += 9
        end, raw = at + size, b''
        while at < end:
            raw += d[at + 4:min(at + 4100, end)]
            at += 4100
        yield lzma1(raw) if comp else raw
        at = end


def lzma1(raw):
    return lzma_reader(raw[:5]).decompress(raw[5:])


def lzma_reader(props):
    p = props[0]
    return lzma.LZMADecompressor(lzma.FORMAT_RAW, filters=[{'id': lzma.FILTER_LZMA1, 'dict_size': struct.unpack('<I', props[1:5])[0],
                                                          'lc': p % 9, 'lp': p // 9 % 5, 'pb': p // 45}])


def strings(b, at, n):
    out = []
    for _ in range(n):
        size = struct.unpack_from('<I', b, at)[0]
        if size > 4000 or size % 2:
            return None, at
        try:
            out.append(b[at + 4:at + 4 + size].decode('utf-16le'))
        except UnicodeDecodeError:
            return None, at
        at += 4 + size
    return out, at


def unfilter(data):
    """Undoes Inno Setup 5.3.9+'s rewriting of x86 call and jump addresses."""
    b, i, n = bytearray(data), 0, len(data)
    while i < n - 4:
        if b[i] in (0xE8, 0xE9):
            if 0x10000 - i % 0x10000 < 5:
                i += 1
                continue
            if b[i + 4] in (0, 0xFF):
                addr = (i + 5) & 0xFFFFFF
                rel = ((b[i + 1] | b[i + 2] << 8 | b[i + 3] << 16) - addr) & 0xFFFFFF
                b[i + 1:i + 4] = rel.to_bytes(3, 'little')
                if rel & 0x800000:
                    b[i + 4] ^= 0xFF
            i += 5
        else:
            i += 1
    return bytes(b)


def load(path):
    d = Path(path).read_bytes()
    at = d.index(b'Inno Setup Setup Data (5.5.7) (u)', 0x100000)
    gen = blocks(d, at + 64)
    return d, next(gen), next(gen)


def files(head):
    """File entries: ten strings, versions, then the number of the matching data entry."""
    at, found = 0, []
    while (at := head.find('C:\\JL'.encode('utf-16le'), at)) >= 0:
        start = at - 8  # empty source string, then this string's length
        s, end = strings(head, start, 10) if start >= 0 else (None, 0)
        if s and s[0] == '' and s[1].startswith('C:\\JL'):
            found.append((s[1], struct.unpack_from('<i', head, end + 20)[0], s))
            at = end
        else:
            at += 2
    return found


def extract(path, keep):
    """Yields (name, contents) for the files keep() accepts. Each one must match its SHA-1."""
    d, head, table = load(path)
    want = {}
    for name, n, _ in files(head):
        if n >= 0 and keep(name):
            want.setdefault(n, []).append(name)
    base = d.index(b'zlb\x1a')
    recs = [struct.unpack_from('<IIIQQQ20sQIIH', table, i * 74) for i in range(len(table) // 74)]
    for chunk in sorted({r[2] for r in recs}):
        inside = sorted((r[3], n) for n, r in enumerate(recs) if r[2] == chunk)
        at, size = base + chunk, next(r[5] for r in recs if r[2] == chunk)
        assert d[at:at + 4] == b'zlb\x1a'
        raw = d[at + 4:at + 4 + size]
        try:
            dec = lzma_reader(raw[:5])
            out = dec.decompress(raw[5:])
        except (lzma.LZMAError, ValueError):
            code = raw[0]  # LZMA2: one byte gives the dictionary size
            dec = lzma.LZMADecompressor(lzma.FORMAT_RAW, filters=[{'id': lzma.FILTER_LZMA2, 'dict_size': (2 | code & 1) << (code // 2 + 11)}])
            out = dec.decompress(raw[1:])
        for off, n in inside:
            if n not in want:
                continue
            data = out[off:off + recs[n][4]]
            if hashlib.sha1(data).digest() != recs[n][6]:
                data = unfilter(data)
            if hashlib.sha1(data).digest() != recs[n][6]:
                raise RuntimeError('SHA-1 does not match: ' + want[n][0])
            for name in want[n]:
                yield name, data


if __name__ == '__main__':
    if sys.argv[2] == 'list':
        for f in files(load(sys.argv[1])[1]):
            print(f[0])
    else:
        folder, prefix, count = Path(sys.argv[3]).resolve(), sys.argv[4], 0
        for name, data in extract(sys.argv[1], lambda n: n.startswith(prefix)):
            to = (folder / name[len('C:\\JL\\'):].replace('\\', '/')).resolve()
            if folder not in to.parents:
                raise RuntimeError('Unsafe name: ' + name)
            to.parent.mkdir(parents=True, exist_ok=True)
            to.write_bytes(data)
            count += 1
        print(count, 'files unpacked, all checksums match')
