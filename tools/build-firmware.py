"""Builds firmware with ONLY the unpacked JieLi compiler. Never runs the SDK's own programs, and never touches the keypad.

  python tools/build-firmware.py firmware-source.c [more.c ...]
The first file replaces the SDK's app_idle.c. Output: build/sdk.elf, build/app.bin, build/isd_config.ini
"""
import hashlib, os, re, shutil, subprocess, sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SDK = ROOT / 'vendor/fw-AC63_BT_SDK'
PI32 = ROOT / 'vendor/jl-compiler/unpacked/pi32'
BOARD = SDK / 'apps/hid/board/bd19'
OUT = ROOT / 'build'
ENV = dict(os.environ, PATH=f"{PI32 / 'bin'};{os.environ['SystemRoot']}\\System32")


def run(exe, *args):
    r = subprocess.run([str(PI32 / 'bin' / exe), *map(str, args)], cwd=BOARD, env=ENV, capture_output=True, text=True, errors='replace')
    if r.returncode:
        raise SystemExit(f'{exe} failed ({r.returncode})\n{" ".join(map(str, args))[-300:]}\n{(r.stdout + r.stderr)[-4000:]}')
    return r.stdout + r.stderr


def makefile():
    text = (BOARD / 'Makefile').read_text(encoding='utf-8').replace('\\\r\n', ' ').replace('\\\n', ' ')
    v = {}
    for name in ('CFLAGS', 'DEFINES', 'INCLUDES', 'c_SRC_FILES', 'LFLAGS'):
        v[name] = re.search(rf'^{name}\s*:=(.*)$', text, re.M).group(1).split()
        v[name] = [w.replace('$(SYS_INC_DIR)', str(PI32 / 'q32s-include')).replace('$(SYS_LIB_DIR)', str(PI32 / 'q32s-lib')) for w in v[name]]
        assert not any('$(' in w for w in v[name]), v[name]
    return v


def main():
    v = makefile()
    flags = v['CFLAGS'] + v['DEFINES'] + v['INCLUDES']
    shutil.rmtree(OUT, ignore_errors=True)
    OUT.mkdir()
    idle = SDK / 'apps/hid/examples/idle/app_idle.c'
    shutil.copyfile(sys.argv[1], idle)
    pre = ['-D__LD__', '-E', '-P']
    cpu = SDK / 'cpu/bd19'
    run('clang.exe', *flags, *pre, cpu / 'sdk_used_list.c', '-o', cpu / 'sdk_used_list.used')
    run('clang.exe', *flags, *pre, cpu / 'sdk_ld.c', '-o', cpu / 'sdk.ld')
    ini = OUT / 'isd_config.ini'
    run('clang.exe', *flags, *pre, cpu / 'tools/isd_config_rule.c', '-o', ini)
    ini.write_bytes(ini.read_bytes().replace(b'FLASH_WRITE_PROTECT = YES;', b'FLASH_WRITE_PROTECT = NO;'))

    def compile_one(job):
        n, src = job
        obj = OUT / 'obj' / f'{n:03}-{Path(src).stem}.o'
        run('clang.exe', *flags, '-I', Path(sys.argv[1]).resolve().parent, '-c', src, '-o', obj)
        return obj
    (OUT / 'obj').mkdir()
    srcs = [*v['c_SRC_FILES'], *[Path(a).resolve() for a in sys.argv[2:]]]
    with ThreadPoolExecutor(os.cpu_count()) as ex:
        objs = list(ex.map(compile_one, enumerate(srcs)))
    print(len(objs), 'files compiled')
    listing = OUT / 'objects.txt'
    listing.write_text(' '.join(o.as_posix() for o in objs))
    elf = OUT / 'sdk.elf'
    lflags = [w for w in v['LFLAGS'] if not w.startswith('-M=')] + [f"-M={(OUT / 'sdk.map').as_posix()}"]
    lib = PI32 / 'q32s-lib'
    print(run('q32s-lto-wrapper.exe', '-o', elf, f'@{listing.as_posix()}', *lflags, f'-L{lib}',
              *[lib / n for n in ('libm.a', 'libc.a', 'libm.a', 'libcompiler-rt.a')])[-1500:])

    def section(name):
        f = OUT / 'section.bin'
        f.unlink(missing_ok=True)
        run('llvm-objcopy.exe', '-O', 'binary', '-j', name, elf, f)
        data = f.read_bytes() if f.exists() else b''
        f.unlink(missing_ok=True)
        return data
    # The SDK's lz4_packet.exe is only needed for overlay banks. Refuse to go on if there are any.
    for name in ['.common', *[f'.overlay_bank{i}' for i in range(21)]]:
        if section(name):
            raise SystemExit(f'{name} is not empty, so the SDK packing step would be needed')
    parts = {n: section(n) for n in ('.text', '.data', '.data_code', '.overlay_aec', '.overlay_aac', '.overlay_aptx')}
    app = b''.join(parts.values())
    (OUT / 'app.bin').write_bytes(app)
    print({k: len(b) for k, b in parts.items()})
    print('app.bin', len(app), 'bytes, SHA-256', hashlib.sha256(app).hexdigest())


if __name__ == '__main__':
    main()
