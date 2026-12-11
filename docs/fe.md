# GameFlex FE: play your servers' games from any screen

GameFlex FE is GameFlex without a server of its own. It keeps a list of GameFlex servers (yours at home, a friend's,
a phone running the Android app) and plays their games on the device you hold: an Android TV box, a TV stick, a
phone, a tablet or a computer. The games run on the server, which streams them to the device; nothing is installed
on the device but GameFlex FE.

- **Your servers, in one place.** Join each server once; their consoles and games show together, like a library of
  your own.
- **Your accounts stay on their servers.** The device has no account. You sign in your account of each server on it,
  and that account decides which consoles you play there. Several accounts can be signed in: choose the one who plays.
- **A PIN for the device**, if you want one: the accounts signed in stay away from whoever walks by.

For a full GameFlex on the phone (its own library, its own emulators, a server for your friends), install
[the Android app](android.md) instead.

## Which devices

| Device | How |
|---|---|
| Android TV, Google TV, Fire TV sticks running Fire OS, Android phones and tablets, Chromebooks | the app, `gameflex-fe.apk` (Android 8.0 or later, 32 or 64-bit) |
| A computer (Windows, macOS, Linux), an iPhone or an iPad | the browser: open `/fe/` after the address of one of your servers, for example `http://192.168.1.20:10200/fe/` |
| Fire TV running Vega OS, Apple TV | **not yet**: they take no Android app, and Apple TV has no browser to open the page in |

## Install the app

1. Download `gameflex-fe.apk` from the [Releases page](https://github.com/zinosaure/gameflex/releases/latest), or from
   **Settings › Downloads** of your GameFlex.
2. On a TV box or a stick without a browser, bring the file on a USB key, or with an app that sends files to the TV.
3. Open it. Android asks, the first time, to allow installing apps from that source: allow it.

GameFlex FE shows on the home screen of an Android TV, and moves with the remote and a controller.

**Updates:** **Settings › Update** checks for a newer version and installs it; Android asks you to confirm.

## Join a server

The server gives the device an access, with a **pairing code**: six digits, valid five minutes.

1. **On the server**, an administrator opens **Settings › Federation › Start sharing › Deliver a new access to this
   server** and presses **Turn on pairing mode**: the server shows six digits and its address.
2. **On the device**, open **Settings › Federation › Join another GameFlex server** (the home screen leads there while
   no server is joined). In the app, the servers of your home network that are waiting for a code show by themselves:
   choose yours. Otherwise type its address. Then type the six digits.

The server joins the list, and its consoles show on the home screen. The access takes the device's name on the
server; its **Display name** there renames it. An invitation link (its QR code) or an address and a token work too,
under **Other ways**. The steps on the server are the same as for a friend's server,
see [Give a friend access to your server](federation.md#give-a-friend-access-to-your-server).

## Sign in your account

The device plays under your account on that server.

1. **On the server**, signed in with your account, open **Settings › Profile › Federation › Allow a remote connection ›
   Deliver a new federated connection**, choose the **Duration**, and press **Turn on pairing mode**.
2. **On the device**, open the server in **Settings › Federation › Joined servers**, press **Sign in**, and type the
   code.

A game's **Play** button then names the account who plays. Another account of the same server
signs in the same way, and the one you choose plays. **Sign … out** (on the server's page) revokes the connection on
the server: coming back needs a new code.

## Play

Open a console on the home screen, then a game, then **Play**. The game starts on the server and plays on the device,
with a controller (Bluetooth or USB), or the on-screen controller on a touch screen. On a TV, the remote moves through
the pages. Everything about controllers is in [Controllers and playing together](controllers.md).

Away from home, **Settings › This device's VPN** reaches your servers through their built-in VPN
([Play away from home](remote-access.md)).

## The PIN

**Settings › PIN** sets a four-digit PIN, asked every time GameFlex FE opens. **Forgot it** on the PIN screen signs
out the accounts of the device and removes the PIN; the servers you joined stay.

## Where it keeps its data

On the device only: the joined servers, the access each one gave, and the accounts signed in. Removing a server from
the list forgets it on the device; the access stays on the server until an administrator deletes it there, in
**Settings › Federation**, among the delivered accesses.

## Known limitations

- **Tried** in the Android emulator (a phone and an Android TV), and in Google Chrome on a Linux PC: a server joined by
  its pairing code, an account signed in by its code, a NES game played in 720p at 60 frames per second with a
  controller. Not tried yet on a real TV, a TV stick or a real phone, nor in Safari.
- **In a browser over http** (an address like `http://192.168.1.20:10200/fe/`), the microphone of the voice chat
  stays off, and the page cannot be installed as an app: browsers keep both for https pages. A page opened over
  https reaches only servers in https.
- **Fire TV running Vega OS** (the recent Fire TV sticks) and **Apple TV** are not supported yet.
