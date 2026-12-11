# Troubleshooting

**Goal:** find what goes wrong, fix the common problems, and report the others.

## Find out what happened

- **The state of the services:** `./launch.sh status` (or `docker compose ps`). Each one should be
  running.
- **A service's log:** `./launch.sh logs kernel` (or `edge`, `credential`, `gateway`,
  `remoteplay`).
- **A game's log:** **Settings › Logs › Show logs**, one log per game, by day.
- **The connection:** in a game, the menu's **On-screen stats**: **Statistics** gives the frame
  rate, the bitrate and the machine's load; **Compact view** keeps the main ones on screen, in small
  type.

## Common problems

| What you see | Where to look |
|---|---|
| GameFlex does not start, or a variable is missing | [Install GameFlex](install.md#if-something-goes-wrong) |
| A game does not appear in the library | [Organize your library](library.md#if-something-is-missing) |
| A console says its firmware is required, or a game shows a black screen | [Consoles](consoles.md) (the files each console needs), then the game's log |
| A console says it is not installed | Download its image: `./launch.sh consoles <name>` ([Install GameFlex](install.md)) |
| **Play** stays greyed out | The console's emulator is missing: **Settings › Consoles** ([Organize your library](library.md)) |
| The game stays on *Waiting for the picture…* | At home: a firewall blocks UDP 9201–9300. Away: [Play away from home](remote-access.md) |
| The controller does nothing, or buttons are swapped | [Controllers and playing together](controllers.md#if-something-goes-wrong) |
| A recent console has no controller | Load the `uinput` module ([Install GameFlex](install.md)) |
| A friend's server refuses access | [Federation](federation.md#if-something-goes-wrong) |
| The PS4 or PS5 console does not answer | [Remote Play](remote-play.md#if-something-goes-wrong) |
| The disk is full | **Settings › Cache** and **Settings › Logs** ([Storage](storage.md)) |
| Your administrator password is lost | From your home network, sign in as `root` with the recovery password of `.env`, and create a new administrator account; it changes the old one's password in **Settings › Members** |
| The recovery password of `root` is lost | `./launch.sh reset-password` sets it back to the one in `.env` (without the script: `docker compose exec gameflex-credential /app/auth reset-root-password`) |
| *The root account signs in from this machine or its local network only* | `root` is a recovery account: sign in from your home network, or with your administrator account |

Each console also has its known limitations: see [Consoles](consoles.md#known-limitations-in-this-version).

## A stream stutters away from home

1. Play the same game on your home network and from the affected remote connection. Start with the same stream settings. If possible, use a wired connection for the home test.
2. Use the same client and repeat the same scene if possible. Open **On-screen stats › Statistics** and record the frame rate, bitrate and machine load during smooth playback at home. Record the same values when the remote stream stutters.
3. If the home test is smooth, repeat the remote test with a lower bitrate. Note whether the symptoms change during a household upload or backup. Check latency and packet loss on the affected network if you can. This [packet-loss walkthrough](https://www.ministryofgaming.com/blog/packet-loss-gaming-test) shows how to compare a local router with an external destination.

Include both sets of observations in your report. A smooth home test points toward a difference in the remote path or client, but a single speed test cannot pinpoint the cause.

## Report a problem

Issues are welcome on the [issues page](https://github.com/zinosaure/gameflex/issues/new/choose).
Choose the form that fits, and give:

- your GameFlex version (`GAMEFLEX_VERSION` in `.env`, or `docker compose images`);
- where it happens: a browser (which one), the Android app, or the server;
- what you did, and what you saw, error messages word for word;
- the log: the game's log from **Settings › Logs**, or `./launch.sh logs kernel`;
- a screenshot if it helps.

**Before you paste anything,** remove passwords, tokens and your public address. Never share your
`.env` file, nor games, BIOS files or links to them.

A security problem? Don't open a public issue: see [SECURITY.md](../SECURITY.md).
