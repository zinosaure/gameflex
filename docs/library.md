# Organize your library

**Goal:** put your games, BIOS files and emulators where GameFlex finds them.

**Before you start:**

- GameFlex is installed and you can sign in as an administrator.
- You know where your **library folder** is: the folder you gave GameFlex at installation
  (`GAMEFLEX_LIBRARY` in `.env`).
- You have your games and, for the consoles that need them, your BIOS files. GameFlex does not
  provide any.

## The rule in one sentence

**Each console has its own sub-folder, named after the console's ID.** A PlayStation game goes in
`roms/ps1/`, its BIOS in `bios/ps1/`. The IDs are listed in [Consoles](consoles.md).

```
<your library folder>/
├── roms/<console>/      your games
├── bios/<console>/      the BIOS and firmware files some consoles need
├── cores/<console>/     the emulators
├── patches/<console>/   game patches and packs (optional)
├── params/<console>/    emulator settings (managed from GameFlex)
├── metadata/<console>/  game sheets and images, console background images
└── saves/  databases/  status/  logs/  cache/
                         written by GameFlex: leave them alone
```

GameFlex creates these folders when it starts, with one sub-folder per console in `roms/`, `bios/` and `cores/`. You only
fill `roms/` and `bios/`, and sometimes `cores/` and `patches/`.

## Steps

### 1. Add your games

Put each game in the folder of its console: `roms/<console>/`. It shows up in GameFlex by itself, a few seconds after its
copy ends.

A new server says so on its first page: **Get started › Add a game** gives the folder on the machine that runs GameFlex, and
the sub-folder of each console. It also leads to the games you already keep elsewhere: a disk, a network share, or another
GameFlex server. **Advanced settings › Consoles**, the console, **Games** shows the console's folder too, with the files it
accepts.

A game can be **a single file** or **a folder**:

- **A single file** is the usual case: `roms/snes/Super Mario World.sfc`.
- **A folder** holds a game made of several files, such as a CD image with its tracks
  (`.cue` + `.bin`). The folder's name becomes the game's title:

  ```
  roms/ps1/Final Fantasy VII/
  ├── Final Fantasy VII (Disc 1).cue
  ├── Final Fantasy VII (Disc 1).bin
  ├── Final Fantasy VII (Disc 2).cue
  └── …
  ```

- **A game on several discs** needs one thing: names that differ only by the disc, such as
  `Final Fantasy VII (Disc 1)` and `Final Fantasy VII (Disc 2)`. Put all its discs in one folder, or
  give each disc its own folder or file. It is one game in your library, and **Disc**, in the
  game menu, swaps them. A `.m3u` playlist that lists the discs, one file name per line, works too.
- **A `.zip` archive** works when it contains one game: a single file, or a disc image with its files (`.cue` and `.bin`). It is
  unpacked each time you play, away from your library: a large one takes a while to start. For an arcade game, the archive
  is the game: see [Arcade games](consoles.md#arcade-games).
- **An archive that holds several copies of the same game** (its regions, damaged or translated copies) starts one that is not
  modified, in the region of your language or the closest one. Once you have played it, you keep that copy: a save only loads with
  the copy that made it.

Only one level of folder is read: don't put a game folder inside another folder.

The formats each console accepts are listed in [Consoles](consoles.md).

> **Choose your names before you play.** GameFlex recognizes a game by its file or folder name.
> If you rename it later, it becomes a new game: its history and saves stay with the old name.

Your games don't all fit on one disk? Other disks can hold games too: see
[Storage](storage.md#more-disks-of-games).

### 2. Add the BIOS files your consoles need

Most retro consoles need no BIOS. The ones that do look for **exact file names**, in
`bios/<console>/`. For example, for the PlayStation:

```
bios/ps1/scph5500.bin      Japan
bios/ps1/scph5501.bin      North America
bios/ps1/scph5502.bin      Europe
```

[Consoles](consoles.md) gives the names for every console. In GameFlex, **Advanced settings › Consoles**,
then the console, lists under **BIOS** the files it has and the ones it lacks, with the folder to put them in; a console
without one says *This console needs no BIOS*. The PlayStation 2 needs one, under any name. When a game stops on a missing BIOS, its
launch screen leads there.

You can find BIOS and firmware files on [RetroBIOS](https://abdess.github.io/retrobios/). RetroBIOS sorts its files
for other programs: take them from its RetroArch pack, then put each one in `bios/<console>/` under the name listed in
[Consoles](consoles.md). For example, RetroArch keeps the Dreamcast files in `dc/`; GameFlex wants them in
`bios/dreamcast/`.

The folders `bios/PPSSPP/` (PSP) and `bios/dolphin-emu/` (GameCube and Wii) hold files of these emulators, not BIOS files. They
come with the emulator: leave them there.

A BIOS can also come from a federated server that lends it: open its line in the console's **BIOS**
list, then choose **Download** from that server (see below).

### 3. Get the emulators

The first time you press **Play**, an administrator is offered to **Install the emulator and play**: GameFlex downloads it from
its official source, then starts the game. To choose another source or another emulator, or to install it beforehand, use its
console's page.

![Advanced settings › Consoles › PlayStation 1: its emulator and its BIOS files](images/settings-console.png)

Open **Advanced settings › Consoles**, then **Retrogaming** or **Streamex**, and the console: its line unfolds on its
pages:

- **Games**: where they come from, and the folder to put new ones in;
- **Emulators**: the ones on this server, and the ones the console expects but does not have yet,
  marked *Not installed*. The one with a check mark is the one its games use. A recent console also has **Mobile
  emulators**, the packages the Android app downloads from this server;
- **BIOS**: its BIOS files, the same way;
- its emulator's settings, on a recent console;
- **Availability and games**: **Console enabled**, how many people play a game, and its stream resolutions. Turned off,
  nobody launches this console on your server, members and friends alike; its **Play** button says **Console disabled** until
  you turn it back on;
- its **Images** and its **Console status**.

**To download an emulator**, open its line in **Emulators**, then choose **Download** from one of its sources:

- **Official source**: for a retro console, the core from the
  [libretro buildbot](https://buildbot.libretro.com/); for a recent console (PlayStation 3 to 5,
  Switch, Wii U, Xbox, Xbox 360), the console's streamex package, from the
  [gameflex-streamex](https://github.com/zinosaure/gameflex-streamex) releases: the version tested
  with your version of GameFlex, checked against its published fingerprint before it is installed;
- **a federated server** that has it (see [Federation](federation.md)). A server that does not have
  it is greyed out, with the reason.

GameFlex confirms, then downloads it into `cores/<console>/` in the background: the line shows its
progress, and **Cancel** stops it.

**To add an emulator by hand:**

- **A retro core:** take it from the buildbot's
  [Linux x86-64 folder](https://buildbot.libretro.com/nightly/linux/x86_64/latest/), unzip it, and
  put the `.so` file in `cores/<console>/` (for example `cores/snes/snes9x_libretro.so`). A core
  used by two consoles goes in both folders: `dolphin_libretro.so` in `cores/gc/` and `cores/wii/`.
- **A recent console's emulator:** the file its publisher releases, as it is, in
  `cores/<console>/`. GameFlex unpacks it each time a game starts. Take it from the
  emulator's own website ([Consoles](consoles.md)
  links to each one). Take the same variant as the tested version, and give the file a name like
  the one GameFlex shows: it recognizes its files by name. Xenia, for one, publishes
  `xenia_canary_linux.AppImage`: rename it `xenia_canary_linux-<commit>.AppImage`.

**Choose the one in use.** Open an installed emulator:

- on a recent console, **Use this version** makes it the version its games start with, when
  `cores/<console>/` holds several;
- on a retro console with several emulators, **Make it the default emulator** makes it the one its games use.
  A game's settings (the wrench on its page) can still pick another one for a launch.

Without a choice, a recent console starts the file added last, and a retro console its first
emulator. **Delete this emulator** removes the file from the server. A version other than
the tested one may work less well.

**Keep the retro emulators up to date.** The libretro buildbot rebuilds its cores every night. GameFlex never updates one on
its own, because last night's version can run a game worse. When you want the latest ones:

- **all of them:** **Advanced settings › Consoles › Retrogaming › Update all** says how many have a newer version, and takes
  them one after the other. You can leave the page;
- **a single one:** open its line in the console's **Emulators**, then **Update**.

The version you had stays aside. If a game runs worse, open the emulator's line, then **Go back to the previous version**. A save
state made with one version may not load with another; the saves a game writes itself are not affected.

Apart from an update you ask for, GameFlex never replaces a file that is already there.

### 4. Check that they show up

Files you add, rename or remove by hand show up by themselves, in your library folder and on your other disks: GameFlex waits
until a file is fully copied, then lists it. The pages already open follow.

The system does not tell GameFlex about files that **another machine** writes on a network share (NFS, SMB) mounted on the
server. Then refresh the list yourself:

- **Advanced settings › Server › Settings › Rescan everything** refreshes everything;
- **Advanced settings › Server › Disk extension**, then a disk, **Rescan the disk** refreshes one disk.

## Say which games play

Every game shows a status on its page: **Playable**, **Playable with a patch** (it needs the settings of its patch),
**Graphical glitches** (it plays, with faults in the picture), **Crashes in game**, **Not playable** or **Untested**,
the default. An administrator sets it:

- **for a whole console:** **Advanced settings › Consoles**, the console, **Console status**. Every game of
  that console takes it, games added later included, except the ones with a status of their own;
- **for one game:** **Advanced settings › Consoles**, the console, **Games**, its source, the game, then
  the **Status** line of its **Details**, which opens **Status and history**: choose its status for
  each emulator and, if you like, add a **Note** such as *crashes in chapter 2*. Its **History**
  keeps every report with the emulator's version at that time; touch a report to delete it, and the
  status follows the ones left. From the game's page in the library, the wrench, then **More › Edit the game's page**,
  opens the game in the settings directly, and **Play this game** takes you back.

Players see the status on the game's page, with the note of its latest report under it. Friends who federate with
your server see your statuses too: they tell them what plays on your machine.

## Download a game

A game's settings (the wrench on its page in the library) have a **Download** section:

- **Download the game**: your browser downloads it, like any file. For a game on several discs, it is the disc chosen
  in **Preset**. In the Android app, the download opens in the phone's browser. Nothing is added to the library. When the
  connection drops, a game made of a single file picks up where it was: by itself, or with **Resume** in your browser's
  downloads, for a day after the cut. A game stored as a folder arrives as a `.zip` archive, which starts over;
- **Download its metadata**: its `metadata/<console>/<game id>/` folder (information and images) in a `.zip` archive.
  Unzipped at the root of a GameFlex folder, it puts the folder back in its place.

A favorite's sheet, in **My favorites**, has the same section. The GameFlex OS console and GameFlex FE have no browser:
they do not show it.

A game of a federated server comes from that server: its file and its metadata are read there and
passed to your browser, and nothing is copied here. A server running an older GameFlex version
does not lend metadata archives yet.

## Keep favorites

- **Favorites** belong to your account: they follow you on every device. Add or remove one with the star on a game's
  page.
- **My account › My games › My favorites** lists them, a federated server's games included. A favorite's line unfolds on:
  - **Play this game**: the game's page in the library, ready to play;
  - **Its sheet**: its pictures, its details, and its download (see [Download a game](#download-a-game));
  - **See its saves**: the game's page in **My saves** (see [Storage](storage.md#my-saves)), on this server,
    or at its federated server under your account there. The line is greyed out, with the reason, when the game has
    no save yet or when you have not signed in at that server;
  - **Remove from my favorites**.

  When its game is gone (removed from its source, its console removed, or its server no longer federated), its line
  says so, and lets you remove it.
- **Live** (**GameFlex**, at the top left) shows them too, under the live games, as pictures to slide through: a
  favorite opens its game's page in the library, ready to play; one whose game is gone opens **My favorites**.

## See how much you play

- **My account › My games › My usage data** shows your play time, your sessions, the games and consoles you played, and the
  data received, on this server or at a federated server, under your account there. A chart shows your play time day by day,
  week by week or month by month; **Show as a table** gives the same numbers in words. **Period** looks at the last seven
  days, at this month, or between two days you pick on the calendar; by default, it counts everything.
- The games you **joined** (another player's, with a controller) are part of your play time, and have their own line.
  The games you only **watched** are counted apart.
- **Sessions**, under **More**, lists them one by one, with their start and their end.

**As an administrator**, **Advanced settings › People › Usage data** shows the whole server, one line per member, and
can erase it all; a member's page has theirs. **Usage data settings** chooses what the server keeps from now on: the
games each person starts, those they join, those they watch, and the data received. What is off is not written, and the
pages say so.

## Find a game

The magnifier at the top of every screen searches for a game by its title, from two letters on, each with its
cover:

- type it as you say it: accents, punctuation and the order of the words do not matter, a number can be written in digits
  or in Roman numerals (*final fantasy 7*), and initials work (*ff7*, *gta 5*). The closest titles come first, and the
  games as they were released before hacks, demos and damaged copies;
- it looks on your own server, **Main** (its folder and its internal disks, except the disks you hid), and on every server of
  your federated accounts at once. Each server's games show as soon as it answers, and a line says how many servers
  are still searching;
- its **filters** (the button next to the search field) choose the **Servers** to search and the **Consoles** to keep,
  even before you type. Your browser remembers them;
- each server gives its first 200 matches: when one gives that many, a line says so, and a longer title narrows the
  list;
- on **Settings** instead of **Games**, it finds a settings page, and a console's page by its name, its short name
  (PS5) or its maker (Sony).

In the games of a console, **L1** and **R1** jump to the letter before or after, which shows for a moment in the middle of
the screen; hold them to go through the alphabet. On a keyboard, **Shift** and a letter go to it.

**Live** shows your **latest games**: when you last played each one, and for how long. A server
whose administrator does not keep the games played has no such list (**Advanced settings › People › Usage data**).

## What you should see

- **Retrogaming** and **Streamex**, at the top of the screen, show each console with games; **Library (N)** opens its games.
- In **Advanced settings › Consoles** (the gear, at the top right), each console lists the emulators and BIOS files you added.

![A console in Retrogaming, and the button that opens its library](images/library.jpg)

## If something is missing

| What you see | What to check |
|---|---|
| A game does not appear | It is in `roms/<console>/` with the right console ID, in a format the console accepts ([Consoles](consoles.md)), and not in a sub-folder of a sub-folder. A game still being copied waits for the end of its copy. On a network share, refresh (step 4). |
| A console does not appear in **Retrogaming** or **Streamex** | It has no game yet: consoles without games are hidden. **My account › Preferences › Application › Show consoles with no games** shows them. |
| A game appears twice | The same game is there both as a file and as a folder. Keep one. |
| A file name starts with a dot | Hidden files are ignored. |
| A game starts on a black or frozen screen | Check its BIOS: the right file name, and the right region. Some games also just wait for a button press. |
| A console says its firmware is required | Its BIOS or firmware file is missing or misnamed. [Consoles](consoles.md) gives the expected names. |

## More about the other folders

- **`patches/<console>/`** holds game patches and packs, usually one folder per game. For example,
  Wii U graphic packs: `patches/wiiu/<pack name>/rules.txt`. A game's patch is also on its page in
  **Advanced settings › Consoles**, the console, **Games**, then **Patch**: download it from a source that
  has it, or delete it.
- **`params/<console>/`** holds emulator settings. Change them from **Advanced settings › Consoles**, the
  console, then its emulator's settings, rather than by hand: see
  [Emulator settings](emulator-settings.md).
- **`metadata/<console>/`** holds each game's sheet and images, and the console's background images (`background/01`
  to `08`). GameFlex fills it from your metadata providers (**Advanced settings › Optional › Plug-ins › Metadata
  provider**); an image dropped there by hand under the same name takes the place of the one it replaces.
- **`status/`** holds the status of your games, one file per console. Change it from GameFlex
  rather than by hand (see [Say which games play](#say-which-games-play)).
- **`saves/`**, **`databases/`**, **`logs/`** and **`cache/`** belong to GameFlex. Back them up,
  but don't edit them. **Advanced settings › Optional › Cache** shows what the cache holds and lets you clear it.
