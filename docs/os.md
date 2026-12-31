# GameFlex OS: a PC or a Raspberry Pi that starts on GameFlex

GameFlex OS is a system to write on a USB key or an SD card. The machine starts on it and opens GameFlex full screen,
like a game console: no desktop, no account to set up on the system, nothing to install. It is the
[Linux PC app](appimage.md) in a minimal Debian 13, with the network, the sound and the Bluetooth controllers ready.

- **A console of its own.** Its library is on the key, and it plays its games on the machine itself.
- **A server for the people around you,** like the PC app: friends open its address in their browser.
- **Your other servers, on the TV.** It joins your GameFlex at home or a friend's, to play the games their machine
  runs.

## Which image

| Machine | File | Written on |
|---|---|---|
| A PC (64-bit, x86-64), started in UEFI mode | `gameflex-os-x86_64.img.xz` | a USB key |
| A Raspberry Pi 4 or 5 | `gameflex-os-arm64.img.xz` | an SD card |

Both are on the [Releases page](https://github.com/zinosaure/gameflex/releases/latest), and in **About ›
Downloads** of your GameFlex, each with its checksum (`.sha256`) and the list of its packages (`.manifest`).

## What you need

- **A USB key or an SD card of 16 GB or more.** Everything on it is erased. On the first start, the system takes
  6 GB and your library takes the rest; a bigger one holds more games, and an extra disk can be added later.
- **On a PC:** **Secure Boot turned off** in its firmware settings (the image is not signed), and the key chosen in
  its boot menu. For the recent consoles (PlayStation 3 to 5, Switch, Wii U, Xbox), a recent AMD or Intel graphics
  card.
- **On a Raspberry Pi:** the retro consoles play on the Pi itself. Play the recent consoles from your GameFlex
  server: the Pi is too slow for them.
- **To set it up**, one of: the [GameFlex app for Android](android.md) on a phone on the same network, or a keyboard
  and a mouse. A controller then plays.

## Write the image

1. Download the image for your machine, and its `.sha256`, into the same folder.
2. Check that the download is whole (optional): `sha256sum -c gameflex-os-x86_64.img.xz.sha256` answers **OK**.
3. Write it with [Raspberry Pi Imager](https://www.raspberrypi.com/software/) (**Choose OS › Use Custom**) or
   [balenaEtcher](https://etcher.balena.io/): both take the `.img.xz` as it is. On Linux, `dd` works too, by naming the
   whole key (here `/dev/sdX`; check the name with `lsblk` first, everything on it is erased):

   ```bash
   xz -dc gameflex-os-x86_64.img.xz | sudo dd of=/dev/sdX bs=4M conv=fsync status=progress
   ```

## First start

1. Plug in the key (or the SD card), a screen, and a network cable if you have one. Start the machine on it.
2. The first start takes a little longer: the system makes room for your library. Then:
   - **with a controller, a keyboard or a mouse**, GameFlex opens straight away. The first time, it asks you to create
     your administrator account, as on any new GameFlex;
   - **with nothing plugged in**, the screen shows the GameFlex logo, a QR code and the machine's address.
3. **Set it up from a phone:** in the GameFlex app for Android, open **GameFlex OS › Set up GameFlex OS**, scan the
   QR code (or type the address), then type in the app the four-digit code the screen shows next. The machine's home
   opens in the app, and the machine stays in the app's list. The screen then names the phone: carry on from it.
   One phone pairs per start: to pair another one, restart the machine (or forget the machine in the first phone's
   app).
   Before the first administrator account, **GameFlex › Create the administrator** creates it from the phone, then
   comes back to the machine's home; the phone does not open the machine's GameFlex otherwise.
4. **Without a network**, plug in a keyboard and a mouse, and connect to your Wi-Fi in **System › Network › Wi-Fi**.
5. As soon as a controller, a keyboard or a mouse is there, the screen goes to GameFlex. **Advanced settings › Server
   › App home** leads back to the machine's home. When none is left, a game included, the screen shows the QR code
   again (or names the phone paired since the machine started).

**The time zone** comes from the machine's Internet address: as soon as it reaches the Internet, and again each time its
network changes, GameFlex OS asks [ipinfo.io](https://ipinfo.io) (or [GeoJS](https://www.geojs.io) when it does not
answer) which time zone the address is in. They see the machine's address, nothing else. Behind a VPN, the clock shows
the VPN's time zone; without a network, it keeps the last one (UTC on a new image).

## The home screen

The same home screen as the PC app, under the same top bar ([The home screen](appimage.md#the-home-screen)), with what
a console needs on top. In the app, the same pages, under a back button to the app's home:

| Part | What it does |
|---|---|
| **GameFlex › Open GameFlex** | Your games and your settings, on the screen or in the app. Before the first administrator account, the line reads **Create the administrator and start playing**. |
| **System › Network** | The cable, and the Wi-Fi networks in range: choose one, type its password. |
| **Controllers › Bluetooth controllers** | **Pair a controller**: put it in pairing mode (its light blinks), then choose it. Paired controllers reconnect by themselves. A controller's page gives it a **Name**, to tell two of them apart: the name stays on this machine. GameFlex shows it once the controller is recognized (**Recognize a controller**, in **My account › Preferences › Gamepads › Connected controllers**). |
| **System › Paired phones** | The phones that configure this machine: on the machine's screen, **Configure from a phone** pairs another one (one per start: once a phone is paired, restart the machine to pair another), and a phone's page forgets it. A phone does not forget itself there: **Forget this machine**, in its app. |
| **System › Restart the machine**, **Turn the machine off** | Each after a confirmation; running games stop. |
| **Server** | This machine's GameFlex server, as in the app: **GameFlex server** (its state, address, ports and version; **Restart the server**; **Report a problem**), **Invite to join** (its address and QR code), its ports. It runs while the machine is on: it does not stop. |
| **Storage** | The GameFlex folder, and **Disks › Add a disk**: a USB key, a USB disk or an SD card plugged in shows by itself in **Plugged-in disks**. |
| **About › Update** | Looks for a newer version of GameFlex, and installs it. |

## Accounts on the TV

GameFlex OS opens on the account that signed in last, without its password, restarts included. To change it, **My account ›
Sign out**, then sign in with another one. **Do not leave your administrator account on the TV of the living room:** create a
player account in **Advanced settings › People › Members**, and sign in with it.

- **What a player plays there:** the games of your other servers, once their account there is added in **My account ›
  Federation** (see [Share with friends](federation.md)), and Remote Play. The games stored on this machine start for an
  administrator only.
- **What a player sets there:** the Bluetooth controllers, the network, restarting the machine and turning it off, in **My
  account › Preferences › This machine**. Signed out, the sign-in page leads to the same, with **Set up this machine**. The
  server, the storage, the paired phones, the root password and the updates need an administrator.
- **You lost your administrator's password:** pair a phone, as on the [first start](#first-start). It opens the whole home
  screen: **Root account › Reset the root password** gives a new one, that creates another administrator.

## Your games

The library is the `GameFlex` folder of the key's data. Copy games into it from another GameFlex (federation, see
[Share with friends](federation.md)), or add a disk that holds a library (`roms/`, `bios/`…, see
[Organize your library](library.md)): plug it in, then **Storage › Disks › Add a disk**. With no game yet, the first page of
GameFlex leads to both, in **Add a game**. Files you copy by hand show up by themselves.

## Update

- **GameFlex** updates itself, like the PC app: **About › Update › Check for an update**, then **Install version …**
  and **Restart GameFlex**.
- **The system** comes with each new image: write it on the key as the first time ([Write the image](#write-the-image)).
  **Your library, your settings and your accounts stay**: on its first start, GameFlex OS finds them on the key. Your
  Wi-Fi networks and paired controllers stay too, from this version on: a key first written with an earlier version
  asks for them once more.
- **To start over with an empty key**, erase it first (format it), then write the image.
- **Raspberry Pi Imager clears the last megabyte of the key** before writing. GameFlex OS now leaves that megabyte
  free, but on a key first written with an earlier version, your library reaches the very end of the key, and a file
  stored there could be damaged: on such a key, write the new image with `dd`, or copy your games and saves elsewhere
  first.

## On a Raspberry Pi: the right stream

On a Raspberry Pi, GameFlex encodes and decodes the picture with the processor: choose the size and rate in the
game's **Stream settings**. For the games the Pi runs itself, its administrator can keep only the sizes each console
plays well, and turn on 360p: in **Advanced settings › Consoles**, the console, **Availability and games**, under **Stream
resolutions**.

| | Pi 4 | Pi 5 |
|---|---|---|
| **A game from another server** (federation) | **720p · 60**. In 1080p, the picture skips frames, even at 30 frames per second or with a lower bitrate. | **1080p · 60** plays smoothly. |
| **A game run by the Pi itself** (its own emulators, PlayStation for instance) | **540p · 30** at most; above, the PlayStation lags. Even there the buttons answer a little later: fine for turn-based or slower games, not for games that ask for quick reflexes. | **720p · 60** or lower. 1080p · 60 lags; 1080p · 30 plays, but looks no sharper than 720p · 60 and is less smooth. |

On the screen of a Pi 4, the sizes above 720p show in orange, with the reason, and **Detect the network** never picks one
of them.

## Known limitations

- **Tried** on a PC with AMD graphics, in a virtual machine, on a Raspberry Pi 4 and on a Raspberry Pi 5. Not tried
  yet with NVIDIA graphics.
- **The sound** opens at full volume at every start and every time the TV is plugged in: set the volume on the TV.
- **On a Raspberry Pi,** the screen is set to 1080p at most, to keep the pages smooth; on an ultra-wide screen, that
  is a 16:9 picture.
- **Secure Boot** has to stay off on a PC.
