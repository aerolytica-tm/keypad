# Starting the keypad's update mode from a Raspberry Pi

A draft. The signal code passes its tests against a simulated chip, but it has never run on a real Pi or been tried on the keypad.
It writes nothing to the keypad, but wiring it wrongly could damage the keypad, the Pi or the PC. Use it at your own risk.

Works with any Raspberry Pi before the Pi 5, including the original Model B. Both header pins used are in the same place on all of them.

## Wiring

The keypad's cable stays connected to the PC through a USB-A socket and plug with screw terminals:

    PC rear USB port -- USB-A plug adapter ==(4 short wires)== USB-A socket adapter -- keypad's own cable

Join 5V, D-, D+ and GND straight through between the adapters. Then add three wires to the Pi:

| Adapter terminal | Through | Raspberry Pi header |
| --- | --- | --- |
| D+ | a 220 ohm resistor | pin 11 (GPIO17) |
| D- | a 220 ohm resistor | pin 15 (GPIO22) |
| GND | nothing | pin 6 (GND) |
| 5V | **never connect to the Pi** | |

Pin 1 is at the end of the header nearest the SD card. Odd numbers run along the inner row, even numbers along the board's edge.

**Pins 2 and 4 are 5 V, and pin 4 is right next to pin 6.** Count twice. Pin 6 is used for GND because early Pi guides mark pin 9 "do not connect".

A first-generation Pi (marked "Raspberry Pi (c) 2011.12") has a 26-pin header. It needs a full-size SD card (or a microSD in
an adapter) with Raspberry Pi OS Lite (32-bit), and a micro-USB power supply. It has no Wi-Fi. Pins 6, 11 and 15 are the same on its revision 1 and 2.

220 ohms rather than the 100 in the ESP32 instructions, to keep the current within the Pi's 16 mA pin limit. The project says 47 to 220 works.

With nothing plugged in, use a multimeter to check that each terminal goes straight through, that no two of the four beep together,
and that 5V reaches no Pi pin.

## Running it

1. On the Pi, with Raspberry Pi OS: `gcc -O2 -Wall -o usbkey usbkey.c`
2. Plug the adapter into a rear USB port on the PC. With the keypad unplugged, run `./usbkey check`. Both wires should be quiet.
3. Plug the keypad in as normal and run `./usbkey check` again. It says whether D+ and D- are the right way round. It only listens.
4. Unplug the USB-C end from the keypad and set the keypad's switch to OFF, so the battery isn't powering the chip.
5. Run `sudo ./usbkey send`, and plug the USB-C end in when it says NOW.
6. Success is a new drive on the PC called `BD19 UBOOT1.00`. **Don't open or format it.** If the normal keypad appears instead, unplug and try again.

Unplugging the keypad, with its switch OFF, should return it to normal.

Tests: `sh firmware/pi/build-test.sh`, then `node --test`.
