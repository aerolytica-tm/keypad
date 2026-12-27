#!/bin/sh
# Compiles the signal code to WebAssembly for test/usbkey.test.js, and checks that the whole program compiles for ARM.
cd "$(dirname "$0")" || exit 1
CLANG=${CLANG:-$(ls -d "$LOCALAPPDATA"/Android/Sdk/ndk/*/toolchains/llvm/prebuilt/windows-x86_64/bin/clang.exe | tail -1)}
"$CLANG" --target=wasm32 -std=c99 -DKEY_TEST -Wall -Wextra -Werror -O1 -ffreestanding -nostdlib \
  -Wl,--no-entry -Wl,--allow-undefined -Wl,--export-memory -Wl,--export=send_key -Wl,--export=__heap_base \
  -o usbkey.test.wasm usbkey.c &&
"$CLANG" --target=armv7a-linux-androideabi24 -std=gnu99 -Wall -Wextra -Werror -O2 -c -o /dev/null usbkey.c && echo "Both compile."
