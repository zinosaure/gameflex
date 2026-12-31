# Troubleshooting

**Goal:** find what goes wrong, fix the common problems, and report the others.

## Find out what happened

- **The state of the services:** `./launch.sh status` (or `docker compose ps`). Each one should be
  running.
- **A service's log:** `./launch.sh logs kernel` (or `edge`, `credential`, `gateway`,
  `remoteplay`).
- **A game's log:** **Advanced settings › Optional › Logs**, one log per game, by day.
- **The connection:** in a game, the menu's **Stream › On-screen stats**: **All** gives the frame
  rate, the bitrate and the machine's load; **Light** keeps the main ones on screen, in small
  type.

## Common problems

| What you see | Where to look |
|---|---|
| GameFlex does not start, or a variable is missing | [Install GameFlex](install.md#if-something-goes-wrong) |
| A game does not appear in the library | [Organize your library](library.md#if-something-is-missing) |
| A console says its firmware is required, or a game shows a black screen | [Consoles](consoles.md) (the files each console needs), then the game's log |
| A console says it is not installed | Download its image: `./launch.sh consoles <name>` ([Install GameFlex](install.md)). **See how to install it** gives an administrator the command |
| A game's button is greyed out | It says why. **Console disabled**: an administrator turned it off. **Restricted access**: your account does not have this console, or, on a phone or a PC, only its administrator plays there. **Not on this device**: no emulator of this console runs on this phone or PC; play it on a federated server |
| *Your GameFlex is not answering* | The server is starting, stopped, or out of reach of this device. The page tries again by itself and keeps your session; if it lasts, check that the server runs (`docker compose ps`) |
| *This browser cannot decode the picture of the games* | Games are streamed in H.264, which some builds of Chromium do not have. Use Chrome, Edge or Safari. Firefox installs what it needs by itself shortly after its first start |
| *This page ran into a problem* | Reload it. If it happens again, **Report the error**: it goes to **Advanced settings › Optional › Logs**, in `reports.log` |
| The game stays on *Waiting for the picture…* | At home: a firewall blocks UDP 9201–9300. Away: [Play away from home](remote-access.md) |
| The controller does nothing, or buttons are swapped | [Controllers and playing together](controllers.md#if-something-goes-wrong) |
| A recent console has no controller | Load the `uinput` module ([Install GameFlex](install.md)) |
| A friend's server refuses access | [Federation](federation.md#if-something-goes-wrong) |
| The PS4 or PS5 console does not answer | [Remote Play](remote-play.md#if-something-goes-wrong) |
| *There is not enough space on the disk*, or *The game's save could not be written*, in a game | The disk of the machine that runs the game is full; what was saved before is kept. Free some space without leaving the game: the save the game writes itself is tried again every 30 seconds. **Advanced settings › Server › Settings** shows the space left |
| The disk is full | **Advanced settings › Optional › Cache** and **Advanced settings › Optional › Logs** ([Storage](storage.md)) |
| A member forgot their password | An administrator opens **Advanced settings › People › Members**, their account, then **Reset the password**: a link to choose a new one |
| Your administrator password is lost | From your home network, sign in as `root` with the recovery password of `.env`, and create a new administrator account; it changes the old one's password in **Advanced settings › People › Members** |
| The recovery password of `root` is lost | `./launch.sh reset-password` sets it back to the one in `.env` (without the script: `docker compose exec gameflex-credential /app/auth reset-root-password`) |
| *The root account signs in from this machine or its local network only* | `root` is a recovery account: sign in from your home network, or with your administrator account |

Each console also has its known limitations: see [Consoles](consoles.md#known-limitations-in-this-version).

## Report a problem

Issues are welcome on the [issues page](https://github.com/zinosaure/gameflex/issues/new/choose).
Choose the form that fits, and give:

- your GameFlex version (`GAMEFLEX_VERSION` in `.env`, or `docker compose images`);
- where it happens: a browser (which one), the Android app, or the server;
- what you did, and what you saw, error messages word for word;
- the log: the game's log from **Advanced settings › Optional › Logs**, or `./launch.sh logs kernel`;
- a screenshot if it helps.

**Before you paste anything,** remove passwords, tokens and your public address. Never share your
`.env` file, nor games, BIOS files or links to them.

A security problem? Don't open a public issue: see [SECURITY.md](../SECURITY.md).
