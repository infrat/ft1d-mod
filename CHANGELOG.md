# Changelog

The numbers are versions of this firmware. All of them are based on the Yaesu main firmware 3.01, up to 1.0.1 only EXP, since 1.1.0 EXP and USA.

## 1.1.0 (unreleased)

- A version for the **USA** FT1DR, with the same functions as for EXP. It has passed the tests in an emulator, but **nobody has tried it on a radio yet**.
- The web flasher asks whether the radio is EXP or USA and takes the right firmware out of the Yaesu package.
- The advice how to tell the two versions apart is corrected: type `78500`, not `785000`.
- Nothing changes for EXP except the number of the version, so there is no need to update from 1.0.1.

## 1.0.1 (2026-12-29)

- The switches NEW TEXT INPUT and NEW MENUS are gone from SET → DISPLAY: the new typing and menus are always on, also when they were switched off in 1.0.0. DUAL DISPLAY stays.

## 1.0.0 (2026-12-29)

- Channel names on the dual band screen, four modes.
- Text input, APRS menus and SET menus as on the Nokia 3310.
- APRS menu → Services: SOTA and POTA self-spots, e-mail and WhatsApp.
- APRS messages and stations in the order of receiving; repeating a message keeps its time.
- Version and build number on the version screen.
