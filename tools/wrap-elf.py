"""Wraps raw code in a minimal ELF so the disassembler can read it. python wrap-elf.py app.bin model.elf out.elf [address]"""
import struct, sys
code, model = open(sys.argv[1], 'rb').read(), open(sys.argv[2], 'rb').read()
at = int(sys.argv[4], 0) if len(sys.argv) > 4 else 0x1e00120
machine, eflags = struct.unpack_from('<H', model, 18)[0], struct.unpack_from('<I', model, 36)[0]
names = b'\0.text\0.shstrtab\0.symtab\0.strtab\0'
strs = b'\0app_start\0'
sym = b'\0' * 16 + struct.pack('<IIIBBH', 1, at, len(code), 0x12, 0, 1)
off = 52; o_names = off + len(code); o_sym = (o_names + len(names) + 3) & ~3; o_str = o_sym + len(sym); o_sh = (o_str + len(strs) + 3) & ~3
sh = lambda *a: struct.pack('<10I', *a)
eh = b'\x7fELF\1\1\1' + b'\0' * 9 + struct.pack('<HHIIIIIHHHHHH', 2, machine, 1, at, 0, o_sh, eflags, 52, 0, 0, 40, 5, 2)
b = bytearray(o_sh); b[:52] = eh; b[off:off + len(code)] = code; b[o_names:o_names + len(names)] = names; b[o_sym:o_sym + 32] = sym; b[o_str:o_str + len(strs)] = strs
b += sh(*[0] * 10) + sh(1, 1, 6, at, off, len(code), 0, 0, 2, 0) + sh(7, 3, 0, 0, o_names, len(names), 0, 0, 1, 0) + sh(17, 2, 0, 0, o_sym, 32, 4, 1, 4, 16) + sh(25, 3, 0, 0, o_str, len(strs), 0, 0, 1, 0)
open(sys.argv[3], 'wb').write(b)
