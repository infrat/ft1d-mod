# Overtone Firmware

Modified main firmware for the **Yaesu FT1DR / FT1DE** handheld radio, based on Yaesu firmware 3.01 (EXP and USA). It adds channel names on the dual band screen, phone-style text input, redesigned APRS and SET menus, and SOTA, POTA, e-mail and WhatsApp messages over APRS.

> **Status: 1.1.0. Experimental.** It has been tested in an emulator; this exact version has not been written to a radio yet. Some of its features were used on a real EXP radio in earlier builds. **Nobody has tried the USA version on a radio yet.** Details: [What has been tested](docs/firmware.md#what-has-been-tested).

## What it changes

- **Channel names on the dual band screen**, in four layouts.
- **Text input as on the Nokia 3310**: several letters per key, symbols, upper and lower case.
- **New APRS and SET menus**: larger rows, a scroll bar and key hints.
- **Services over APRS**: SOTA and POTA self-spots, e-mail, WhatsApp.
- **APRS list fixes**: messages and stations stay in the order of receiving, even when the clock is wrong.

The layout of the dual band screen is chosen in SET → DISPLAY, also the original one. Everything else is always on. Full description: [docs/firmware.md](docs/firmware.md).

## Supported radios

| Radio | Supported |
|---|---|
| FT1DR / FT1DE, EXP version, main firmware 3.01 | yes |
| FT1DR, USA version, main firmware 3.01 | experimental: tested only in an emulator, nobody has tried it on a radio yet |
| FT1XDR / FT1XDE | in progress, do not flash yet: its firmware is not compatible |

## Downloads

The [releases](https://github.com/infrat/overtone/releases) contain a **patch file with our changes only**. What is new: [changelog](CHANGELOG.md). This repository does not host any Yaesu firmware, original or modified.

You download the original update package from [yaesu.com](https://yaesu.com/product-detail.aspx?Model=FT1DR/XDR&CatName=Legacy) yourself, and the flasher applies the patch to it in your browser.

## Flashing

**[infrat.github.io/overtone](https://infrat.github.io/overtone/)** is the page of the project, with a demo of the firmware. It also builds the modified firmware from the Yaesu package and writes it to the radio from Chrome or Edge on a computer, over an SCU-18 or SCU-19 cable. It can also write the original back. EXP and USA radios have different firmware, so the page asks which one you have; with the wrong one the radio may show only `FIRM ERROR`. Writing has been tested only on a simulated radio so far. How it works: [flasher/README.md](flasher/README.md).

**Flashing erases the channels and settings.** Back up the memory to a microSD card first.

## Disclaimer

This is an unofficial project, not affiliated with or endorsed by Yaesu. You use it at your own risk: an interrupted flash leaves the radio unable to start until a flash succeeds. Yaesu and other names are trademarks of their owners.
