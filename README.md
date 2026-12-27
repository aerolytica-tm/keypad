# KeyPad

A Windows program for setting up a 12-key, 3-dial macro keypad with USB ID `1189:8840`, sold under many names, usually with
software called "MINI KeyBoard". There is also optional replacement firmware that lets a key type up to 120 characters instead of 18.

This is a hobby project, tested on **one** keypad: board `AX-@12key_VT3_V20` with a JieLi AC632N-family chip. Keypads that look the
same can have a different chip inside. It isn't connected with the keypad's maker.

> **The firmware is a separate, risky step. Installing it can leave a keypad unusable, with no way back.** The program works
> without it. Read [firmware/README.md](firmware/README.md) before going near it.

## The Windows program

You need Windows, Microsoft Edge (it draws the window) and the [.NET 10 SDK](https://dotnet.microsoft.com/download).
There is no ready-made download yet, so build it:

```powershell
powershell -ExecutionPolicy Bypass -File program\install.ps1
```

That builds the program into `app` and adds **KeyPad** to the Start menu.

- Click a key or dial on the 3D keypad and choose what it does: type text, press keys, media, mouse, open something, or nothing.
- "Save to keypad" lists the changes first, sends only those, then reads the keypad back to check.
- There are three layers, and you can keep any number of setups.
- "Open something" starts an app, file or web page. It gives the control its own key press (F13 to F24 with Ctrl, Shift or Alt),
  which the program listens for, so it only works while KeyPad is running. Closing the window leaves it running by the clock.
- A copy of the keypad's settings is kept before every save, in `%LOCALAPPDATA%\KeyPad\keypad copies`.

Text on a key is not protected. Anyone with the keypad can read it, so don't store passwords.

To try it without a keypad:

```powershell
app\KeyPad.exe --practice . --data C:\Temp\keypad-test
```

What has been checked: every kind of setting against a pretend keypad running the real firmware code, and reading a real keypad.
Saving from this program to a real keypad is only just starting to be used.

### How it's put together

The window is an HTML page shown by Edge, talking to a small C# program that only accepts connections from the same PC, with a new
secret each time it starts. The program refuses to send the keypad's firmware-update command.

| Folder | What's in it |
| --- | --- |
| `program/` | The Windows program. `ui/` is the window, `practice/` the pretend keypad |
| `protocol.js`, `device.js` | The keypad's messages, shared by the program and the older page |
| `firmware/` | The replacement firmware, and how to build and install it |
| `tools/` | Scripts for reading the keypad and for the firmware |
| `test/`, `program/test/` | Tests |

## The older browser page

`Start KeyPad.cmd` opens a simpler version at http://localhost:8840. It needs [Node.js](https://nodejs.org), and Chrome or Edge.

## Tests

```
node --test
python test/test_backup_firmware.py
```

Two tests need a saved copy of a real keypad's settings and are skipped without one. `test/test_write_firmware.py` needs your own copy
of the original firmware.

## Licence

[MIT](LICENSE). It builds on other people's work, listed in [CREDITS.md](CREDITS.md).
