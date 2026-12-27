# Replacement firmware: longer text

Lets a key type up to 120 key presses (up to 16 such texts). The original firmware stops at 18.

> **Warning: this can leave your keypad unusable, permanently.**
>
> - It has been installed on one keypad. Putting the original back has only been tested on a simulated chip.
> - It is only for board `AX-@12key_VT3_V20` with a JieLi AC632N-family (BD19) chip. The USB ID `1189:8840` is not enough: other
>   keypads share it and have different chips.
> - **You lose Bluetooth and battery charging.** It is USB only. Keep the battery switch OFF.
> - Saved settings are wiped. Note them down first.
> - Without a checked copy of your own keypad's original firmware there is nothing to go back to.
>
> You do this at your own risk. There is no warranty.

No built firmware is offered here. It would contain JieLi's libraries, and an image has to be made from a copy of your own keypad's
flash anyway, because it keeps that chip's own settings.

| File | What it is |
| --- | --- |
| `keypad.c`, `longtext.c` | Keys, dials, layers, lights, settings messages and long texts. No chip-specific code |
| `keypad_main.c` | Pins, lights, saving and USB for this board. Replaces the SDK's `app_idle.c` |
| `*.test.wasm` | The chip-independent code compiled for the tests, by `build-test.sh` |
| `../tools/build-firmware.py` | Builds `build/app.bin` using only the compiler, never the SDK's own programs |
| `../tools/backup-firmware.py` | Copies the original flash twice and compares. Refuses to erase or write |
| `../tools/make-image.py` | Puts `app.bin` into a copy of the original flash |
| `../tools/write-firmware.py` | Installs an image, or puts the original back. `--check` only compares |

## What you need

None of this is included. Put it where shown.

| What | Where from | Goes in |
| --- | --- | --- |
| JieLi SDK, commit `fdc018d` | [Jieli-Tech/fw-AC63_BT_SDK](https://github.com/Jieli-Tech/fw-AC63_BT_SDK) | `vendor/fw-AC63_BT_SDK` |
| `hardware/firmware/sdk_changes.patch`, commit `05d793e` | [vv7r/deck-macropad](https://github.com/vv7r/deck-macropad) | applied to the SDK with `git apply` |
| JieLi's Windows compiler, installer 2.5.3 | JieLi, see the SDK's own README | `vendor/jl-compiler/unpacked` |
| `bd19loader.bin`, commit `adb3f18` | [kagaimiq/jl-uboot-tool](https://github.com/kagaimiq/jl-uboot-tool) | `firmware/loader` |
| Python 3 | [python.org](https://www.python.org) | |

- The SDK comes with ready-made Windows programs. Windows Defender flagged two copies of one, `wtgv2_decode.exe`, as a trojan. It may be a
  false alarm, but the build doesn't need it: delete it, and don't run the others.
- The compiler's installer suggests turning antivirus off. Don't. `tools/unpack-compiler.py` takes the files out without running it:
  `python tools/unpack-compiler.py 2.5.3.exe extract vendor/jl-compiler/unpacked C:\JL\pi32\`

## Steps

1. Set the battery switch to OFF. `powershell -File tools/enter-update-mode.ps1` checks that the keypad answers. Adding `-Send` sends
   the hidden command `03 EF EF`, which restarts it as a drive called `BD19 UBOOT1.00`. **Never open or format that drive.**
   If any other name appears, stop: it is a different chip.
2. As administrator, with the right drive letter:
   `python tools/backup-firmware.py F: firmware/loader/bd19loader.bin backups/firmware`. Keep that copy safe, in more than one place.
3. Unplug and replug. The keypad should work as before, because nothing has been written.
4. Build:
   ```
   python tools/build-firmware.py firmware/keypad_main.c firmware/keypad.c firmware/longtext.c
   python tools/make-image.py backups/firmware/YOUR-COPY.bin build/app.bin vendor/fw-AC63_BT_SDK/cpu/bd19/tools/p11_code.bin build/keypad-firmware.bin
   python test/test_write_firmware.py
   ```
5. Enter update mode again. Run `write-firmware.py --check`, then `--write`, as described at the top of that file.

`write-firmware.py` refuses an image made from a different chip. It erases the first block first and writes it last, so if it is
interrupted the chip should come back in update mode. That last part is an expectation, not something tried.

## Getting back to update mode, and to the original

None of these has been tried on a real keypad running this firmware.

1. `tools/enter-update-mode.ps1 -Send`, as before.
2. Hold the Layer button while plugging in, with the battery switch OFF. This is checked before anything else starts.
3. A signal on the USB wires as the chip powers up. See [pi](pi/README.md) for a Raspberry Pi, or deck-macropad for an ESP32.

Then use `write-firmware.py --write` with your original copy as the image.

## Notes on the board

- Keys: columns PA2 (keys 1-4), PA1 (5-8), PA0 (9-12), PB2 (dial presses), pulled low in turn. Rows PB8, PB9, PA3, PA4 with pull-ups.
- Dials, first pin falls first when turned left: PA7/PB1, USB1 DM/DP, PB3/PB0. Layer button PB4, high when pressed.
- Lights: PA5 has 15 WS2812-type lights (light n is key n), PA9 the 3 layer lights, PA8 the power light (left off). Colour order G, R, B.
- PA6 is an input whose purpose wasn't found.

## Notes on the flash

- File headers are scrambled with `enc()`. From 0x1400 everything is scrambled in 32-byte blocks with the chip's key XOR address/4
  (`tools/unscramble-firmware.py`).
- 0x1400 holds `app_area_head`, `app.bin` and `cfg_tool.bin`, then `p11_code.bin` for the chip's power management. The image takes
  `p11_code.bin` from the SDK, to match its libraries.
- 0x2a900 to 0x3ef00 is the saved settings, blanked in the image. 0x3ef00 (`BTIF`) is kept.
- 0x2a8e0 has a 32-byte record that wasn't decoded. It is kept as it was.

## Messages this firmware adds

`03 FB FB FB` answers `FB 0C 03 'K' 'P' version 120 16 layer`. Long text: `03 FA 30` parts, `03 FA 31` save, `03 FA 34` read back
(`longtext.h`). In a layer read, kind 6 is a long text (length, checksum), and a `K` after bytes 5 and 6 marks them as a delay.
