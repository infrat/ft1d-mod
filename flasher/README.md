# FT1D Flasher

A web page that writes the main firmware to a Yaesu FT1DR/DE (EXP version) over Web Serial. In Polish and English, no dependencies, no build step.

**Status: tested only on a simulated radio.** The bytes it sends are the same as from `ft1d_flash.py`, which has been used on a real radio, plus one read-only query (`25`, the memory range). Not yet checked with a real radio and cable: Web Serial itself, above all closing and reopening the port when the speed changes to 38400 bit/s. If that fails, "Stay at 19,200 bit/s" avoids it.

## Running
Chrome or Edge on a computer. Web Serial needs HTTPS or localhost:

    python3 -m http.server 8765 --bind 127.0.0.1

Then open http://localhost:8765. To publish, copy the files to any static HTTPS host. The page makes no network requests, and its Content-Security-Policy forbids them.

## What is checked
| What | How |
|---|---|
| processor, memory range, block size | read from the radio, compared with `EXPECTED` in `protocol.js`; anything else blocks flashing |
| model, region, version | the user confirms them, because the boot program does not report them and the old firmware cannot be read. The Yaesu program does not check them either |
| firmware file | size, vector table and hashes of 4 KB blocks against the original 3.01 (EXP). USA images and foreign files are refused. At most 40 changed blocks |
| result | the sum of the memory reported by the radio against the file |

`EXPECTED` comes from a single radio. If another genuine FT1D reports something else, extend it.

## Files
`protocol.js` boot mode protocol · `firmware.js` image check · `fingerprints.js` hashes of the originals, made by `make-fingerprints.mjs` · `i18n.js` all texts · `app.js` page logic · `test/radio.js` simulated radio

**No Yaesu firmware belongs here**, only its hashes.

## Tests
    node test/test.mjs [EXP.bin [USA.bin [PATCHED.bin ...]]]

Without the files, the checks that need Yaesu images are skipped.
