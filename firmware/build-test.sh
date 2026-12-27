#!/bin/sh
# Compiles the chip-independent firmware to WebAssembly so the tests can run the real code. Needs clang with wasm-ld.
cd "$(dirname "$0")" || exit 1
CLANG=${CLANG:-$(ls -d "$LOCALAPPDATA"/Android/Sdk/ndk/*/toolchains/llvm/prebuilt/windows-x86_64/bin/clang.exe | tail -1)}
build() {
  out=$1; shift
  "$CLANG" --target=wasm32 -std=c99 -Wall -Wextra -Werror -O1 -ffreestanding -fno-builtin -nostdlib -mbulk-memory \
    -Wl,--no-entry -Wl,--allow-undefined -Wl,--export-memory -o "$out" "$@"
}
build longtext.test.wasm longtext.c longtext_test.c && build keypad.test.wasm keypad.c longtext.c keypad_test.c
