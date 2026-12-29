# The modified firmware

The base is the Yaesu main firmware 3.01 for the FT1DR/DE, in the EXP or USA version. The changes are the same in both. The changes are added to it; the DSP firmware is not touched.

## Switches

**SET → DISPLAY → 12 DUAL DISPLAY** chooses the layout of the dual band screen; `FREQ` is the original one. Everything else is always on.

Version 1.0.0 also had 13 NEW TEXT INPUT and 14 NEW MENUS, which brought the original typing and menus back. Since 1.0.1 they are gone, and a saved OFF is ignored.

## Channel names on the dual band screen

| Mode | Shows |
|---|---|
| `FREQ` | the original layout |
| `FREQ+NAME` | frequency and channel name (default) |
| `NAME+FREQ` | large name, small frequency |
| `NAME` | name only |

The original layout stays in VFO mode, for channels without a name and for names with Japanese characters.

## Text input

Letters are typed as on the Nokia 3310. It works in the APRS message editor, channel and bank names, callsigns, beacon status texts, and GM and WIRES-X messages.

- `V/M` opens the symbols.
- `F` deletes a character, held it deletes the whole text.
- `ENT` saves and leaves a name field. In longer messages it opens a menu.

Names with Japanese characters are typed as before.

## APRS menu

`F`, then `0` opens one menu for messages, stations, the beacon, Services and settings. The lists have a scroll bar, and the footer shows what the keys do.

## Services

`F`, `0` → **6 Services**. Everything is sent as ordinary APRS messages, so the APRS modem has to be on, your APRS callsign set and band B on the APRS frequency.

| Service | What it does | Gateway | Before the first use |
|---|---|---|---|
| SOTA SPOT | self-spot from a summit | [APRS2SOTA](https://www.sotaspots.co.uk/Aprs2Sota_Info.php) | register with the gateway |
| POTA SPOT | self-spot from a park | [APSPOT](https://apspot.radio/?page_id=7) | an account at pota.app |
| EMAIL | sends a short e-mail | `EMAIL-2` | nothing that we know of |
| WHATSAPP | two-way messages | `WTSAPP` | add a contact in the radio |

**APRS is public.** Addresses, phone numbers and texts go on the air unencrypted, and anyone can read them. The gateways are run by third parties.

## APRS list fixes

- Messages and stations are listed in the order of receiving. The original sorts them by date, so with a wrong clock new messages landed below old ones and, with the memory full, overwrote one another.
- Repeating a sent message no longer changes its time.

## Which version is in the radio

Switch the radio on with `BAND` held, then press `BAND` again. The screen shows the Yaesu version, the version of this firmware and a build number.

## What has been tested

The emulator used for the tests has no DSP, RF path, GPS or SD card, so it cannot replace a test on the radio.

| Feature | On a real radio | In the emulator |
|---|---|---|
| Writing the firmware with the command line tool | yes, several times, checksum matched | |
| SOTA SPOT | yes, a spot appeared on SOTAwatch; the later fix of the reply screen not yet | yes |
| WHATSAPP | yes, a message reached the gateway and its status came back; later changes not yet | yes |
| Outbox with real messages | yes | yes |
| Channel names, text input, other menu screens | written to the radio, not checked systematically | yes |
| POTA SPOT, EMAIL | not yet | yes, nothing sent through the real gateways |
| APRS list fixes, version screen | not yet | yes |
| 1.0.1: typing and menus without switches | not yet | yes |
| USA version | **not yet, nothing of it** | yes: the same tests as for EXP, except the making of a release |
| 1.1.0 for EXP: the same as 1.0.1 except the number | not yet | yes |
| Web flasher | not yet | simulated radio only |
