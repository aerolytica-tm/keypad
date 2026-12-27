# Credits and other people's licences

KeyPad builds on work by these projects. All three are under the MIT licence, whose text follows.

- [deck-macropad](https://github.com/vv7r/deck-macropad), Copyright (c) 2026 Deck Contributors. The firmware's structure, the pin
  layout approach, the copy and install steps, and the update-mode signal follow it.
- [jl-uboot-tool](https://github.com/kagaimiq/jl-uboot-tool), Copyright (c) 2023 Andrey Grigoryev (kagaimiq). The update-mode commands
  and how JieLi chips scramble their flash.
- [ch57x-keyboard-tool](https://github.com/kriomant/ch57x-keyboard-tool), Copyright 2023 Mikhail Trishchenkov. The keypad's settings
  messages.

Building the firmware also needs [JieLi's SDK](https://github.com/Jieli-Tech/fw-AC63_BT_SDK) (Apache 2.0) and JieLi's compiler. Neither is
included here, and nor is any built firmware. The `03 EF EF` update command was first described by
[NickMarcha/MacroPad](https://github.com/NickMarcha/MacroPad) and [Birdack/minikeyboard-linux](https://github.com/Birdack/minikeyboard-linux);
no code from either is used.

## MIT licence

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
