"""Writes a whole-flash image to the keypad while it is in USB update mode. Used to install new firmware and to put the original back.

  python write-firmware.py --check F: bd19loader.bin image.bin original-copy.bin     compares only, writes nothing
  python write-firmware.py --write F: bd19loader.bin image.bin original-copy.bin     (as administrator)

Before writing, the image must match its recorded hash, have the same bootloader as the original copy, and belong to this exact chip.
Whatever is on the keypad is copied to backups/firmware first. Only blocks that differ are written, and each is read back.
The first block is erased first and written last: if it is interrupted, the chip has no program to start, so it should come back
in update mode, where this can be run again. Whole-chip erase, 64 KB erase and key commands are never sent.
"""
import hashlib, importlib.util, re, sys, time
from pathlib import Path

_s = importlib.util.spec_from_file_location('backup', Path(__file__).with_name('backup-firmware.py'))
b = importlib.util.module_from_spec(_s)
_s.loader.exec_module(b)
BLOCK, SIZE, BOOT = 0x1000, 0x80000, 0x1400
ERASE, WRITE = 0xFB01, 0xFB04


class Writer(b.Chip):
    unlocked = False

    def run(self, cdb, out=None, want=0):
        op, at = int.from_bytes(cdb[:2], 'big'), int.from_bytes(cdb[2:6], 'big')
        if self.stage != 'helper' or op not in (ERASE, WRITE):
            return super().run(cdb, out, want)
        if not self.unlocked or at >= SIZE or (op == ERASE and at % BLOCK) or (op == WRITE and at + len(out) > SIZE):
            raise RuntimeError('Refused: ' + cdb.hex())
        return self.drive.execute(cdb.ljust(16, b'\xff'), out, want)

    def read_at(self, at, n, step):
        got = b''
        while len(got) < n:
            m = min(step, n - len(got))
            part = self.run(b'\xfd\x05' + (at + len(got)).to_bytes(4, 'big') + m.to_bytes(2, 'big'), want=m)
            if len(part) != m:
                raise RuntimeError('Short read')
            got += part
        return got

    def erase(self, at):
        self.ask(ERASE, at.to_bytes(4, 'big'))

    def write(self, at, data, step):
        for i in range(0, len(data), step):
            part = data[i:i + step]
            if part != b'\xff' * len(part):
                self.run(WRITE.to_bytes(2, 'big') + (at + i).to_bytes(4, 'big') + len(part).to_bytes(2, 'big') + b'\0'
                         + b.crc16(part).to_bytes(2, 'little'), out=part)

    def replace(self, at, data, step):
        for attempt in range(3):
            try:
                self.erase(at)
                self.write(at, data, step)
                if self.read_at(at, BLOCK, step) == data:
                    return
            except (RuntimeError, OSError) as e:
                if attempt == 2:
                    raise RuntimeError(f'Block {at:#x} could not be written: {e}')
            time.sleep(0.2)
        raise RuntimeError(f'Block {at:#x} did not read back correctly')


def load(path):
    path = Path(path)
    data, note = path.read_bytes(), path.with_suffix('.txt').read_text(encoding='utf-8')
    find = lambda p: re.search(p, note)[1]
    if len(data) != SIZE or hashlib.sha256(data).hexdigest() != find(r'SHA-256 (\w{64})'):
        raise RuntimeError(f'{path.name} does not match its recorded hash')
    return data, find(r'chip key (\w+)'), find(r'id bytes (\w+)')


def install(chip, image_path, original_path, folder, write):
    (image, *identity), (original, *original_identity) = load(image_path), load(original_path)
    if identity != original_identity or image[:0x13ff] != original[:0x13ff]:
        raise RuntimeError('The image was not made from this keypad\'s original copy')
    if chip.name() != ('BD19', 'UBOOT1.00'):
        raise RuntimeError('This is not the expected chip in update mode. Nothing was sent to it.')
    chip.start_helper()
    step = int.from_bytes(chip.ask(0xFC14)[:4], 'big')
    step = min(step, BLOCK) if step >= 256 else 512
    if [chip.ask(0xFC09, (0xAC6900).to_bytes(4, 'big'))[4:6].hex(), chip.ask(0xFC0A)[2:6].hex()] != identity:
        raise RuntimeError('This is a different chip from the one that was copied. Nothing was written.')
    now = chip.read(SIZE, step)
    if chip.read(SIZE, step) != now:
        raise RuntimeError('Two reads differ, so the connection is not reliable. Nothing was written.')
    blocks = [i for i in range(0, SIZE, BLOCK) if now[i:i + BLOCK] != image[i:i + BLOCK]]
    print(f'{len(blocks)} of {SIZE // BLOCK} blocks differ')
    if not write or not blocks:
        print('Nothing was written.')
        return blocks
    if now != original:
        folder.mkdir(parents=True, exist_ok=True)
        saved = folder / (time.strftime('%Y-%m-%d-%H%M%S') + '-before-writing.bin')
        saved.write_bytes(now)
        print('What was on the keypad is saved as', saved)
    chip.unlocked = True
    chip.erase(0)
    for n, i in enumerate([i for i in blocks if i] + [0]):
        chip.replace(i, image[i:i + BLOCK], step)
        print(f'\r  written {n + 1}', end='', flush=True)
    chip.unlocked = False
    print()
    if chip.read(SIZE, step) != image:
        raise RuntimeError('The final check FAILED. Leave it plugged in and run this again.')
    print('WRITTEN AND CHECKED: the keypad now holds exactly', Path(image_path).name)
    return blocks


def main():
    a = sys.argv[1:]
    if len(a) != 5 or a[0] not in ('--check', '--write') or len(a[1].rstrip(':')) != 1 or a[1][0].upper() == 'C':
        sys.exit(__doc__)
    loader = Path(a[2]).read_bytes()
    if hashlib.sha256(loader).hexdigest() != b.LOADER_SHA256:
        sys.exit('bd19loader.bin is not the expected file. Nothing was done.')
    drive = b.Drive(a[1][0].upper())
    try:
        install(Writer(drive, loader), a[3], a[4], Path(__file__).parent.parent / 'backups/firmware', a[0] == '--write')
    except (RuntimeError, OSError) as e:
        sys.exit(f'STOPPED: {e}')
    finally:
        drive.close()


if __name__ == '__main__':
    main()
