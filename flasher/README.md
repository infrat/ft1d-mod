# The website: Overtone Firmware and its flasher

The page of the project: what the firmware changes, a demo to click through, supported radios, and the flasher. The flasher takes the original firmware out of the Yaesu update package, applies the chosen version of our changes and writes the result to a Yaesu FT1DR/DE (EXP version) over Web Serial. In Polish and English, no dependencies. `index.html` works as it is; the published pages are made from it by `make-site.mjs`.

**Status: tested only on a simulated radio.** The bytes it sends are the same as from `ft1d_flash.py`, which has been used on a real radio. Not yet checked with a real radio and cable: Web Serial itself, above all closing and reopening the port when the speed changes to 38400 bit/s. If that fails, "Stay at 19,200 bit/s" avoids it.

## Running
Chrome or Edge on a computer. Web Serial needs HTTPS or localhost:

    python3 -m http.server 8765 --bind 127.0.0.1

Then open http://localhost:8765. To publish, make the site and copy it to any static HTTPS host (next section). The page makes no network requests, and its Content-Security-Policy forbids them. The only exception is the counter on the published pages (below).

## The published pages
    node make-site.mjs ../site

makes `/` in English and `/pl/` in Polish with the texts from `i18n.js` already in the HTML, so that search engines and link previews see them without running the scripts, and `sitemap.xml`. The workflow does the same after a push to `main`. The address of the site is `SITE` in `make-site.mjs`.

`/pl/` is always in Polish. `/` changes to the language chosen earlier or, without one, to that of the browser. The language links change the texts and the address without loading the page again, so the chosen file and the connection with the radio stay.

## The counter
When `COUNTER` in `make-site.mjs` holds the address of the [counter](../counter/README.md), the published pages send one message after a successful flash and one after saving a `.bin` file: `flash` or `save` and the version (`1.0.1`, `original`, or `other` for a ready `.bin` chosen by the user). The Content-Security-Policy then allows this one address, and step 2 tells the user about it. When the message cannot be sent, nothing happens. With an empty `COUNTER` and in a local copy nothing is sent.

## From the Yaesu package to the image
1. The user chooses `FT1D_Firmware_Update_0908.zip` from [yaesu.com](https://yaesu.com/product-detail.aspx?Model=FT1DR/XDR&CatName=Legacy), as downloaded. The updater `.exe` or the unpacked original `.bin` works too.
2. `yaesu.js` finds the updater in it, decrypts the firmware and accepts only the original 3.01 for the chosen version of the radio, EXP or USA.
3. `patch.js` applies the chosen version. The result is used only when its SHA-256 is the one in the patch file.
4. The image is written to the radio or saved as a `.bin` file. The original can be chosen too, to go back to it.

The versions come from the [releases](https://github.com/infrat/overtone/releases) of this repository. When the site is published, `.github/workflows/site.yml` makes `patches.js` from their patch files. The page offers only the newest version and the original; the older ones stay in the releases. A release can have one patch file for EXP and one for USA. In the repository `patches.js` is empty, so a local copy offers only the original. To fill it:

    node make-patches.mjs FILE.json ... > patches.js

## EXP and USA
The two versions of the radio have different firmware, and with the wrong one the radio may show only `FIRM ERROR` (seen in an emulator). USA is offered only when `patches.js` has a patch file for it (`offersUsa` in `firmware.js`). Then step 2 first asks for the version of the radio, without a default, changing it clears the confirmation in step 3, and texts with a key `*.both` replace the ordinary ones. Without such a file the page works for EXP alone and asks nothing.

**Nobody has tried the USA firmware on a radio yet.** The page says so in the table of radios, at the choice and in the confirmation; change these texts (`st.usa.state.both`, `st.tested.1.both`, `s2.region.usa`, `m.region.usa`) when somebody has.

## What is checked
| What | How |
|---|---|
| processor | read from the radio and shown, any is accepted. The Yaesu program does not check it either |
| block size | read from the radio and used for writing; only 64, 128, 256, 512 or 1024 bytes |
| model, region, version | the user confirms them, because the boot program does not report them and the old firmware cannot be read. The Yaesu program does not check them either |
| patch file | made for this original, addresses in range and in order, SHA-256 of the result |
| firmware file | size, vector table and hashes of 4 KB blocks against the original 3.01 for the chosen version of the radio. Images for the other version and foreign files are refused. At most 40 changed blocks |
| result | the sum of the memory reported by the radio against the file |

## The demo
`screens.js` holds screens of a released version and the keys that lead from one to another. They were recorded in the emulator, so the page has pictures only and no firmware. `demo.js` shows them. The chosen layout of the dual band screen is remembered by `demo.js`, other changed settings are not.

After a release that changes a screen, record it again in the firmware repository (about a minute) and check what the page says about testing (`st.tested.1` in `i18n.js`):

    python3 tools/record_demo.py ../local/releases/IMAGE.bin

## Files
`protocol.js` boot mode protocol · `firmware.js` image check · `fingerprints.js` hashes of the originals, made by `make-fingerprints.mjs` · `yaesu.js` ZIP, updater and its cipher · `patch.js` patch files · `patches.js` the newest released version, made by `make-patches.mjs` · `i18n.js` all texts · `make-site.mjs` makes the published pages · `app.js` logic of the flasher · `demo.js` the demo · `screens.js` its screens, made by `tools/record_demo.py` of the firmware repository · `test/radio.js` simulated radio · `test/package.js` made-up Yaesu package

**No Yaesu firmware belongs here**, only its hashes and the patch files with our changes.

## Tests
    node test/test.mjs [EXP.bin [USA.bin [PATCHED.bin ...]]] [PACKAGE.zip [PATCH.json ...]]

Without the files, the checks that need Yaesu images are skipped.
