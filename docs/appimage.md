# GameFlex on a Linux PC (AppImage)

The GameFlex app for Linux is a single file, an AppImage. It runs a whole GameFlex on the PC, without
Docker:

- **A GameFlex of its own.** The PC keeps a library, runs the emulators itself, and plays your games
  in its own window.
- **A server for the people around you.** While the app runs, the PC serves GameFlex on your home
  network. Friends open its address in their browser, on their phone, tablet or computer, and play
  with you or watch. Nothing to install for them.

It also opens another GameFlex in its window: your server at home, or a friend's.

For a server that stays on, with several games at once, prefer the Docker install
([Install GameFlex](install.md)).

## What you need

- **A PC with Linux, 64-bit** (x86-64): `GameFlex-x86_64.AppImage`. Tried on Ubuntu 24.04.
- **Or a Raspberry Pi with a 64-bit system**: `GameFlex-aarch64.AppImage`. Tried on a Raspberry Pi 4,
  inside [GameFlex OS](os.md), which carries it.
- **For the recent consoles** (PlayStation 3 to 5, Switch, Wii U, Xbox): a recent graphics card, and
  its Vulkan driver (Mesa on an AMD or Intel card).
- **Space for your games**, on the PC or on another disk.
- Optional: a USB or Bluetooth controller.

## Install and start

1. Download the AppImage for your machine from the
   [Releases page](https://github.com/zinosaure/gameflex/releases/latest).
2. Make it executable: in your file manager, **Properties › Permissions › Allow executing file as
   program**, or in a terminal:

   ```bash
   chmod +x GameFlex-x86_64.AppImage
   ```

3. Open it (double-click, or `./GameFlex-x86_64.AppImage`). The GameFlex window opens on its home
   screen, and the server starts.

**Closing the window stops GameFlex**, and the games in progress with it, like quitting the app on
a phone.

## The home screen

The window opens on its home screen, in English, or in French on a system set to French. It looks
like GameFlex's settings: bands of lines, under the same top bar. The
home screen only opens on the PC
itself; the people on your network only see GameFlex.

| Part | What it does |
|---|---|
| **GameFlex › Open GameFlex** | Your games and your settings, in the window. Greyed out while the server is stopped. |
| **Server** | **GameFlex server**: the server's page. **Details**: its state, its address while it runs, its port, its VPN port and its version. **Operations**: **Start the server**, **Stop the server** and **Restart the server**, each after a confirmation. **Report**: **Report a problem** opens a new issue on GitHub. **Invite to join**: the PC's address, as a QR code and as text. **Port**: the port the PC serves GameFlex on (10200 at first); changing it restarts the server. |
| **Controllers** | **Bluetooth controllers**, when the PC has Bluetooth: pair a controller. |
| **Root account** | How many administrator and player accounts the server has, and **Reset the root password**: a new password, shown once. |
| **Storage › Location** | The GameFlex folder: games, BIOS files, emulators, saves and accounts (`~/GameFlex` at first). Changing it restarts the server on the new folder. |
| **Storage › Disks** | Other game folders on this PC, on another disk or a USB drive. **Add a disk**; a disk's page removes it, and nothing on it is erased. |
| **About › Update** | The version in use, and installs the latest one. |
| **About › This device** | The PC's model, system, processor, memory and graphics card, and whether it can run the recent consoles. |
| **About › How it works** | How the folders are laid out, the first install and federated servers, in a few lines. |

## First start

1. **Open GameFlex**: the first time, it opens without a password and asks you to create your
   administrator account. You play and set everything up with it.
2. In **Advanced settings › People › Members**, create accounts for the people who will play with you.

**Root account** on the home screen holds the password of `root`, the recovery account: it signs in
from the PC or its network only, and only creates administrator accounts, if you lose yours.

## Put your games on the PC

Your library is the `GameFlex` folder of your home folder, unless you chose another one in
**Storage › Location**. It is organized like on a server: `roms/<console>/` for the games,
`bios/<console>/` for the BIOS files. See [Organize your library](library.md) and
[Consoles](consoles.md).

**Games on another disk:** **Storage › Disks › Add a disk**, give it a name and its full path (for
example `/media/games`). The folder needs a `roms/` folder (or `bios/`, `cores/`, `params/`,
`patches/`) laid out the same way. A read-only disk works: GameFlex never writes to it, except to
delete a game you ask it to.

A game you copy there shows up by itself, a few seconds after its copy ends.

## Get the emulators

The AppImage carries no emulator. The first time you play on a console, **Install the emulator and play**
downloads the one it needs, then starts the game.

To install one ahead of time, open **Advanced settings › Consoles**, the console, **Emulators**, then the line of the emulator
marked *Not installed*, and choose **Download** from a source:

- **Retro consoles:** the **Official source**, the
  [libretro buildbot](https://buildbot.libretro.com/), or your GameFlex server if you added one.
- **Recent consoles:** the official streamex package, the same one a server uses, or your GameFlex
  server.

A game whose button says **Not on this device** has no emulator for this machine: PC and Steam games, and
every recent console on an ARM machine such as a Raspberry Pi. Play it on a federated server.

## Play on the PC

Open a game and press **Play**. A USB controller works as soon as it is plugged in; pair a
Bluetooth one under **Controllers** on the home screen. Map your controller in
**My account › Preferences › Gamepads**. The game menu opens with **Home** on the controller.

A recent console plays one game at a time on the PC.

## Play together: your PC as the server

While the server runs, anyone on your home network can play on the PC:

1. On the home screen, **Server › Invite to join** shows the PC's address and its QR code.
2. On their phone, tablet or computer, they open that address in a browser (or scan the code), and
   sign in with the account you created for them.

To play away from home, see [Play away from home](remote-access.md).

## Update

On the home screen, **About › Update › Check for an update**. When a newer version is there,
**Install version …** downloads it and checks it, then **Restart GameFlex** starts it. A game in
progress stops too. The bottom of the screen shows the progress and the time left: close it and the download goes on,
**Cancel** stops it, and the version you have stays.

The AppImage also carries its update address: AppImageUpdate and Gear Lever update it by
difference. A GameFlex not started from the AppImage cannot update itself, and the page says so.

## Without a screen

Started with `--no-window` (or `GAMEFLEX_WINDOW=0`), GameFlex runs without its window: the server
stays at its address, for a PC behind a proxy or without a screen. The home screen stays at
`http://127.0.0.1:10199`, on the PC only.

On a first start, `GAMEFLEX_LIBRARY` and `GAMEFLEX_PORT` give the GameFlex folder and the port. Then
the choices of the home screen are kept in `~/.config/gameflex/desktop.json`.

## Where GameFlex keeps its files

| What | Where |
|---|---|
| Your library: games, BIOS files, emulators, saves, accounts | `~/GameFlex`, or the folder of **Storage › Location** |
| The home screen's choices (folder, port, disks) | `~/.config/gameflex/desktop.json` |
| The recent consoles' emulators, unpacked, and their settings | `~/.local/share/gameflex/` |

## If something goes wrong

| What you see | What to do |
|---|---|
| The AppImage does not open, with a message about FUSE | Start it with `--appimage-extract-and-run`, or install your distribution's `fuse` package. |
| **Open GameFlex** is greyed out | The server is stopped: **Server › GameFlex server › Start the server**. If it does not start, the home screen says why; if another program uses the port, change **Port**. |
| Friends cannot open the address | They must be on the same network. Check that your firewall lets the port in (10200 at first). |
| A disk shows *Missing* | It is unplugged, or the folder has none of `roms`, `bios`, `cores`, `params` or `patches`: choose the folder that contains them. |
| A game's button says **Not on this device** | No emulator of its console runs on this machine: see [Get the emulators](#get-the-emulators). |

The other guides' tables still apply: [Troubleshooting](troubleshooting.md).

## Known limitations

- **Xbox 360:** no controller yet on the PC (Halo 3 played up to its menu).
- **Not tried yet:** opening the AppImage with a double-click from a desktop, Wayland, and a real
  Raspberry Pi.
