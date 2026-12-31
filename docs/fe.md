# GameFlex FE: play your servers' games from any screen

GameFlex FE is GameFlex without a server of its own. It keeps a list of federated accounts (your account on each
GameFlex server you play on: yours at home, a friend's, a phone running the Android app) and plays their games on
the device you hold: an Android TV box, a TV stick, a
phone, a tablet or a computer. The games run on the server, which streams them to the device; nothing is installed
on the device but GameFlex FE.

- **One entry per account.** Add each account once, with the code its server shows; the consoles and games of each
  entry show on the home screen. Several accounts of the same server are several entries, each with its consoles.
- **Your accounts stay on their servers.** The device has no account of its own: each entry plays under its account
  over there, which decides the consoles it may play.
- **Your federation PIN guards each account.** If its connection requires it, the server asks for the account's
  federation PIN before every game, whoever holds the device.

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
   **About › Downloads** of your GameFlex.
2. On a TV box or a stick without a browser, bring the file on a USB key, or with an app that sends files to the TV.
3. Open it. Android asks, the first time, to allow installing apps from that source: allow it.

GameFlex FE shows on the home screen of an Android TV, and moves with the remote and a controller.

**Updates:** on the app's home, **Update** checks for a newer version and installs it; Android asks you to confirm. The
app opens on your library: **My account › Preferences › App home** leads to its home, which also describes the device. In a
browser, the page updates with the server that gives it.

## Add your accounts

The device plays under your account on each server. It is added with a **code**: six digits, valid five minutes.

1. **On the server**, signed in with your account, open **My account › Federation › Federate my account**. Leave
   **Require my federation PIN to start games** on, unless the device is yours alone. Press **Federate my account**:
   the server shows six digits and its address.
2. **On the device**, open **My account › Federation › Add a federated account** (while the device has no account,
   it opens on **My federations**, which leads there). Type the server's address, your username there and the six digits.

The account joins **My federations**, as *server: account*, and its consoles show on the home screen. Another
account, of the same server or of another one, is added the same way. On the server, the connection shows in **My
federations** of the account, under the device's name: it lasts until it is revoked, there or from the device. The
details are in [Play on a friend's server](federation.md#play-on-a-friends-server-federate-your-account).

**Sign out** (on the entry's line, once open) revokes the connection on the server and removes the entry from the device: coming
back needs a new code.

## Play

Open a console on the home screen, then a game, then **Play**. If the account's connection requires its federation
PIN, GameFlex asks for it first, before every game (see [My federation PIN](federation.md#my-federation-pin)). The
game starts on the server and plays on the device,
with a controller (Bluetooth or USB), or the on-screen controller on a touch screen. On a TV, the remote moves through
the pages. Everything about controllers is in [Controllers and playing together](controllers.md).

On an Android phone or tablet, press **Home** during a game: it goes on in a small window. Touch the window to come back.

Away from home, **My account › Federation › This device's VPN** reaches your servers through their built-in VPN
([Play away from home](remote-access.md)).

## The security PIN

**My account › Preferences › Security PIN** sets a four-digit PIN for the device. It guards **My account ›
Federation** (the entries, adding an account) and its own page: GameFlex FE opens and plays without it, and each
account's connection has its own federation PIN for the games. Once typed, those pages stay open until you leave them.
**Forgot it**, next to the PIN, signs out the accounts of the device and removes the PIN. It is not the federation PIN,
which belongs to each account and is checked by its server.

## Where it keeps its data

On the device only: its entries, each with its server's address, the account and the connection's key. Signing out
of an entry revokes that connection on its server; if the server does not answer, the page says so, and the connection
is revoked from the account there, in **My federations**.

## Known limitations

- **Tried** in the Android emulator (a phone and an Android TV), and in Google Chrome on a Linux PC: a server joined by
  its code, a NES game played in 720p at 60 frames per second with a
  controller. Not tried yet on a real TV, a TV stick or a real phone, nor in Safari.
- **In a browser over http** (an address like `http://192.168.1.20:10200/fe/`), the microphone of the voice chat
  stays off, and the page cannot be installed as an app: browsers keep both for https pages. A page opened over
  https reaches only servers in https.
- **Fire TV running Vega OS** (the recent Fire TV sticks) and **Apple TV** are not supported yet.
