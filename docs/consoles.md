# Consoles

**Goal:** know, for each console, which folder to use, which game formats it accepts, and which
files it needs before it can start.

Each console has an **ID**. It is the name of its folders in your library: games go in
`roms/<ID>/`, BIOS and firmware in `bios/<ID>/`, the emulator in `cores/<ID>/`. See
[Organize your library](library.md) for the layout.

In every table, the BIOS and firmware files go in `bios/<ID>/`, **with exactly the names shown**.

## Retro consoles

Retro consoles run on libretro cores, which GameFlex downloads for you from the
[libretro buildbot](https://buildbot.libretro.com/), in **Advanced settings › Consoles**. Every console
below also accepts a `.zip` archive that contains one game. For the Neo Geo, CPS-1 and CPS-2, the `.zip` is the
game itself: see [Arcade games](#arcade-games).

You can find the BIOS files below on [RetroBIOS](https://abdess.github.io/retrobios/). Rename them if needed: GameFlex
looks for the exact names in this table.

| Console | ID | Game formats | BIOS |
|---|---|---|---|
| Nintendo Entertainment System (NES) | `nes` | `.nes` `.fds` `.unf` `.unif` | none |
| Super Nintendo (SNES) | `snes` | `.smc` `.sfc` `.swc` `.fig` `.bs` | none |
| Game Boy / Game Boy Color | `gbc` | `.gb` `.gbc` `.sgb` | none |
| Game Boy Advance | `gba` | `.gba` `.agb` | none |
| Virtual Boy | `vb` | `.vb` `.vboy` | none |
| Nintendo 64 | `n64` | `.n64` `.z64` `.v64` `.u64` `.ndd` | none |
| Nintendo DS | `nds` | `.nds` `.dsi` | optional: `bios7.bin`, `bios9.bin`, `firmware.bin` |
| Nintendo GameCube | `gc` | `.iso` `.gcm` `.rvz` `.gcz` `.ciso` `.tgc` `.wia` `.dol` `.elf` | none (see below) |
| Nintendo Wii | `wii` | `.iso` `.rvz` `.wbfs` `.wad` `.gcz` `.ciso` `.wia` `.dol` `.elf` | none (see below) |
| Sega Master System / Game Gear | `sms` | `.sms` `.gg` `.sg` | none |
| Sega Mega Drive / Genesis / 32X | `megadrive` | `.md` `.gen` `.smd` `.bin` `.32x` | none |
| Sega Saturn | `saturn` | `.cue` `.chd` `.iso` `.ccd` `.mds` | one of `sega_101.bin` (Japan), `mpr-17933.bin` (America, Europe), `saturn_bios.bin` |
| Sega Dreamcast | `dreamcast` | `.cdi` `.gdi` `.chd` `.cue` | `dc_boot.bin`, `dc_flash.bin` |
| PlayStation | `ps1` | `.cue` `.bin` `.chd` `.pbp` `.img` `.ecm` `.m3u` `.iso` | optional: `scph5500.bin` (Japan), `scph5501.bin` (America), `scph5502.bin` (Europe), `scph1001.bin`, `scph7001.bin`, `psxonpsp660.bin` |
| PlayStation 2 | `ps2` | `.iso` `.chd` `.cso` `.bin` `.cue` | a PlayStation 2 BIOS file (any name) |
| PlayStation Portable (PSP) | `psp` | `.iso` `.cso` `.pbp` `.chd` | none (see below) |
| Atari 2600 | `atari2600` | `.a26` `.bin` | none |
| Atari 7800 | `atari7800` | `.a78` `.bin` | none |
| Atari Lynx | `lynx` | `.lnx` `.o` | none |
| Atari Jaguar | `jaguar` | `.j64` `.jag` `.rom` `.abs` `.cof` | none |
| PC Engine / TurboGrafx-16 | `pce` | `.pce` `.cue` `.chd` `.sgx` | none |
| PC-FX | `pcfx` | `.cue` `.chd` `.ccd` | `pcfx.rom` |
| Neo Geo | `neogeo` | `.zip` `.chd` | `neogeo.zip` |
| Neo Geo Pocket | `ngp` | `.ngp` `.ngc` | none |
| Capcom CPS-1 | `cps1` | `.zip` | none |
| Capcom CPS-2 | `cps2` | `.zip` | none |
| WonderSwan | `wswan` | `.ws` `.wsc` | none |
| ColecoVision | `coleco` | `.col` `.cv` `.rom` `.bin` | `colecovision.rom` |
| Vectrex | `vectrex` | `.vec` `.bin` | none |
| Commodore 64 | `c64` | `.d64` `.t64` `.prg` `.crt` `.tap` `.g64` | none |
| Amstrad CPC | `amstrad` | `.dsk` `.sna` `.cdt` `.kcr` | none |
| ZX Spectrum | `zxspectrum` | `.tzx` `.tap` `.z80` `.sna` `.szx` | none |
| Doom | `doom` | `.wad` `.iwad` `.pwad` | none |

**Choosing an emulator and a BIOS.** A console's line in **Advanced settings › Consoles** opens on its emulators and its BIOS
files; the one with a check mark is the default. On a retro console, the game's page lets you pick another emulator, or
another BIOS when the console has several, before you play; a recent console runs all its games with its default
emulator. *Default* lets the emulator choose among the files you have. If a game shows a black screen, pick the BIOS of
the game's region.

**Folders named after an emulator.** Two emulators keep files of their own in `bios/`, next to the BIOS files:
`bios/PPSSPP/` for the PSP, and `bios/dolphin-emu/` for the GameCube and the Wii. They come with the emulator when you install it:
there is nothing to copy. Without them, a Wii shows nothing, and the PSP's own windows (to save, to load) have no text. If GameFlex
0.24.2 or an earlier version installed your emulator, or if you copied it yourself, delete it and install it again to get them.

### Arcade games

For the Neo Geo, CPS-1 and CPS-2, a game is a set: a `.zip` archive that holds the chips of its machine. GameFlex gives it
whole to the emulator:

- **Keep the name of the file**, such as `mslug.zip` or `ffight.zip`. It is how the emulator recognizes the game.
- **Use a set made for FB Alpha 2012.** In a set made for another emulator, a chip can be missing, and the game does not
  start.
- **A variant of a game**, for another region for example, can need the archive of the original game: put both in the same
  folder.
- **The Neo Geo** also needs `neogeo.zip`, in `bios/neogeo/`.

## Recent consoles

Recent consoles run on a full emulator, in `cores/<ID>/`, under the name GameFlex expects (**Advanced settings ›
Consoles** shows it). The simplest is to open the emulator's line there, under the console's **Emulators**, and to choose
**Download: Official source**: the console's streamex package, with the version tested with your version of GameFlex (for
shadPS4 and KytyPS5, our build of it as well). A friend's server has them too. If `cores/<ID>/` holds several
versions, a game starts with the one chosen with **Use this version**, or else the file added last (see
[Organize your library](library.md#3-get-the-emulators)).

*Experimental* means: many games work, some crash or need a particular firmware, and things change
quickly.

| Console | ID | Emulator | Game formats | Firmware and keys |
|---|---|---|---|---|
| PlayStation 3 | `ps3` | [RPCS3](https://rpcs3.net) | `.iso` (a file, or in a folder), an extracted game (a folder with `PS3_GAME/`), or `.pkg` | `PS3UPDAT.PUP`, the official PlayStation 3 system update file (required) |
| PlayStation 4 *(experimental)* | `ps4` | [shadPS4](https://shadps4.net) | a folder with `eboot.bin` at its root (recommended), or `.pkg` | optional system modules (`.sprx` files, such as `libSceLibcInternal.sprx`), directly in `bios/ps4/` |
| PlayStation 5 *(experimental)* | `ps5` | [KytyPS5](https://github.com/KytyPS5/KytyPS5) | a folder with `eboot.bin` at its root, `.zar`, `.elf` | none |
| Nintendo Switch *(experimental)* | `switch` | [Eden](https://eden-emu.dev), or [Citron](https://github.com/citron-neo/emulator) | `.xci` `.nsp` | `prod.keys` (required), `title.keys` (optional) |
| Nintendo Switch 2 *(experimental)* | `switch2` | [Lichii](https://github.com/zortos293/Lichii) | `.xci` `.nsp`, `.nup` (a game packed with its updates and downloadable content by Lichii) | `prod.keys` (required), `title.keys` (optional) |
| Nintendo Wii U *(experimental)* | `wiiu` | [Cemu](https://cemu.info) | `.wux` `.wud` `.wua` (a file, or in a folder named after the game), or an extracted game (a folder with `code/`, `content/` and `meta/`) | `keys.txt` (required) |
| Xbox | `xbox` | [xemu](https://xemu.app) | `.iso` in XISO format (a file, or in a folder) | `mcpx_1.0.bin`, `Complex_4627.bin`, and the hard disk image `xbox_hdd.qcow2` |
| Xbox 360 *(experimental)* | `xbox360` | [Xenia Canary](https://github.com/xenia-canary/xenia-canary) | `.iso` (a file, or in a folder), or an extracted game (a folder with `default.xex`) | none |
| PC (Windows) *(experimental)* | `pc` | [Wine](https://github.com/Kron4ek/Wine-Builds) with [DXVK](https://github.com/doitsujin/dxvk) and [VKD3D-Proton](https://github.com/HansKristian-Work/vkd3d-proton), or [GE-Proton](https://github.com/GloriousEggroll/proton-ge-custom) | a folder per game: the game as installed, or its setup program (`.exe`); `.iso` | none |

**PlayStation 4 packages.** A `.pkg` is unpacked the first time you play it. It takes a while, and
the unpacked game takes as much space again. Keep your games unpacked when you can: put the
unpacked folder, with its `eboot.bin`, in `roms/ps4/`. **Advanced settings › Optional › Cache** shows the unpacked
copies and lets you delete them.

**PC games.** Put each game in its own folder, in `roms/pc/<game>/`. A game that needs installing appears in
**Advanced settings › Consoles › PC and Steam › Games to install**: choose where to install it, then follow its setup
program in a session. It is installed in `installs/pc/<game>/` of that place, never in `roms/`, and joins the library
when the session ends. If the setup program starts the game at its end, GameFlex ends the installation there and
starts the game itself. An installation stopped before its end shows in the **Unfinished?** section of the game's
page: start it again to go on, say that it is finished (the game joins the library), or delete it. Its updates go in an
`updates` folder next to the setup program (`roms/pc/<game>/updates/`): each one installs from the same page, over the
installed game. A game always plays with the emulator it was installed with, Wine or Proton, and with the settings
chosen for its installation: they are kept in the game's patch, `patches/pc/<game reference>/settings.json`. To change
its emulator, install the game again from **Advanced settings › Consoles › PC and Steam**. The game runs without
network access, unless an administrator turns on its **Internet** switch (in its settings before it is installed, or
in its **Preset**): it then reaches the internet, while your home network and the server stay closed to it.

**A PC game in several steps.** Some games need more than their setup program: a component before it, an update or an expansion after it.
Put these files in the game's folder, then turn on **Install in several steps** in its page. The setup program and the updates are
already in the list; under each **Step**, choose another file or remove it. GameFlex offers the programs, packages and scripts of the
folder and of its `.iso` (`.exe`, `.msi`, `.bat`, `.cmd`). It runs them one after the other in the same installation, says which one is running,
then starts the game. The next step waits until everything is closed: if a program is done but leaves a window open, open the
game menu, then **Session › Go to the next step**. Your steps are offered again the next time you install the game.

To move an installed game to another disk, open it from **Advanced settings › Consoles › PC and Steam › Installed games**: under
**Game location**, choose the disk, then **Move**. The copy is followed in **Live › Notifications** and can be cancelled: the game
only leaves its disk once it is complete on the other one. Its saves and settings stay with it. The other disk needs a Linux format,
such as ext4: exFAT and NTFS cannot hold an installed game.

**Wii U graphic packs.** Some games need a graphic pack to run well. Put each pack in its own
folder, in `patches/wiiu/<pack name>/` (the folder holds a `rules.txt`).

## Steam

Steam is not emulated: GameFlex runs **Steam for Linux**, in Big Picture mode, with your server's Steam account. Add
the `steam` profile, then open **Advanced settings › Consoles › PC and Steam › Steam**: choose where to keep Steam and
its games, and sign in within Steam itself (GameFlex never sees your password). The first time, Steam downloads itself
from Valve.

The games Steam installs join the library, with Steam's own cover, background and logo: install them from Steam
(**Open Steam**). A game you own but have not installed with Steam is not listed. Steam's own rules apply to its games:
Steam may need to be online, and a game may stay locked to its account.

**Sign out** (in **Advanced settings › Consoles › PC and Steam › Steam**, under the account) makes the server forget
the Steam account: its sign-in, the automatic sign-in and the accounts Steam remembers. The next **Sign in** opens
Steam's sign-in screen. It is refused while a Steam game is running.

| Store | ID |
|---|---|
| Steam | `steam` |

## Remote Play

Remote Play brings **your own PlayStation 4 or PlayStation 5** to GameFlex. It plays the console's
own games: nothing goes in your library.

| Console | ID |
|---|---|
| PlayStation 4 | `rp-ps4` |
| PlayStation 5 | `rp-ps5` |

## Known limitations in this version

- **GameCube and Wii in the PC app:** the latest emulator needs a recent Linux, Ubuntu 24.04 or Debian 13 for example. On an
  older one, GameFlex says that this version does not run on your machine. A server and GameFlex OS are not concerned.
- **Neo Geo, CPS-1 and CPS-2:** arcade games only start since this version, and we have only tried a test game of our own. On
  the Android app, a Neo Geo variant does not find the archive of the original game.
- **Switch:** GameFlex does not install the console's firmware, and does not install updates or
  downloadable content. An extra `.nsp` shows up as a separate game.
- **Switch 2:** its emulator is very new, and only a few games start. The same limits as the Switch
  apply. To play a game with its updates, pack them into one `.nup` file with Lichii. A game can use up to
  20 GB of memory.
- **Xbox 360:** GOD containers are not supported. Use an `.iso` or an extracted game.
- **PlayStation:** some European games are protected and need a subchannel file (`.sbi` or `.sub`)
  next to the disc image, with the same name. When it is missing, the launch screen says so.
