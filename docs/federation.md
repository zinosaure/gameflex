# Share with friends: federation

**Goal:** connect your GameFlex with a friend's. Two things can be shared, and they are set up separately:

- **Federate my content** (GameFlex EX): two servers are **twinned**. Their administrators see each other's games,
  BIOS files, emulators, patches and emulator settings, and copy what they need.
- **Federate my account** (GameFlex FE): you **play on a friend's server with your own account there**, from your
  server, from the [GameFlex FE](fe.md) app or from its page.

## How it works

- **A 6-digit code, nothing else.** The server that shares shows a code, valid **once** for **5 minutes**, with its
  address; the other side types both. No token, no invitation link, no QR code and no password goes through a
  messaging app.
- **Twinning is for administrators**, in **Advanced settings › Federation**. It works both ways and has no end date:
  it lasts until one of the two administrators removes it.
- **A federated account is for each user**, in **My account › Federation**. The connection born from the code lasts
  until it is revoked, by its owner or by the device that uses it. Its rights are those of the account over there:
  the consoles it may play.
- **Your federation PIN guards your account.** A connection can require **My federation PIN** before every game:
  whoever sits in front of the screen it was added to cannot play with your account without it.
- **Nothing is replaced.** What you copy from a friend lands in your own library, and never over a file you already
  have.
- **Each administrator answers for what they share** and for what they take. See the
  [disclaimer](../DISCLAIMER.md).

**Before you start:**

- To twin, you are an administrator of your GameFlex. To federate your account, you have an account on your friend's
  server: they create it in **Advanced settings › People › Members**, with the consoles you may play.
- Your friend's server can be reached from yours (or from the device you play on): on the same network, or on the
  Internet behind an HTTPS proxy (see [Play away from home](remote-access.md)).
- Both servers run an up-to-date GameFlex. A server on an older version can neither twin nor give a federated
  account: the page says which of the two to update.

## Twin two servers: federate your content

### On the server that shows the code

1. Open GameFlex through the address the other server will use to reach it (its public HTTPS address, see
   [Play away from home](remote-access.md)): the **Server address** shown next to the code is the address you opened.
2. In **Advanced settings › Federation**, open **Federate my content**. Under **Remote uses**, two switches, off by
   default:
   - **Metadata providers**: the other server also looks for images and sheets with your IGDB and SteamGridDB
     accounts, without seeing your keys. Its searches count in your quota.
   - **May relay me to its devices**: the other server may show your games to its own devices (see
     [Relay a twinned server to your devices](#relay-a-twinned-server-to-your-devices)).
3. Press **Federate my content**, and confirm. Your server shows a **6-digit code**, the time left and its **Server
   address**. Meanwhile it shows itself to the devices of your local network. **Cancel the code** stops it.

   ![Federate my content: the remote uses, then the button that shows the code](images/federation-federate-my-content.png)

### On the other server

1. In **Advanced settings › Federation**, open **Add a federation**. The servers of your local network waiting for a
   code are listed first: choose it, and its address is filled in. Otherwise, type its **Server address**.
2. Type the **Pairing code**, and press **Save**.

   ![Add a federation: the servers waiting for a code, then the address and the code](images/federation-add-server.png)

The two servers are twinned, each under the name the other gives itself (its **Advanced settings › Server › Settings ›
Identity**). Both show it in **Advanced settings › Federation › Federations**. Its page shows what it announced when it
was last read (its version, its machine, its shared games), **Shared with you** and **Shared by you** (the remote
uses, which you can change), and its **Display name**, which renames it for you.

### Relay a twinned server to your devices

A twinned server can reach your own devices through your server: your phone sees your friend's games without being
twinned with your friend. Both sides agree:

1. **Your friend allows it.** On their server, they open your server in **Federations** and turn on **May relay me to
   its devices** (under **Remote uses**). It is off by default.
2. **You choose what each of your devices sees.** On your server, open the paired device in **Federations**: **Relay
   federated servers** lists your twinned servers, and you turn on the ones to relay. A server that does not allow it
   is greyed out.

On the device, the relayed server appears among the sources of each console, and its games show where they come from
followed by a relay icon. Its games, BIOS files, emulators and patches can be seen and downloaded through your server,
which never gives your friend's address away. A relayed server is never relayed further. A federated account is never
relayed: to play on your friend's server, the device adds its own federated account there.

## Use their catalog

**Their games.** The games of a twinned server show in the library of each console, next to yours, with their
server's name. Each one can be:

- **copied to your server:** in **Advanced settings › Consoles**, open the console, then **Games**, their server, and
  the game; press **Download into the library**. It lands in your `roms/<console>/`, with its sheet, and plays here
  like your own games. Games asked for one after the other **wait in a queue** and download one at a time: each shows
  its place, the one downloading its progress, and **Live** lists them all. **Remove from the queue** or **Cancel**
  stops one. The server keeps the queue: you can close the page. The game is copied file by file, each one checked on
  arrival: it takes no more room than the game itself, and **a copy that was cut picks up where it was**. While the
  other server does not answer, the line says *Connection lost, trying again*; after five minutes it stops. The game's line
  then says how much has already come down, and the same download, started again, resumes from there, even after a restart.
  **Delete what was downloaded** frees that room instead, and **Cancel** does so during a copy;
- **its sheet alone copied to your server:** on the same page, **Download the metadata into the library** copies its
  texts and images into your metadata, without the game. The game, downloaded later, finds it;
- **played on their server**, which streams it to you, with your federated account there: see
  [Play on a friend's server](#play-on-a-friends-server-federate-your-account).

**Their emulators, BIOS files, patches and settings.** In **Advanced settings › Consoles**, a console's emulators,
BIOS files and games' patches offer their server as a source to download from. Their emulator settings show as
presets in your settings form (see [Emulator settings](emulator-settings.md)).

**Their cheat codes.** On the cheat codes page of one of your retro games (**Advanced settings › Consoles**, the
console, **Games**, the game, **Cheats**), in its preset and in the cheats of the game menu, **Download** has a
line for libretro and one for each of your twinned servers. **Download from** a server copies all the codes it has for
the same game, its players' codes included; they list that server as their source, and each player still switches
them on in their game. **Download again** replaces them with its latest list.

## Play on a friend's server: federate your account

The game runs on your friend's machine, which streams it to you. It runs under **your account on their server**. Each
member of your GameFlex who wants to play there needs their own account over there.

**On your friend's server, signed in with your account there:**

1. In **My account › Federation**, open **Federate my account**. Under **The connection**, **Require my federation PIN
   to start games** is on: leave it on unless the device you will play from is yours alone. **This server can
   administer me** stays off unless you want to manage this server from the other one (see
   [Manage your server from another one](#manage-your-server-from-another-one)).
2. Press **Federate my account**, and confirm: your account shows a **6-digit code**, valid once for five minutes, with
   the server's address.

   ![Federate my account: the federation PIN and remote administration switches, then the button that shows the code](images/federation-federate-my-account.png)

**On your side** (your own GameFlex, or the [GameFlex FE](fe.md) app or page):

3. In **My account › Federation**, open **Add a federated account**. Type the **Server address**, your **Username**
   over there (yours here is already filled in: change it if it is another one) and the **6-digit code**, and press **Save**.

   ![Add a federated account: the server's address, your username there, the code](images/federation-add-account.png)

4. The account joins **My account › Federation › My federations**, as *their server: your account*. Another account
   of the same server is added the same way and gets its own entry, with its own consoles. Open an entry to see the
   server, whether its connection requires the PIN, and **Explore this server**: its consoles and games. While you
   explore it, its name shows under **GameFlex** at the top left, in place of **Main**, your own server; a green shield after it
   means that it answers, a red cross that it stopped. The gear opens its settings: **My account**
   there (your saves, your favorites and your usage data on it), its **Advanced settings** and **About**. **Switch server**,
   under your name in **My account**, goes from one server to another, and brings you back to yours.

5. Start one of their games with **Play**. If the connection requires your federation PIN, the launch screen opens
   locked, before anything starts: type the four digits, and the last one starts the game. A wrong PIN keeps it locked; the
   cross (or B) gives up without starting anything.

   ![Before the game: the launch screen, locked until the federation PIN is typed](images/federation-pin-ask.png)

When a game cannot start, its button says why instead of **Play**:

| The button says | Because | What to do |
|---|---|---|
| **Sign-in required** | You have no federated account on that server, or it was revoked. | Add one (step 3). |
| **Console disabled** | That server has switched the console off for everyone. | Wait for its owner to switch it back on. |
| **Restricted access** | Your account over there does not include that console. | Ask that server's administrator to add it to your account, in **Members**. |

The same words show on a game of your own server: **Console disabled** when you switched it off in **Advanced settings
› Consoles**, **Restricted access** when your account does not include it.

### My federation PIN

Four digits per account, drawn at random: **My account › Security › My federation PIN** shows them (hidden, the eye
reveals them) and changes them.

- **Required, it is typed before every game, with no exception.** The device never remembers it, and a right PIN opens
  nothing for the next game: your server checks it each time, never the device.
- **Never per console.** The choice is the connection's, for all its consoles. To play some consoles without a PIN and
  others with one, use two accounts: for example one account with the retro consoles whose connections do not require
  it, and another with the recent consoles whose connections do. Each account gets its consoles in **Members**, and
  becomes its own entry in **My federations**.
- **After five wrong PINs in a row, the connection waits 15 minutes** before a new game. Its page says until when;
  changing your federation PIN lifts the wait.
- The PIN and the switch change only from a session signed in with your password, never from a federated session:
  the device cannot remove what guards it.

### Who plays here with your account

**My account › Federation › My federations** lists, next to the accounts you play with elsewhere, the connections to
your account: each server or device that plays here with it, under the name it gives itself (its **Display name**
renames it), with the last time it was used. Open one to see its sessions and who uses it, turn **Require my federation
PIN to start games** and **This server can administer me** on or off (each is saved as soon as you flip it, and counts
from the next game or the next opening), or **Revoke the connection**: only that connection is cut, the others carry
on.

### Manage your server from another one

With an administrator account, you can manage your server from the server where you play with that account: its
members, consoles, Remote Play, federation, logs and settings. Your own account does it, so every change made from
there is yours. You allow it for each connection, and it is off by default:

1. **On your server**, turn on **This server can administer me**: when you create the code (**Federate my account**,
   step 1 above), or later on the page of the connection (**My account › Federation › My federations**, under **Remote
   uses**). It is greyed out for an account that is not an administrator.

   ![This server can administer me: the switch on the page of a connection to your account](images/federation-remote-admin-allow.png)

2. **On the other server**, explore yours with that federated account, then open the gear: **Advanced settings** opens
   your server's settings, its name under **GameFlex** at the top left. It is greyed out while the connection does not allow it. If the
   connection requires your federation PIN, the page opens locked, as before a game: type the four digits. They are asked
   at every opening.

   ![The advanced settings of your server, opened from another one](images/federation-remote-admin.png)

From there, you cannot change the account itself: its password, its connections, its federation PIN. Turning the
switch off, revoking the connection, or taking the administrator rights away from the account closes the session at
once. Five wrong PINs in a row make it wait 15 minutes, as for games.

The server can be a phone, the PC app or GameFlex OS too. Not available in this version: from the
[GameFlex FE](fe.md) app or page.

### Sign out of a federated account

Open its entry in **My federations**, then **Sign out**: the connection is revoked on that server, and the entry
leaves your list. To play there again, add it again with a new code. If that server does not answer, you are signed
out here anyway and the page tells you: revoke the connection from your account there.

## Stop sharing

- **Remove a twinned server:** open it in **Advanced settings › Federation › Federations** and choose **Remove the
  twinning**. Both servers stop sharing; what was already copied stays.
- **Cut off a paired device:** open it in **Federations** and choose **Revoke this access**.
- **Stop a friend playing on your server:** in **Advanced settings › People › Members**, open their account and turn
  on **Account suspended**, under **Suspension**. Their sessions and games stop, and they cannot sign in, here or from
  another server, until you turn it off; nothing is deleted. You can also take consoles off their account, or delete
  it.
- **Stop a device playing with your account:** revoke its connection in **My federations**.

## Share your network shares: external resources

Your server can also lend what sits on other machines: a NAS, a cloud drive, a small FTP server. Add them in
**Advanced settings › Server › Disk extension** (an administrator): **External resources**, **Add an external
resource**, then the kind:

| Kind | Address | Account |
|---|---|---|
| Samba (Windows share, NAS) | `smb://` + server + `/share`, port 445 by default | user and password, or anonymous (guest) |
| WebDAV (Nextcloud, ownCloud…) | `https://` or `http://` + server and path | user and password, or anonymous |
| kDrive (Infomaniak) | the number of the drive | an API token |
| FTP | `ftp://` + server, port 21 by default | user and password, or anonymous |
| SFTP | `sftp://` + server, port 22 by default | user and password, or anonymous |

**Folder** is where the library starts in that resource (the folder that holds `roms/`, `bios/`, `cores/`,
`patches/`, `params/`): empty for its root. A resource is laid out like a GameFlex library.

Once saved, the resource is read in the background, and its page shows what was found (*N games · last read …*),
or why it could not be reached. **Read again** reads it after you add or remove files; its page also changes its
address or account (an empty password keeps the saved one) and removes it. Passwords are stored encrypted on the
server and never shown again.

What the resources hold is added to what your server shares with its twinned servers and paired devices, behind your
library and your internal disks: a game you already have is not listed twice. Your server runs no game from a
resource, so for them these games stay out of the libraries: an administrator finds them in **Advanced settings ›
Consoles**, a console's **Games**, your server's source, to copy into their library; their BIOS files, emulators,
patches and settings are offered on each console's page. When the same game is on several resources, it is listed
once, and the game's page shows its **Sources**, the recommended one first (the one that answers, then the fittest for
its size, then the fastest); another one can be chosen before downloading.

## The phone, the desktop app and GameFlex OS

The phone app, the desktop app and GameFlex OS federate like a server. They share their own games and Remote Play
consoles with a 6-digit code: the one of their **Federate my content**, and, for each of their accounts, the one of
**Federate my account**, with the same federation PIN. Their Remote Play consoles are open to anyone with a valid
account on them, as on a server; the games that run on the phone itself are started by its owner only. They twin with
another server in both directions, and each of their accounts adds its own federated accounts (**My account ›
Federation › Add a federated account**) and plays with them.

**Not available yet:** administering the phone app, the desktop app or GameFlex OS from another server (**This server
can administer me**).

## If something goes wrong

| What you see | What to check |
|---|---|
| *This address did not answer* | The URL, and that their server is reachable from yours (HTTPS proxy, firewall). |
| *The other server runs a GameFlex version too old to federate* | Update GameFlex on that server (`./launch.sh update`), then show a new code there. |
| *The other server runs a newer GameFlex version* | Update your GameFlex (`./launch.sh update`), then try again with a new code. |
| A server of your lists is crossed out, and opening it says *… runs a GameFlex version too old* or *… a newer GameFlex version* | One of the two was updated since you federated: update the other one. Its games come back by themselves once both are up to date. |
| *This server is not waiting for a code* | Its code is not shown any more, or its five minutes are over: show a new one there, in **Advanced settings › Federation › Federate my content**, then type it. |
| *Your account is not waiting for a code on …* | On that server, signed in with that account, open **My account › Federation › Federate my account**, then type the new code. |
| *This server is waiting for an account's code, not a server's* | The code you typed comes from **Federate my account**, which connects an account. To join that server, show a code of **Advanced settings › Federation › Federate my content** there. |
| *… is waiting for a server's code, not your account's* | The code you typed comes from **Federate my content**, which twins two servers. For your account, show a code of **My account › Federation › Federate my account** there. |
| *Code refused* | The code was mistyped, already used or expired: a new one is needed. |
| *That is not the right PIN* | Type the four digits of **My account › Security › My federation PIN**, on the server of that account. |
| *Five wrong PINs in a row* | The connection waits 15 minutes. Changing your federation PIN, on that server, lifts the wait. |
| **Sign-in required** on a game you played before | The connection was revoked over there, or the account was suspended: add the account again with a new code. |
| A game is listed but unavailable there | Your account on their server has no access to this console: they can grant it in **Members**. |
| A download into the library waits | Games download one at a time: it waits its turn in the queue, shown in **Live**. |
| A download says the file already exists | You already have one: delete yours first to take theirs. |
| *Connection lost, trying again* on a download | Their server or the network stopped answering. Nothing is lost: the copy resumes by itself. |
| *The copy stopped: the other server no longer answers* | Five minutes went by without news. Start the same download again once their server is back: it picks up where it was, and the game's line says how much is already there. |
| *There is not enough space on the disk* | The disk of your library is too full for what is left of the game. Free some space, then start the download again. |
