# Share with friends: federation

**Goal:** connect your GameFlex server with a friend's, so that each of you sees the other's
games, BIOS files, emulators, patches and emulator settings, copies what they need, and can play
on the other's server.

## How it works

- **Access goes through a token**, a long key created for one person or one server. A token
  opens **only the catalog**: games, BIOS files, emulators, patches, emulator settings, and, if you
  choose, your Remote Play consoles. It opens no game session, no save and no administration.
- **Your server turns on pairing mode, not a token.** In pairing mode, your server shows a **6-digit
  code**, valid **once** for **5 minutes**. Your friend types your server's address and that code on
  their side, and their server exchanges it with yours for the token: the token itself never goes
  through a messaging app. Each side takes the name the other server gives itself. An invitation (a
  link, also shown as a QR code, valid once for 12 hours) or the address and the token remain as
  **Other ways**.
- **Each side decides.** Your friend sees your catalog once you give them a token; you see theirs
  once they give you one. You can revoke a token at any time.
- **Nothing is replaced.** What you copy from a friend lands in your own library, and never over a
  file you already have.
- **Each administrator answers for what they share** and for what they take. See the
  [disclaimer](../DISCLAIMER.md).

## Federated servers and federated accounts

Two words come back on every federation page of GameFlex. They are not the same thing, and playing on
a friend's server takes both.

- **A federated server** is another GameFlex that an **administrator** connects to yours, in
  **Settings › Federation**. Either they add your friend's server here (**Start sharing › Join another
  GameFlex server**, with the address and the code your friend's server shows in pairing mode), or
  they give access to your own server (**Start sharing › Deliver a new access to this server**). A federated
  server's games, BIOS files and emulators can then be **seen and downloaded** from here. Each
  administrator decides what their server opens, and can revoke it at any time.
- **A federated account** is **your own account on a federated server**: an account your friend
  created for you on their GameFlex, with the consoles you may play. You sign in with it **once**, in
  **Settings › Profile › Federation › Sign in to a federated server**; it stays with your account
  here, on all your devices. It is what lets you **play** on that server. Each member signs in with
  their own account: an administrator does not do it for them.

**To play a game on a federated server, two accesses are needed:**

1. **The server opens the console to the federation**: its games of that console show on your side,
   because its administrator gave your server access.
2. **Your federated account allows that console**: you signed in with a valid connection of your account
   over there, and that account has the console (in **Settings › Members**, on their side).

If one of the two is missing, the game can be seen and downloaded, but not played there: every
console of a federated server needs your federated account.

**Settings › Federation** belongs to the administrator and only creates the connection between
servers; **Settings › Profile › Federation** belongs to each user, for the connections to their own
account and their federated accounts.

**Before you start:**

- You are an administrator of your GameFlex.
- Your friend's server can be reached from yours: on the same network, or on the Internet behind
  an HTTPS proxy. To play on their server, the device you play on reaches it too, like any player
  away from home (see [Play away from home](remote-access.md)).

## Give a friend access to your server

1. Open GameFlex through the address your friend will use to reach it (its public HTTPS address,
   see [Play away from home](remote-access.md)): the **Server address** GameFlex shows next to the code is the address
   you opened. Then, in **Settings › Federation › Start sharing**, open **Deliver a new access to this server**.
2. Three switches, all off by default:
   - under **Remote rights**, **Remote administration** lets one of your administrators who comes through this access
     manage your server from theirs (see [Manage your server from another one](#manage-your-server-from-another-one));
   - under **Remote uses**, **Metadata providers** lets their searches for game sheets use your metadata provider
     accounts (their searches count in your quota), and **May relay me to its devices** lets their server show your
     games to its own devices (see [Relay a friend's server to your devices](#relay-a-friends-server-to-your-devices)).
3. Press **Turn on pairing mode**, and confirm. Your server shows a **6-digit code**, the time left, and its **Server
   address**: your friend types both on their side (see [Add a friend's server](#add-a-friends-server)). The code works
   once, for five minutes; meanwhile your server shows itself to the devices of your local network. **Cancel the code**
   turns pairing mode off.

   ![Deliver a new access to this server: its remote rights, then Turn on pairing mode](images/federation-token-create.png)

Once used, the code becomes one of the **Delivered accesses**, under the name your friend's server gives itself (its
**Settings › Server configuration › Identity**). To call it something else, open the access and its **Display name**.

**Other ways**, below pairing mode, for a friend who cannot type a code within five minutes:

- **By QR code:** give the access a name you will recognize in **Who is it for?** (such as *Marc's server*), set its
  remote rights, and press **Create the invitation**. GameFlex shows a **QR code** and its **Invitation link**: send it
  in a private message (**Download the QR** and send the image, **Share**, or copy the link). It works once, within 12
  hours. Until it is used, it waits under **Settings › Federation › More › Pending shares**, where you can revoke it.

  ![The invitation: its QR code, how long it is valid, its link, Download the QR and Share](images/federation-invitation.png)

- **By token:** the same, then **Create the token**. GameFlex shows a **Server address** and an **Access token**: send
  both, in a private message. The token is shown only once: if it is lost, revoke it and create another.

### Choose the consoles of an access

A new access lets its players launch every console, as long as their own account allows it. To
restrict it, open the access in **Settings › Federation › Delivered accesses**, then **Console
access**: one switch for all the retro consoles, one for each recent console and one for each
Remote Play console, saved as soon as you flip it. Your games and your Remote Play consoles stay
visible to that server; only launching them changes.

To switch a console off for everyone at once, members of your server included, open **Settings ›
Consoles**, the console, and turn off **Console enabled**. It is useful when your computer needs its
graphics card for something else: the PlayStation 5 can go off while the retro consoles and Remote
Play, which uses your real console, stay on.

### Manage your server from another one

Your own devices join your server like a friend's server would: your phone, your tablet, your TV. With **Remote
administration** on the access of a device, you manage your server from that device's GameFlex:

1. On your server, in **Settings › Federation › Delivered accesses**, open the access of the device and turn on
   **Remote administration** (under **Remote rights**). Leave it off on a device that other people use, such as a TV.
2. On the device, your administrator account must be signed in at your server (**Settings › Profile › Federation ›
   Sign in to a federated server**).
3. On the device, open **Settings › Federation › Joined servers** and your server: the section **Shared with you as an
   admin** opens its **Members**, **Federation**, **Consoles**, **Remote Play**, **Logs** and **Rescan everything**.
   Their title carries the server's name, in orange: what you change there changes on your server.

Your server writes each change made this way in its log, with the access it came through. Turning **Remote
administration** off brings the sessions of that access back to playing at once. It is never changed from a remote
page.

### Relay a friend's server to your devices

A server you joined can reach your own devices through your server: your phone sees your friend's games without
joining your friend's server itself. Both sides agree:

1. **Your friend allows it.** On their server, in **Settings › Federation › Delivered accesses**, they open the access
   they gave you and turn on **May relay me to its devices** (under **Remote uses**). It is off by default.
2. **You choose what each of your devices sees.** On your server, open the access you gave your device: **Relay
   federated servers** lists your joined servers, and you turn on the ones to relay. A server that does not allow it is greyed
   out.

On the device, the relayed server appears among the sources of each console, and its games show where they come from
followed by a relay icon (the name of the relaying server when you point at it). Its games, BIOS files, emulators and
patches can be seen and downloaded through your server, which never gives your friend's address or token away. To play
them on your friend's machine, or to reach their PlayStation, the device joins their server directly, with its own
account there. A relayed server is never relayed further.

## Add a friend's server

1. Ask your friend to turn on pairing mode (the steps above, on their side).
2. In **Settings › Federation › Start sharing**, open **Join another GameFlex server**. The servers of your local network
   in pairing mode are listed first: choose theirs, and its address is filled in. Otherwise, type the **Server
   address** their screen shows.
3. Type the **Pairing code**, and press **Save**. Your server exchanges the code with theirs for a token, and checks it
   right away: their server joins the list under the name it gives itself, with its processor, memory and graphics
   card. On its page, **Display name** renames it for you.

   ![Join another GameFlex server: the servers in pairing mode, then the address and the code](images/federation-add-server.png)

If they sent you an invitation or a token instead, use **Other ways**: **By QR code** (paste the **Invitation link**,
or choose the image of the QR: GameFlex reads it), or **By token** (the address and the token).

The page of their server, in **Settings › Federation › Joined servers**, shows what it announced when
it was last read: its version, its machine, and what it shares with you.

Opened in a browser (by a phone camera, for example), an invitation link shows a page that says
where to paste it. Opening it uses nothing up.

## Use their catalog

**Their games.** Their games show in the library of each console, next to yours, with their
server's name. Each one can be:

- **copied to your server:** in **Settings › Consoles**, open the console, then **Games**, their
  server, and the game; press **Download into the library**. It lands in your `roms/<console>/`,
  with its sheet, and plays here like your own games. Games asked for one after the other **wait in
  a queue** and download one at a time: each shows its place, the one downloading its progress, and
  **Live** lists them all. **Remove from the queue** or **Cancel** stops one. The server keeps the
  queue: you can close the page;
- **its sheet alone copied to your server:** on the same page, **Download the metadata into the
  library** copies its texts and images into your metadata, without the game. The game, downloaded
  later, finds it;
- **played on their server**, which streams it to you: see
  [Play on a friend's server](#play-on-a-friends-server).

**Their emulators, BIOS files, patches and settings.** In **Settings › Consoles**, a console's
emulators, BIOS files and games' patches offer their server as a source to download from. Their
emulator settings show as presets in your settings form (see
[Emulator settings](emulator-settings.md)).

**Their cheat codes.** On the cheat codes page of one of your retro games (**Settings › Consoles**,
the console, **Games**, the game, **Cheat codes**), and in its preset and the cheats panel of a
game, **Download** has a line for libretro and one for each of your federated servers.
**Download from** a server copies all the codes it has for the same game, its players' codes
included; they list that server as their source, and each player still switches them on in their
game. **Download again** replaces them with its latest list.

**The phone app** adds a server the same way, and installs the recent consoles' emulators from it
(see [GameFlex on Android](android.md)). It also shares its own games and Remote Play consoles like
a server: its **Delivered accesses**, its invitations and its pairing code work the same way, and its
discovery mode announces it on the local network. Its Remote Play consoles are open to anyone with a
valid account on the phone, as on a server; the games that run on the phone itself are started by its
owner only.

## Play on a friend's server

The game runs on your friend's machine, which streams it to you. It runs under **your account on
their server** — your federated account: you need one there, and a connection to it. You sign in
with it once per server; each member of your GameFlex who wants to play there needs their own account
over there (see [Federated servers and federated accounts](#federated-servers-and-federated-accounts)).

**On your friend's side:**

1. In **Settings › Members**, they create an account for you, with the consoles you may play.

**On your side:**

2. Sign in on your friend's GameFlex page with that account. In **Settings › Profile › Federation › Allow a remote
   connection**, open **Deliver a new federated connection**, choose its **Duration** (from 2 hours to 1 year, or
   **Until sign-out**), press **Turn on pairing mode** and confirm: your account shows a 6-digit code, valid once for
   five minutes, with the server's address. **Other ways** offers a QR code or a token instead, each valid once.

   ![Settings › Profile › Federation › Deliver a new federated connection, on the friend's server](images/federation-my-token.png)

3. Back on your own GameFlex, in **Settings › Profile › Federation › Sign in to a federated server**, open their
   server (its line says **sign in**). Its address is already there: type the code and press **Use this code**, or
   use the QR code or the token under **Other ways**. The same form shows in the settings of one of their games, when
   you have not signed in yet.

4. The page now says which account you play under over there. Start one of their games with
   **Play**.

When a game cannot start, its button says why instead of **Play**:

| The button says | Because | What to do |
|---|---|---|
| **Sign-in required** | You are not signed in at that server yet. | Press it: it opens the page where you sign in. |
| **Console disabled** | That server has switched the console off for everyone. | Wait for its owner to switch it back on. |
| **Federation disabled** | The access that server gave yours does not include that console. | Ask its owner to add it to your access. |
| **Restricted access** | Your account does not include that console. | Ask the server's administrator to add it to your account. |

The same words show on a game of your own server: **Console disabled** when you switched it off in
**Settings › Consoles**, **Restricted access** when your account does not include it.

The game starts on their server and plays in your page, like any other game.

Your connection there stays with your account here, on all your devices: every game of that server now starts with
**Play**, and its line in **Sign in to a federated server** says **connected** with the last time you used it. To play
there under another account, open that server's page and press **Sign out** (under **Danger**): the connection is
revoked on that server, so it no longer works anywhere. If that server does not answer, you are signed out here anyway
and the page tells you: delete the connection from your account there.

**Who plays here with your account:** **Settings › Profile › Federation › Allow a remote connection** lists the
connections created to your account, each under the name of the server or device that typed the code (its **Display
name** renames it), with the last time it was used; an expired one says so in red. Open one to
see its expiry (or **Until sign-out**: it lasts until the device signs out, or until you revoke it), its sessions and
who uses it — the name the server or device gives itself, the account that signed in
with it, the address it came from, and **From your current network** for a connection that came from where you are
reading the page (unlike the rest, the caller cannot make that up). There you can **Extend** it, copy its link and
token, and under **Danger** **Regenerate the token** or **Revoke the connection**: only that connection is cut, the
others carry on. Invitations nobody has used yet wait under **More › Pending connections**, where they can be revoked.

## What you should see

- Their server appears in **Settings › Federation › Joined servers**, and in **Settings › Profile ›
  Federation › Sign in to a federated server**.
- Their games show under their console, with their server's name.

GameFlex keeps a copy of their list, and fetches it again when their list changes.

## Stop sharing

- **Cut off a friend:** in **Settings › Federation › Delivered accesses**, open their access and
  choose **Revoke this access**. Their server immediately loses access to yours. An invitation not
  used yet is revoked the same way, under **Settings › Federation › More › Pending shares**.
- **Stop a friend playing on your server:** in **Settings › Members**, open their account and turn on **Account
  suspended**, under **Suspension**. Their sessions and games stop, they cannot sign in, here or from another server,
  until you turn it off, and nothing is deleted. You can also turn off its consoles in **Console access**, or delete the
  account. Their connections stay theirs: they extend, regenerate and revoke them themselves.
- **Remove a friend's server:** open it in **Settings › Federation › Joined servers** and choose
  **Remove this server**. What you copied from it stays in your library.

## Share your network shares: external resources

Your server can also lend what sits on other machines: a NAS, a cloud drive, a small FTP server. Add them in
**Settings › Resources** (an administrator): **More › Add an external resource**, then the kind:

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

What the resources hold is added to what your server lends to the servers and devices you gave an access to, behind
your library and your internal disks: a game you already have is not listed twice. Your server runs no game from a
resource, so for them these games show only in the catalog (**Settings › Games**), to copy into their library; their
BIOS files, emulators, patches and settings are offered on each console's page. When the same game is on several
resources, it is listed once, and the game's page shows its **Sources**, the recommended one first (the one that
answers, then the fittest for its size, then the fastest); another one can be chosen before downloading.

## If something goes wrong

| What you see | What to check |
|---|---|
| *This address did not answer* | The URL, and that their server is reachable from yours (HTTPS proxy, firewall). |
| *This server is not in pairing mode* | Pairing mode is off over there, or its five minutes are over: turn it on again on their server, then type the new code. |
| *Code refused* | The code was mistyped, already used or expired: turn on pairing mode again for a new one. |
| Their server refuses your token | The token was revoked or mistyped: ask for a new one. |
| *This invitation was already used, has expired or was revoked* | Ask for a new one: an invitation works once, within 12 hours. |
| *This invitation goes elsewhere* | A server invitation goes in **Join another GameFlex server**, an account one in **Settings › Profile › Federation › Sign in to a federated server**. It was not used up: paste it in the right place. |
| *No QR could be read in this image* | Choose a sharper image, or paste the link instead. |
| *Too many refused invitations* | Wait a few minutes, then try again. |
| **Play at <their server>** refuses your connection | It expired, or was regenerated or revoked: on their GameFlex, extend it or copy its new token in **Settings › Profile › Federation › Allow a remote connection**, or create a new connection. |
| A game is listed but unavailable there | Your account on their server has no access to this console (*Not on your account* on the server's page): they can grant it in **Settings › Members**. |
| A download into the library waits | Games download one at a time: it waits its turn in the queue, shown in **Live**. |
| A download says the file already exists | You already have one: delete yours first to take theirs. |
