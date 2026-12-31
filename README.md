# GameFlex

**Self-hosted cloud gaming. Play anywhere, with anyone, on any device with a web browser.**

[![Buy me a coffee](https://img.shields.io/badge/Buy%20me%20a%20coffee-FFDD00?logo=buymeacoffee&logoColor=black)](https://buymeacoffee.com/zinosaure)

> **GameFlex is still in development.** Expect bugs, rough edges and changes between versions,
> especially on the consoles marked *experimental*. It is a personal project, provided as is, with
> no warranty. Please read the [disclaimer](DISCLAIMER.md) before you install it.

> **Updating from 0.24 or earlier? Set up federation again.** Version 1.0.0 changes how two servers share their
> games, and is not compatible with older versions: updating removes your twins and your federated accounts, on both
> servers, and GameFlex FE forgets its list. Update both servers, then twin and add your accounts again with a
> 6-digit code ([Share with friends: federation](docs/federation.md)). The buttons set for a single PC or Steam game are
> not kept either: a controller's buttons are now set once, for every game ([Controllers](docs/controllers.md#a-real-controller)).
> Everything else is kept: accounts, settings, saves, controllers and library.

<p align="center"><img src="docs/images/demo-fc27-switch.gif" alt="EA Sports FC 27 on the Switch: four players in the same match, each in their own browser window" width="800"></p>

**EA Sports FC 27 on the Switch, four players in one match.** Bob, Alice, Jane and John play together from four
browser windows, two in Chrome and two in Brave, all on one GameFlex server.

<p align="center"><img src="docs/images/demo-several-consoles.gif" alt="Three games on three different consoles, played at the same time from three browser windows" width="800"></p>

**Several consoles at once.** Bob on a Windows game, Alice on a PlayStation 5, Jane on a Nintendo Switch, each in their
own browser window: one server runs them all, and every game has its own stream.

<p align="center"><img src="docs/images/demo-remote-play.gif" alt="A PlayStation 5 played with Remote Play, its controller handed to another player during the game" width="800"></p>

**Remote Play: lend your controller.** A real PlayStation 5 played through GameFlex, watched by friends, and the
controller handed to another player in the middle of the game.

*The three clips are sped up.*

## What GameFlex is

GameFlex turns your own hardware into a cloud gaming service. It runs the emulators at home and streams each game,
picture and sound, to whatever screen you have at hand: a phone, a tablet, a laptop, a TV, a friend's computer. Your
controller presses travel back the other way. There is nothing to install to play: a web browser is enough.

It comes in several forms, and they all work together. A **server** runs it on a PC with Docker Compose. The
**Android app** (for phones, tablets and Android TV) and the **Linux PC app** (AppImage) are each a whole GameFlex in
one install: they play on the device itself and serve the friends around you. **GameFlex OS** starts a PC or a
Raspberry Pi straight into GameFlex, from a USB stick or an SD card, and makes it a console under the TV. And
**GameFlex FE** is a light app for a TV, a TV stick, a phone or a computer, which plays your servers' games without
being a server itself.

## What makes it different

Your games run at home, on your own hardware, not in someone else's data center. GameFlex is free and open source,
with no subscription and no account with us. Your library is a folder on your own disk, shared with the people you
choose: no online catalog, and nothing that disappears when a service closes.

Fifty years of consoles live behind one address and one interface, from the Atari 2600 to the PlayStation 5 and the
Nintendo Switch 2, with your Windows games and your Steam library next to them. The emulators are built in and set up
for you, with the same accounts and the same saves on every console.

GameFlex streams each game, not your computer's desktop. One server runs several games at once, as far as its
processor, graphics card and memory allow: several people play different games, on different consoles, at the same
moment, each with their own picture and sound.

And everything is linked. Two GameFlex pair with a six-digit code, or a QR code, and each of you sees the other's
games and consoles. Your servers, your devices and your friends' servers become one place, where your games, your
account and your saves follow you.

## What you can do with it

### Play together, even far apart

Invite anyone with a link. Friends and family join from their browser, on the same network or over the Internet,
through the built-in VPN or behind an HTTPS proxy, and they can watch without an account; the members you invite get
a notification. **Live** shows every game being played right now, ready to join or watch.

Up to four controllers share a game (eight on the Switch), each player on their own device: a Super Nintendo party
game becomes an online game. Several controllers on one phone, PC or TV each take their own place too, so the
players in your living room and a friend across the country share the same game. Lend your controller to a friend
who is watching and take it back, or give them your place for good; someone watching can also ask for it. And you
talk while you play: voice chat is in the game menu, for the players and, if the owner allows it, for the people
watching.

With [federation](docs/federation.md), you play on a friend's server from home: their machine runs the game and
streams it to you, so you play their consoles without owning them. Your own server opens the way for your devices: it
relays a friend's server to them, so your phone sees your friend's games without joining their server, and a server
of your local network plays from your public address, with nothing on your network reachable from outside.

It is made for speedruns as well. Runners race on the same server, each on their own stream, while friends watch
every run from a link, and on the retro consoles save states and rewind help practice a segment.

### Your consoles, anywhere, on any screen

Play from any web browser, on Windows, macOS, Linux, Android, iOS or a smart TV, with nothing to install. The screen
in your hands only shows a video, so a modest phone plays a PlayStation 3 game. The picture travels by WebRTC,
straight from your server to your screen: at home it takes a few milliseconds, up to 1440p and 120 frames per
second, and it adapts when the network weakens. You can also send a game to a Chromecast, from Chrome or the Android
app.

Start a game on one screen and finish it on another. Quit it and leave it paused or running: it waits for you in
**Live**, under **My game in progress**, on your phone, your PC or your TV.

The Android app also installs on an Android TV box. It runs the retro consoles itself, and the heavy ones play from
your server, or a friend's, through federation; several controllers on the same device each take their own place,
for a couch full of players. On a phone, the app becomes the server, and no Internet is needed: friends nearby open
its address in their browser and play with you, and on a train or a plane it shares its own hotspot.

Your real PS4 or PS5 joins in with Remote Play, through your GameFlex: there is no port to open on your router, and
the picture comes straight from your server, with no Sony server in between. **Turn on** wakes the console from rest
mode, and the controller rumbles. The console is registered once, on the server, not on each device: every member you
allow plays it from any browser or the app, federation brings it to your friends' servers with nothing to register
again, and while someone plays it, others can watch the game live ([Remote Play](docs/remote-play.md)).

Your Windows games and your Steam library are consoles too (experimental). The PC console plays Windows games under
Wine or Proton, installed once for everyone; the Steam console plays the games of your Steam account, and your
friends play them from your server ([Consoles](docs/consoles.md)). Each Windows game's **Preset** chooses the
controller drawn on screen (Xbox, Nintendo Switch 2 or PlayStation) and what each of its buttons sends.

Away from home, you don't have to open your server to the Internet. GameFlex has its own VPN (WireGuard), off until
you turn it on: GameFlex OS and the GameFlex apps connect to it by themselves, and any other device with the
WireGuard app ([Play away from home](docs/remote-access.md)).

### You stay in control

Every person has their own account. Give a member their password, or send them an invitation link where they choose
it, and require two-step verification (an authenticator app) for a member or for everyone. You choose the consoles
each member can start and what each friend's server may do with yours, and you switch a console off for everyone in
one move.

Every server or device that plays with your account has its own connection, made with a six-digit code: revoke one
without touching the others. A connection can require your four-digit federation PIN before every game, so whoever
sits in front of a shared screen cannot play with your account.

Your saves belong to your account and follow you on every device, even across servers. Back them up, send them to a
friend's server and fetch them back from there.

### Easy to run, your way

Pick the form that suits you. The [Android app](#the-android-app) and the Linux PC app run a whole GameFlex in one
install, a server runs it with Docker Compose, [GameFlex OS](docs/os.md) turns a PC or a Raspberry Pi into a console
and is set up from the Android app, and [GameFlex FE](docs/fe.md) plays your servers' games on a TV.

Your games can stay where they are. Add a disk of games in one click on the PC and the phone, and read the games of
your Samba, WebDAV, FTP, SFTP and kDrive shares
([external resources](docs/federation.md#share-your-network-shares-external-resources)); more sources are coming.
Each account can hide the disks it does not want to see.

The recent consoles run emulators carrying our own fixes, for more games that start and play. Each console has its
settings and presets, which friends can share ([emulator settings](docs/emulator-settings.md)). Each game shows
whether it plays on each emulator, from what the players report; a fix or a setting that makes a game work travels to
your friends with it, and **Report the error** writes a failed launch to the server's logs, for the administrator.

And the little things that matter: save states, rewind, fast forward and cheat codes on the retro consoles; covers
and game sheets fetched for you; any controller, with its buttons set the way you like, or an on-screen controller
whose buttons you place yourself, with a half-screen mode for a controller clipped under the phone; and a small
wheel, the same for every recent console, while it compiles its shaders. The interface speaks English and French,
and the consoles start in the app's language. Each release also ships its web interface as `gameflex-interface.zip`:
change it and load it back in the Android app.

## How it compares

| | Subscription cloud gaming (Xbox Cloud Gaming, GeForce NOW) | Desktop streaming (Moonlight with Sunshine) | GameFlex |
|---|---|---|---|
| Where games run | Their data centers | Your PC | Your server, PC or phone |
| Cost | A monthly subscription | Free | Free, open source |
| Your games | Their catalog | Your PC games | Your own files, a folder on your disk |
| To play | Their app or a browser | An app on each screen | A web browser, or the app |
| Emulators | — | Each one installed and set up by hand | Built in, one interface for every console |
| Play together | Depends on the game | — | Watch, join, pass the controller, talk; the couch and online in one game |
| Several games at once | One game per account | One desktop, one game at a time | Each game its own stream: several players, games and consoles on one server |
| A phone as the server | — | — | Yes, even without Internet |

## In pictures

| | |
|---|---|
| ![A NES game playing in the browser, with the on-screen controller](docs/images/playing-nes.png) | ![Live: your game in progress, and the games being played, ready to join or watch](docs/images/home-live.png) |
| ![A retro console and its games: the Nintendo 64](docs/images/library.jpg) | ![A game's page: its information, its status and Play](docs/images/game.jpg) |
| ![The game menu: save states, rewind, cheats, sharing](docs/images/game-menu.png) | ![Advanced settings: the consoles, the federation, the members, the server](docs/images/settings.png) |

<p align="center"><img src="docs/images/phone-playing.png" alt="The same NES game on a phone, with the on-screen controller" width="260"></p>

On a phone or a tablet, the same interface: the consoles, their games, and a game page ready to play.

| | |
|---|---|
| ![The PlayStation 2 on a tablet](docs/images/tablet-ps2.jpg) | ![The PlayStation Portable on a tablet](docs/images/tablet-psp.jpg) |
| ![The PlayStation 5 on a tablet](docs/images/tablet-ps5.jpg) | ![The PlayStation 4 on a tablet](docs/images/tablet-ps4.jpg) |
| ![A PlayStation 4 game page on a tablet](docs/images/tablet-ps4-ff15.jpg) | ![A Nintendo Switch game page on a tablet](docs/images/tablet-switch-zelda.jpg) |
| ![A PlayStation 4 game page on a tablet](docs/images/tablet-ps4-octopath.jpg) | ![A PlayStation 4 game page on a tablet](docs/images/tablet-ps4-gta5.jpg) |
| ![Live on a tablet: a game in progress, ready to join or watch](docs/images/tablet-live.jpg) | ![My favorites on a tablet: games from every console and every server, on all your devices](docs/images/tablet-favorites.jpg) |
| ![Remote Play on a tablet: a PlayStation 5 in rest mode](docs/images/tablet-remoteplay-ps5.jpg) | |

<p align="center">
  <img src="docs/images/phone-ps5-astro-bot.jpg" alt="A PlayStation 5 game page on a phone" width="200">
  <img src="docs/images/phone-ps3-god-of-war.jpg" alt="A PlayStation 3 game page on a phone" width="200">
  <img src="docs/images/phone-playing-ps5.jpg" alt="A PlayStation 5 game playing on a phone, with the on-screen controller" width="200">
  <img src="docs/images/phone-playing-ps5-ff7-remake.jpg" alt="Final Fantasy VII Remake Intergrade on the PlayStation 5 (KytyPS5), played on a phone with the on-screen controller and the compact performance view" width="200">
</p>

**Recent consoles in game, with Streamex**: on a phone held sideways, each with its own on-screen controller:

| | |
|---|---|
| ![Astro Bot on the PlayStation 5 (KytyPS5), with the PlayStation on-screen controller](docs/images/playing-ps5-astro-bot.jpg) | ![Final Fantasy VII Remake on the PlayStation 4 (shadPS4): Midgar at night](docs/images/playing-ps4-ff7-remake.jpg) |
| ![The Legend of Zelda: Ocarina of Time on the Switch 2 (Lichii): Link in the Kokiri Forest, with the Nintendo on-screen controller](docs/images/playing-switch2-ocarina.jpg) | ![EA Sports FC 27 on the Switch (Citron)](docs/images/playing-switch-fc27.jpg) |
| ![Final Fantasy XIII on the PlayStation 3 (RPCS3)](docs/images/playing-ps3-ff13.jpg) | |

**Remote Play in action**: a PlayStation 5 woken from rest mode and played from a phone, *Black Myth: Wukong*
with the on-screen controller (1 min 13 s video):

<p align="center"><a href="docs/images/remoteplay-demo.mp4"><img src="docs/images/remoteplay-demo.jpg" alt="Remote Play: Black Myth: Wukong on a PlayStation 5, played from a phone (open the video)" width="540"></a></p>

**The same game, emulated**: *Black Myth: Wukong* running on the server itself in KytyPS5, the PlayStation 5
emulator, and played from a phone with the on-screen controller and its floating stick (1 min 10 s video). No
console here: the emulator is still experimental, and this shows how far it has come. It was recorded on a modest
mini PC, far below a gaming computer: an **AMD Ryzen 7 255** (8 cores, 16 threads) with its integrated **Radeon 780M**
graphics, **8 GB of VRAM** taken from its **48 GB of RAM**, and no dedicated graphics card. A more powerful computer
runs it faster.

<p align="center"><a href="docs/images/kytyps5-wukong-demo.mp4"><img src="docs/images/kytyps5-wukong-demo.jpg" alt="Black Myth: Wukong emulated on the server by KytyPS5, played from a phone (open the video)" width="540"></a></p>

## What it can play

| | Consoles |
|---|---|
| **Retro** | NES, Super Nintendo, Game Boy and Game Boy Color, Game Boy Advance, Virtual Boy, Nintendo 64, Nintendo DS, GameCube, Wii, Master System, Mega Drive / Genesis, Saturn, Dreamcast, PlayStation, PlayStation 2, PSP, Neo Geo, Neo Geo Pocket, Capcom CPS-1 and CPS-2, PC Engine, PC-FX, Atari 2600, 7800, Lynx and Jaguar, WonderSwan, ColecoVision, Vectrex, Commodore 64, Amstrad CPC, ZX Spectrum, Doom |
| **Recent, with Streamex** | PlayStation 3, Xbox, and, still experimental, PlayStation 4, PlayStation 5, Nintendo Switch, Nintendo Switch 2, Wii U, Xbox 360, Windows games (PC) and Steam |
| **Remote Play** | your own PlayStation 4 or PlayStation 5 |

The full list, with the files each console needs, is in [Consoles](docs/consoles.md).

Retro consoles run on [libretro](https://www.libretro.com) cores. Recent consoles run on their own Linux emulators:
RPCS3, xemu, shadPS4, KytyPS5, Eden, Citron, Lichii, Cemu and Xenia Canary; Windows games run under Wine or Proton,
and Steam is Valve's own Linux client.

**Streamex** is what plays them: GameFlex's own engine for the recent consoles, the same skeleton in
every console's image. It starts the console's emulator, captures its picture and sound, encodes the
video on your graphics card and streams it all to the players' browsers. Their controllers come
back as virtual controllers that the emulator takes for its own. A new console is a new emulator in
the same skeleton.

## What has been tested

GameFlex is tested on one setup so far. What follows has been seen working there; anything else
should work, but has not been tried.

- **The server:** a Linux PC with an AMD Ryzen 7 5700X and a Radeon RX 6700 XT, which encodes the
  video (VA-API). Most games below were first played on a smaller one, a Ryzen 7 255 with its
  Radeon 780M graphics; the frame rates given are from it. NVIDIA and Intel graphics have not been
  tried, nor Windows and macOS (Docker Desktop).
- **The browser:** Google Chrome, on Linux and on Android.
- **Recent consoles,** games played in game on the server, with the on-screen controller or a real one:
  - **PlayStation 5:** Astro Bot, Black Myth: Wukong, Clair Obscur: Expedition 33, Final Fantasy VII
    Remake Intergrade, Final Fantasy XVI (with its patch, which GameFlex offers), Kingdom Hearts III,
    Tekken 8. They run at about 15 to 30 frames per
    second at 540p, depending on the game; big games take a few minutes to start the first time (their
    shaders compile). On the RX 6700 XT, Final Fantasy VII Rebirth also plays, with lighter lighting, at about 23
    frames per second.
  - **PlayStation 4:** Final Fantasy VII Remake, Grand Theft Auto V, Kingdom Hearts III, Kingdom
    Hearts HD 2.8 Final Chapter Prologue, Driveclub, FIFA 22, EA Sports FC 27 (it plays, with minor
    glitches). FIFA 22 and FC 27 need their patch, which GameFlex offers.
  - **PlayStation 3:** Final Fantasy XIII. **Switch:** EA Sports FC 27. **Switch 2:** The
    Legend of Zelda: Ocarina of Time, with its saves. **Wii U:** New Super Mario Bros. U (as a disc
    image and extracted). **Xbox:** Dead or Alive 3. **Xbox 360:** Halo 3.
  - **Windows games (PC),** on the RX 6700 XT: Final Fantasy VII Remake Intergrade, Final Fantasy VII Rebirth
    and Final Fantasy XVI, at more than 60 frames per second; Tomb Raider (2013), installed from its GOG setup program
    and played under Proton at 60 frames per second. **Steam:** AION 2, started from GameFlex.

  Not yet playable: the Marvel games. Every game is different: see the
  known limitations in [Consoles](docs/consoles.md).
- **Remote Play:** with a PlayStation 5 (Black Myth: Wukong), from a phone. The PlayStation 4 has
  not been tried: we have none.
- **A friend's server (federation):** Final Fantasy VII Remake in 720p, played smoothly from a phone
  on mobile data.
- **Playing together from far apart:** Tekken 8, the Windows version on the PC console, one player in France and
  the other in Mauritius, in the same game.
- **The built-in VPN:** a retro game played through it from the Android app and GameFlex FE, in an
  Android emulator with the direct way cut off, and from a WireGuard client on the same computer. Not
  yet from a phone on mobile data.
- **The Android app:** on a Samsung Galaxy S25 (Snapdragon 8 Elite, Adreno 830 graphics, 12 GB of
  RAM). The recent consoles on the phone need a Snapdragon (Adreno) graphics chip. Played on the
  phone itself:
  - **PlayStation 4:** Grand Theft Auto V, Kingdom Hearts III.
  - **PlayStation 5:** Kingdom Hearts III, at about 15 frames per second.

  The other games that play on the server have not been tried on the phone yet. Played from the
  phone on the server, or on a friend's server, games run like in a browser.
- **The PC (AppImage):** on Ubuntu 24.04, with the same Radeon 780M. Retro games, and the recent consoles:
  Final Fantasy XIII (PlayStation 3), Final Fantasy VII Remake (PlayStation 4), Astro Bot (PlayStation 5),
  Dead or Alive 3 (Xbox), New Super Mario Bros. U (Wii U), Super Mario Odyssey (Switch), The Legend of
  Zelda: Ocarina of Time (Switch 2), and Halo 3 (Xbox 360) up to its menu, without a controller. Not tried
  yet on a real desktop with a double-click, nor on Wayland.
- **Send to the TV (Google Cast):** not tried up to a TV yet. The Android app opens its TV picker. The PC app and
  GameFlex OS do not cast.
- **Android TV:** the Android app on a friend's TV box, the heavy consoles played through federation. Several
  controllers on one device: tried with simulated controllers in a browser, not yet with real ones on a TV.
- **GameFlex OS:** on a PC with AMD graphics, on a Raspberry Pi 4 and on a Raspberry Pi 5, with Bluetooth controllers,
  set up from the Android app. A game from a server through federation plays in 1080p at 60 frames per second on the
  Pi 5, in 720p on the Pi 4; see [the right stream on a Raspberry Pi](docs/os.md#on-a-raspberry-pi-the-right-stream).
- **GameFlex FE:** in the Android emulator (a phone and an Android TV) and in Chrome on a PC, a NES game played in
  720p at 60 frames per second. Not tried yet on a real TV or TV stick.
- **Not tried yet:** playing with friends over the phone's own hotspot, without Internet.

## Quick start

On a computer with Docker:

```bash
mkdir ~/gameflex && cd ~/gameflex
curl -fLO https://raw.githubusercontent.com/zinosaure/gameflex/main/launch.sh
chmod +x launch.sh
./launch.sh
```

The script asks a few questions, then starts GameFlex and tells you which address to open. The
details, and the way to do it by hand, are in [Install GameFlex](docs/install.md).

**Installing with an AI agent?** Point it to [AGENTS.md](AGENTS.md): it explains how to install,
check, troubleshoot and report an issue on your behalf, and what to ask you first.

## Good to know before you start

- **GameFlex ships no game, no BIOS and no firmware.** It plays the files you put in your library. The recent
  consoles' emulators come inside streamex packages, which GameFlex installs from **Advanced settings › Consoles**,
  in each console's **Emulators**.
- **A server needs Docker,** with Compose, on an x86-64 computer; a recent graphics card is recommended
  for the recent consoles ([Install GameFlex](docs/install.md)). Without Docker, the Android app or the
  [Linux PC app (AppImage)](docs/appimage.md) run GameFlex on their own.
- **It is made for your home network.** To play away from home, turn on its built-in VPN, or put
  GameFlex behind an HTTPS proxy ([Play away from home](docs/remote-access.md)). Without the VPN,
  some networks block the video: GameFlex does not include a relay (TURN) server.
- **You create your administrator account the first time you open GameFlex,** from your home
  network. The recovery password of `root` stays in `.env`: GameFlex refuses to start without it,
  and the setup script can make one up and shows it to you once.
- **It is still in development, a personal project with no warranty.** Read the
  [disclaimer](DISCLAIMER.md).

## Guides

1. [Install GameFlex](docs/install.md): the compose file to copy, its settings, volumes and ports.
2. [Organize your library](docs/library.md): where your games, BIOS files and emulators go.
3. [Consoles](docs/consoles.md): every console, the game formats it accepts, and the files it needs.
4. [GameFlex on Android](docs/android.md): the app, playing on the phone, and the phone as a server
   for your friends.
5. [GameFlex on a Linux PC](docs/appimage.md): the AppImage, playing on the PC, and the PC as a
   server for your friends.
6. [GameFlex OS](docs/os.md): a PC or a Raspberry Pi that starts straight into GameFlex, from a USB
   stick or an SD card.
7. [GameFlex FE](docs/fe.md): your servers' games on a TV, a TV stick, a phone or a computer.
8. [Controllers and playing together](docs/controllers.md): the on-screen controller, real
   controllers, the keyboard, and sharing a game.
9. [Play away from home](docs/remote-access.md): the built-in VPN, or an HTTPS proxy and the
   router, and keeping it safe.
10. [Remote Play](docs/remote-play.md): your own PS4 or PS5.
11. [Share with friends: federation](docs/federation.md): twin your server with a friend's, copy their
   games, or play on their server with your account there, step by step with screenshots; and
   your network shares (Samba, WebDAV, kDrive, FTP, SFTP) lent with your library.
12. [Emulator settings](docs/emulator-settings.md): tune the recent consoles' emulators, keep and
   share presets.
13. [Storage](docs/storage.md): more disks, network shares, saves, cache and logs.
14. [Update GameFlex](docs/update.md): new versions, and going back.
15. [Troubleshooting](docs/troubleshooting.md): find what goes wrong, and report it.

## The Android app

The GameFlex app turns an Android phone or tablet into a GameFlex of its own:

- **It plays on the phone itself:** retro consoles on most phones, and, on a powerful one, recent
  consoles too.
- **It becomes a server for the people around you.** Friends on the same Wi-Fi open the phone's
  address in their browser, and play with you or watch. Nothing to install for them.
- **It connects to your GameFlex server**, to play its games from anywhere.

Download the latest `gameflex.apk` from the
[Releases page](https://github.com/zinosaure/gameflex/releases/latest). The app checks the same
page for updates and installs them itself.

Its interface (GameFlex's pages) also updates **without a new app**: **About › Update › Interface**
checks the official source for the latest interface made for your version of the app, or installs
one of your own from a **.zip file**, built from GameFlex's open sources (`src/microservices/edge`).
**Go back to the app's interface** returns to the one the app came with.

Everything else is in [GameFlex on Android](docs/android.md).

## Source code

Most of GameFlex is open source, in this repository, under the [MIT License](LICENSE):

- **the services:** the kernel that runs the sessions (`src/microservices/kernel/`), the accounts
  service (`kernel/extras/credential/`), the retro engine (`runtimes/retrogaming/`), the front
  server and the web interface (`edge/`), and the modules they share (`shared/`);
- **the console recipes:** each recent console's Dockerfile, entry point and settings
  (`runtimes/streamex/consoles/`, `profiles/`);
- **our emulator builds:** the patches and build scripts for shadPS4, KytyPS5, Eden and Box64
  (`tools/`). Those patches are under the license of the emulator they change.

A few parts are only published as binaries, under the [GameFlex binary license](LICENSE-BINARIES.md):
the video gateway, Remote Play, streamex (the program that runs and streams the recent consoles)
and the Android app. They are free to use and to redistribute unmodified.

**Why these parts stay closed.** GameFlex is a young and ambitious project, and the video gateway,
Remote Play and streamex carry most of what is new in it. They took months of work, and cost time
and money: we don't want anyone to take that code and make it their own before GameFlex can. So,
until GameFlex is recognised for what it is worth, these three parts stay closed. The Android app
stays closed for the same reason: it carries them. Everything else stays open source, and the
binaries stay free to use. That is also why your support matters: see
[Support GameFlex](#support-gameflex).

**Rebuild the images yourself.** Check out the tag of a version, then:

```bash
GAMEFLEX_VERSION=x.y.z docker compose -f docker-compose.build.yml build
```

The open services build from this repository; the closed binaries come from the images published
for the same version. The rebuilt images take the names that `docker-compose.yml` runs. To start
them, set `GAMEFLEX_VERSION=x.y.z` in `.env`, then run `docker compose up -d`: `./launch.sh` and
`./launch.sh update` download the published images again, over yours. The details are at the top
of [docker-compose.build.yml](docker-compose.build.yml).

**Contribute.** Pull requests on the open part are welcome: [CONTRIBUTING.md](CONTRIBUTING.md) says
how they travel to a release.

## Where to find emulators and BIOS files

GameFlex ships none of them, but you can find them here. None of these sites is part of GameFlex,
and what you download from them is your responsibility.

- **Retro cores:** the [libretro buildbot](https://buildbot.libretro.com/). GameFlex downloads the
  cores it needs from there for you, from **Advanced settings › Consoles**.
- **BIOS and firmware:** [RetroBIOS](https://abdess.github.io/retrobios/). Use the files from its
  RetroArch pack, under the names listed in [Consoles](docs/consoles.md).
- **Emulators for the recent consoles:** GameFlex installs them for you too, from **Advanced settings › Consoles**, in
  each console's **Emulators**: the version tested with GameFlex, from the
  [gameflex-streamex](https://github.com/zinosaure/gameflex-streamex/releases) packages. Each emulator's website is
  linked from [Consoles](docs/consoles.md).

## Coming soon

- **Plugins**, in their own space.

## Thanks

GameFlex stands on the work of the emulation community. It runs these emulators, each under its own
license; none of these projects is associated with GameFlex.

- [libretro](https://github.com/libretro) and its cores, for the retro consoles: FCEUmm, Nestopia,
  Snes9x, Gambatte, mGBA, ParaLLEl N64, DeSmuME, Dolphin, Genesis Plus GX,
  PicoDrive, Yabause, Kronos, Flycast, PCSX ReARMed, PCSX2 (LRPS2), PPSSPP, Stella, ProSystem, Handy,
  Virtual Jaguar, the Beetle (Mednafen) cores, FinalBurn Alpha, Gearcoleco, vecx, VICE, Caprice32,
  Fuse and PrBoom.
- [RPCS3](https://github.com/RPCS3/rpcs3), for the PlayStation 3.
- [shadPS4](https://github.com/shadps4-emu/shadPS4), for the PlayStation 4.
- [KytyPS5](https://github.com/KytyPS5/KytyPS5), for the PlayStation 5.
- [Eden](https://eden-emu.dev) and [Citron](https://github.com/citron-neo/emulator), for the
  Nintendo Switch.
- [Lichii](https://github.com/zortos293/Lichii), for the Nintendo Switch 2.
- [Cemu](https://github.com/cemu-project/Cemu), for the Wii U.
- [xemu](https://github.com/xemu-project/xemu), for the Xbox.
- [Xenia Canary](https://github.com/xenia-canary/xenia-canary), for the Xbox 360.
- [Box64](https://github.com/ptitSeb/box64), which runs the recent consoles' emulators on Android
  phones.
- [Pion](https://github.com/pion/webrtc), the WebRTC library that carries the video.

## Help and feedback

Issues are welcome: bug reports, games that don't work, ideas. Open one on the
[issues page](https://github.com/zinosaure/gameflex/issues/new/choose) and pick the form that fits:

- **Bug report:** something in GameFlex does not work as it should.
- **A game or a console does not work:** a game does not appear, does not start, or plays wrong.
- **Idea or request:** something GameFlex could do.

The bug and game forms ask for what helps us find the cause: your GameFlex version, where it happens (browser,
app or server), what you saw, and the logs (`./launch.sh logs kernel`, or **Advanced settings › Optional › Logs**).
Screenshots help too.

Please never paste a password, your `.env` file or a token, and never share games, BIOS files or
links to them. A security problem goes through [SECURITY.md](SECURITY.md), not a public issue.

## Support GameFlex

GameFlex is a personal project, built in spare time. If you enjoy it and want to support its
development, you can buy me a coffee:

<a href="https://buymeacoffee.com/zinosaure"><img src="https://cdn.buymeacoffee.com/buttons/v2/default-yellow.png" alt="Buy me a coffee" height="50"></a>

## License

GameFlex's source code is released under the [MIT License](LICENSE). The parts published only as
binaries (the video gateway, Remote Play, streamex and the Android app) are under the
[GameFlex binary license](LICENSE-BINARIES.md): free to use and to redistribute unmodified, not for
sale. Versions 0.3.0 to 0.8.0 were published under the MIT License alone, and remain so.

The Docker images and the Android app also contain software by others, each part under its own
license: see [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md), and the full texts in
[THIRD-PARTY-LICENSES.txt](THIRD-PARTY-LICENSES.txt). GameFlex is not affiliated with any console
maker or game publisher. See the [disclaimer](DISCLAIMER.md).
