# Changelog

All notable changes to GameFlex are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [1.0.0] - 2026-12-31

**This version, in short:**

- a new interface, the same on a phone, a computer and a TV, and a game menu that keeps the game in view;
- federation set up with a 6-digit code: play on a friend's server with your own account there, or twin two servers;
- a first launch that shows the way, on a server, a PC, a phone or GameFlex OS;
- PC games installed from any screen, in one or several steps;
- on every console, the on-screen controller has its buttons, and A is A whatever your controller;
- saves that survive a full disk or a power cut, and retro games that run locked in.

**Updating from 0.24 or earlier: set up federation again.** Twins and federated accounts are not kept (see *Removed* below). Everything else is: accounts, settings, saves,
controllers and library.

### Added

- **Give GameFlex the look you like.** **My account › Preferences › Appearance** changes the font, the colours (monochrome is one of them), the
  spacing, the slope of the bands and the shape of titles and buttons, or shows the settings as big titles instead of bands. Everything changes as
  you press. It is kept with your account: each player has their own, on every device.
- **A new server shows how to start.** With no game yet, the first page gives the three steps to an administrator: install an
  emulator, add a game, play. **Add a game** gives the folder on the machine that runs GameFlex and the one of each console, and
  GameFlex creates them all. It also leads to the games you already keep elsewhere: a disk, a network share, another GameFlex server. A
  member reads who can add games.
- **Install the emulator and play, in one go.** When a game's emulator is missing, the launch screen used to lead to its settings
  page. An administrator now presses one button: it comes down from its official source, and the game starts. A missing BIOS leads to the
  page that names the files, with the folder to put them in.
- **A game you copy shows up by itself.** Copied, renamed or removed in the library folder or on another disk, a game follows in
  GameFlex a few seconds later, in the pages already open too, and so do BIOS files, emulators and patches. A game being copied waits
  for the end of its copy. **Rescan everything** stays for a network share that another machine writes to. See
  [Organize your library](docs/library.md#4-check-that-they-show-up).
- **Usage data.** **My account › My usage data** shows your play time, your sessions, the games and consoles you played and the data received, between two days chosen on a calendar (or since the beginning), with each session's start and end. The games you joined, and those you only watched, have their own count. A game played on a federated server counts there, and the page reads it with your account there. Administrators see the whole server and each member in **Advanced settings › People › Usage data**, and a member's page leads to theirs; both can be erased. They also choose what the server keeps (games played, joined, watched, data received): what is off is not written. It all lives in its own database, `usage.db`, apart from the accounts. Games count from this version on. See [Organize your library](docs/library.md#see-how-much-you-play).
- **A mouse on the screen to install PC games.** While you install a PC game from a phone or a tablet, or in Steam opened from the settings, the virtual controller is
  a mouse: a stick on the left moves the pointer, two buttons on the right click. **Mouse mode**, under **Controllers** in the game menu, turns it on or off in any
  PC or Steam game, and **My account › Preferences › Gamepads** arranges it. A touch on the picture still clicks right there. See
  [Controllers](docs/controllers.md#a-real-controller).
- **Type in a PC game's window.** An installer asks where to put a game, a launcher asks for a name: touch the field and your phone's keyboard opens, the picture moving
  up so that you see what you write. With a controller, a click in the field opens GameFlex's keyboard. On a computer, just type: the letters are now the ones on
  your keys, whatever your keyboard, accents included.
- **Install a PC game in several steps.** Some games need more than their setup program: a component first, an update or an expansion after. In **Games to
  install**, turn on **Install in several steps** and choose what to run, in order, among the programs and scripts of the game's folder or disc image
  (`.exe`, `.msi`, `.bat`, `.cmd`). GameFlex runs them one after the other, says which one is running, then starts the game. When a program is done and
  nothing follows, **Session** in the game menu goes to the next step. Your steps are kept for the next time. See [Consoles](docs/consoles.md#recent-consoles).
- **A protected PlayStation game says what it is missing.** Without its `.sbi` file, some European games stayed on "The game is loading" without a word; the launch screen now tells you.
- **Update the retro emulators.** An emulator stayed at the version of the day it was installed, and nothing said that a newer one existed.
  **Advanced settings › Consoles › Retrogaming › Update all** now says how many have one and takes them all; **Update**, under an emulator, takes
  only that one. The version you had stays aside: **Go back to the previous version** brings it back when a game runs worse. Nothing updates by
  itself. On a server, on a PC and on a phone. See [Organize your library](docs/library.md#3-get-the-emulators).
- **A recent console that is not on your server says how to install it.** Its games asked for a BIOS file, then an emulator, and only
  then said that the console was not installed. They now say it first, and an administrator is shown the command to run.
- **Lists open with a controller.** On a list (a language, a console, an emulator), A did nothing: only left and right changed it. On
  GameFlex OS, even the mouse could not open one. A, or **Enter** on a keyboard, now unfolds its choices, with a search when there are
  many. See [Controllers](docs/controllers.md#a-real-controller).
- **My saves shows what your retro games save themselves.** The save on a cartridge or a memory card had no page: it could not be set aside
  before a risky moment, nor sent to another server. It now sits above the game's slots, with the same backup, copy, restore and delete.
  A memory card that is still empty no longer counts as a save, on the game's page either: a PlayStation game you had only started once
  offered **Continue**. See [Storage](docs/storage.md#my-saves).
- **The PC app and GameFlex OS say what the machine can do.** On their home screen, **About › This device** gives its processor, memory and
  graphics card, and whether it can run the recent consoles; **How it works** explains the folders, the first install and federated servers. See
  [GameFlex on a Linux PC](docs/appimage.md#the-home-screen).
- **GameFlex FE has a home screen too.** It still opens on your library; **My account › Preferences › App home** shows its version, updates it
  (that page left the preferences for it) and describes the device.
- **An installed PC game moves to another disk.** Its page (**Advanced settings › Consoles › PC and Steam › Installed games**) has a
  **Game location**: choose the disk, then **Move**. The game keeps its saves and its settings, does not start until the copy is done, and
  stays where it was if you cancel. See [Consoles](docs/consoles.md#recent-consoles).

### Changed

- **A new interface, in bands.** **My account**, **Advanced settings** and **About** are behind the gear, at the top right, as bands of
  colour: open one, its pages are there, and a page keeps the band it came from. The side panels are gone, and a
  question now comes from the bottom of the screen. The screens of the consoles and the games stay as they were. With a controller,
  **Select** opens the settings and brings you back, **Start** leads to **Live**. See [Controllers](docs/controllers.md#a-real-controller).
- **The menu of a game is a row of icons at the bottom of the screen**: the session, the controllers, the stream, the sound, and the one
  that leaves the game or turns the console off. It is the same on a phone held upright or sideways, on a computer and on a TV, and the
  game stays in view. What another player asks you is a band at the top of the game, answered without opening the menu. See
  [Controllers](docs/controllers.md#the-game-menu).
- **Federation, set up with a 6-digit code.** Twinning two servers (**Federate my content**, for administrators) and playing on a friend's server with your own account there (**Federate my account**, for every user) are now two separate things. Each is set up with a 6-digit code that works once, for 5 minutes, typed with the server's address: no more one-time passwords, durations or invitation links. Each federated account is its own entry, shown under its display name, and a connection can ask for **My federation PIN** before every game. The Android app, the PC app and GameFlex OS do all of it too, twinning in both directions. See [Share with friends: federation](docs/federation.md).
- **Federation needs both servers up to date.** Twinning two servers or adding a federated account now needs both to be up to date. An older server is refused before it sees the code, and the page says which of the two to update. A server updated later on one side only is marked with a cross in your lists, and opening it says the same; its games come back once both are up to date. See [Share with friends: federation](docs/federation.md#if-something-goes-wrong).
- **Manage your server from another one, with your own account.** In **Federate my account**, **This server can administer me** (off by default, for administrator accounts) lets you manage your server from the server that uses the connection: members, consoles, federation, logs, all under your own account, so every change is yours. It also changes later on the page of the connection, and your federation PIN is asked at every opening when the connection requires it. A federated account no longer does it without that switch. See [Share with friends: federation](docs/federation.md#manage-your-server-from-another-one).
- **Join the games in progress on a friend's server.** **Live**, on a server you explore, shows its games under your account there: **Join** while a controller is free, **Watch** otherwise or if you prefer. A server that no longer accepts your connection now says **Sign-in required** and leads to your account there, and one that does not answer says so, instead of looking like nobody is playing; its games come back on their own once it answers.
- **One home screen for every device.** The Android app now opens on the same home screen as the PC app and GameFlex OS, with what a phone can
  do: it follows a controller, shows a plugged-in disk by itself, and still works while the server is stopped. The app no longer freezes for a
  moment while its server starts. It needs an Android System WebView from late 2020 or newer; on an older one, a small window starts the server and
  updates the app. See [GameFlex on Android](docs/android.md#the-home-screen).
- **A is A, on every console.** An Xbox controller has its A at the bottom, a Nintendo one on the right, and GameFlex read them all by
  place: A did B on a Super Nintendo with an Xbox controller, or on a Switch with a Nintendo one. In a game, each letter now does the
  console's, on PC and Steam too; the other consoles, and PlayStation controllers, keep the buttons' places. It replaces **Swap A/B and
  X/Y**, which reversed the controller everywhere at once, the pages of GameFlex included: there, the bottom button always confirms. A
  controller that says it is another model shows where its A is. The rows of **My account › Preferences › Gamepads** now show what each
  button does, and buttons you set yourself are kept. See [Controllers](docs/controllers.md#a-real-controller).
- **The Android apps fill the whole screen.** GameFlex MB and GameFlex FE left a black strip next to the camera; the picture and the colours now go
  up to the edges, and the texts stay clear of the camera. In a game held upright, the picture starts just below it.
- **Leave a game with Home, it goes on in a small window.** In GameFlex MB, only a game running on the phone did; a game from a server now does too, and
  so does GameFlex FE. The window shows the game alone; touch it to come back. In Chrome, put the game in full screen first. See
  [GameFlex on Android](docs/android.md#play-on-the-phone).
- **Mouse mode with a controller: the left stick and the usual buttons.** In a PC or Steam game, the left stick now moves the mouse (it was the right one), the
  bottom button left-clicks and the top one right-clicks (they were R3 and L3), the right button and Select are Escape, and Start is Enter. The right
  stick scrolls and the D-pad sends the arrow keys. The other buttons stay with the game. See [Controllers](docs/controllers.md#a-real-controller).
- **What you unfold has an outline**, so you can see where it ends and where the next line starts.
- **The update of a PC game can be a script.** Its `updates` folder only took `.exe` files; it now takes `.msi`, `.bat` and `.cmd` files too.
- **The on-screen buttons of a game have the sound.** At the bottom right of a game played by touch: rewind and fast forward on a retro
  console, full screen, the on-screen controller, the sound and the light stats, your microphone too when someone can hear you. The touchpad of
  a PS4 or a PS5 is in the game menu, under **Controllers**, and the phone's temperature and battery end the light stats. All the measures at once
  are a single column on the left, one per line, and the on-screen controller works under them.
- **A row opens where it is.** In a list (members, saves, disks, federated servers…), what you can do with an item unfolds under it, without
  leaving the list.
- **Every line reads the same way.** Its title, its value under it in colour, then what it is for; the right edge only has an icon that says what
  the line does.
- **A setting has to be opened to be changed.** A choice, a switch, a set of boxes, a number or a slider is folded on its line, and an icon says
  which it is. Press it, and it opens where it is, each choice with its explanation. A thumb scrolling the page no longer changes a setting by
  accident.
- **An update shows how far it is, and can be cancelled.** In the Android app, GameFlex FE, the PC app and GameFlex OS, the bottom of the screen gives the
  version, what has come down and the time left. Close it and the download goes on, on the **Update** line; reload the page and it is found again; **Cancel**
  stops it and keeps the version you have. A download that is cut can be tried again from there.
- **What saves by itself gives you two seconds to change your mind.** Each switch, choice or slider was sent on its own, with a message each time. A
  countdown at the bottom of the screen now says how many changes will be saved and in how many milliseconds, starts again when you change something else,
  anywhere on the page, and **Cancel** (**X** on a controller) puts them all back. You can keep going while it runs, and leaving the page saves at once. Under **My account ›
  Preferences**, **Application** and **Appearance** still act immediately.
- **You can tell what saves by itself.** A small lightning mark follows the name of a setting that is kept without a button. In a
  form with a button, nothing is saved before you press it, switches and choices included. A line that asks a question before acting ends
  with a question mark, and one that deletes something with a bin.
- **Saves are pictures to slide through.** Each slot shows its picture, how long you had played and when you saved. The games in progress, your
  latest games and your favorites are there the same way. In **My saves** and **My usage data**, each game has its cover.
- **Your play time is a chart.** Three big numbers, your time day by day, week by week or month by month, and the share of each console. The
  same numbers can be read as a table.
- **A game starts without an intro.** The three seconds of the GameFlex logo before every game are gone. While a game gets ready, its own
  picture lights up band by band, one for each step.
- **A code has a cell for each digit**, whether you read it or type it, and the last digit sends it.
- **Games copied from a twinned server resume, and take half the room.** A game was packed into an archive to travel, then unpacked: a PS5 game took twice its size on your disk, and any cut lost everything. It now comes down file by file, straight to its place, each file checked on arrival. A cut resumes where it was, by itself or when you start the same download again, even after a restart; the game's line says how much is already there, and **Delete what was downloaded** frees that room. The Android app, the PC app and GameFlex OS copy the same way, and now lend games stored as folders too; so do games copied from your own network shares. See [Share with friends: federation](docs/federation.md#use-their-catalog).
- **Search for a game on all your servers, or only some.** The search (the magnifier at the top) now looks on your own server and on every server of your federated accounts at once, and shows each server's games as soon as it answers. Its filters choose the servers and the consoles to search, before you type, and your browser remembers them. Each game shows its cover. The same search, on **Settings**, finds a page by its name, and a console's by its own (PS5, PlayStation). The Android app, the PC app and GameFlex OS search the same way. See [Organize your library](docs/library.md#find-a-game).
- **The settings are three lists.** **My account** is yours: your profile, your saves, favorites and usage data, your security, this device's preferences (controllers, application) and the federation of your account. **Advanced settings**, for administrators, is the server: its consoles, its federation, its members and usage data, its settings and disks, then its plug-ins, logs and cache; in the Android app, the PC app and GameFlex OS, **App home**, the screen that starts and sets up this machine's server, moved there. **About** says what this server runs, and has its downloads. The guides give the new paths.
- **The settings follow the server you explore.** Its name shows under **GameFlex** at the top left, and the gear opens its lists: **My account** is your account there, with your saves, your favorites and your usage data on it; the home screen lists those favorites, and adding one of its games to your favorites keeps it there. **Advanced settings** is its remote administration, and **About** what it says about itself. **Switch server**, under your name in **My account**, goes from one server to another, and brings you home. See [Share with friends: federation](docs/federation.md#play-on-a-friends-server-federate-your-account).
- **No Google Cast in the PC app and GameFlex OS.** Their window has no cast sender: **Send to the TV** and **Advanced settings › Optional › Plug-ins › Google Cast** are gone there. Chrome and the Android app keep them.
- **Each server chooses its stream resolutions, console by console.** **Advanced settings › Consoles**, a console, **Availability and games** has **Stream resolutions**, from 360p to 4K (2160p). By default a console offers 540p to 1440p, as before; 360p and 4K are there to turn on. The stream settings of a game only offer what its server allows for its console, a federated server's games included, and a choice your browser kept that the server no longer offers plays at the nearest smaller size. Remote Play keeps 540p to 1080p. See [Controllers](docs/controllers.md#picture-quality).
- **Edit the layout shows the on-screen controller exactly where a game does.** It was drawn in a frame of the page, narrower than the screen, so a button placed there landed somewhere else in a game. It is now at the bottom of the screen, from edge to edge, with its settings above it; in landscape it takes the whole screen, and the menu button in the corner opens the settings. See [Controllers](docs/controllers.md#the-on-screen-controller).
- **Retro games start at the console's resolution.** **Console's resolution**, the new first choice of a retro console, streams the picture at the size the console draws it (doubled when it is small), without raising the emulator's internal resolution. It is the default for retro games; a resolution your browser already kept for a console stays yours.
- **Consoles without games are hidden by default.** **My account › Preferences › Application › Show consoles with no games** starts off; a device where you already set it keeps your choice.
- **Steam games have their pictures.** A Steam game only had its name. Its sheet now shows the cover, the background and the logo Steam keeps for it, and its release date, publisher and genres when IGDB is set up; like any other game, an administrator can correct them. See [Consoles](docs/consoles.md#steam).
- **Ask for the controller from the game menu.** When every controller of a game is held by one other player (a Remote Play game has only one), **Ask for the controller**, under **Controllers**, asks them, as their line in **Players** does. With several players, it points to **Players**.
- **A game your browser downloads resumes after a cut.** Its link worked only once: a game cut near the end failed, or started over. A game made of a
  single file now picks up where it was, for a day, whether it comes from your server, a federated one or a network share. A game stored as a folder
  still arrives as an archive, from the Android app and the PC app too, and an archive that breaks on the way fails instead of passing for whole. See
  [Organize your library](docs/library.md#download-a-game).
- **The search puts the game you mean first.** Accents, punctuation and the order of the words no longer matter, a number is found in
  digits or in Roman numerals ("final fantasy 7"), and so are initials ("ff7", "gta 5"). The games as they were released come before
  hacks, demos and damaged copies: in a large library, "mario" used to stop before any Super Mario. On a computer, the letters you type go
  straight to its field, and every list of the settings now searches the same way. See
  [Organize your library](docs/library.md#find-a-game).
- **The graphics card of the games is chosen by its name.** **Advanced settings › Server › Settings › Identity** asked for its PCI
  address; it now lists the cards of the machine.
- **A game this device cannot run says so.** Its **Play** button was greyed out without a word; it now reads **Not on this device**, or
  **Restricted access** for a member of a phone or a PC, where only its administrator plays.
- **Big numbers are easier to read**: a console with 10,783 games said 10783.
- **The free space is shown.** Under the server's folder in **Advanced settings › Server › Settings**, and under each disk in **Advanced
  settings › Server › Disk extension**.
- **On the virtual Xbox controller, LT and RT are above LB and RB**, as on a real one. Each button still does what it says, and a layout you
  saved keeps its places.
- **Each player chooses the virtual controller of a PC or Steam game.** PlayStation 5, the new default, Xbox or Nintendo Switch: **Layout**, in
  the game's **Preset**, is kept in your browser for this game, on a friend's server too. The game itself still sees an Xbox controller, and
  shows its buttons: ✕ is A, ○ is B. See [Controllers](docs/controllers.md#a-real-controller).
- **A game no longer starts on its emulator's window.** On the recent consoles, the launch screen could give way for a second or two to a title bar,
  a white window with menus, or a menu above the console. It now stays until the game shows its first picture.
- **In a browser, Fullscreen and Orientation last as long as the tab.** They were kept for good, and still read **On** on your next visit while the
  screen had not changed: a browser only grants them to a press. In the same tab, they now come back at your first press after a reload or a detour
  by another app, and turn off when you leave full screen yourself. The Android app still keeps its orientation.
- **Full screen in a game says when the browser refuses it.** A browser never grants it to a controller: the setting read **On** and nothing happened. A
  message now asks for a touch, a click or a key, and the next one gives it. It also comes back at your first touch after a detour by another app, and
  leaving a game no longer turns off the one you had chosen in your preferences.
- **The bar at the top says which server you are on.** Under **GameFlex**: **Main**, your own server, or the name of the federated server you are
  exploring. A green shield after it means that the server answers, a red cross that it stopped, within seconds.
- **The next games and consoles are there before you reach them.** While you look at one, GameFlex fetches the pictures of the six on each side, of
  the game that **Library** will open and of the console that each other tab will show. A picture your browser already has shows at once, and the
  server confirms it afterwards: far from home, opening a library took a second and a half, and now a fifth of a second. The data saver of your
  device keeps it to the closest two.
- **Your latest games are on the first page.** **Live** lists the last five, before your favorites, with when you played them and for how long: one
  press opens their page. It follows what the server keeps of its players' games.
- **L1 and R1 jump to the previous and next letter** in the games of a console, and hold to go through the alphabet; on a keyboard, **Shift**
  and a letter go to it.
- **A star on the game's page keeps it in your favorites**, next to its settings, by touch or with the mouse.
- **A state can be saved while friends play.** A server refused it as soon as someone else was playing, the Android app and the PC app never
  did. Saving is now always possible, everywhere; loading a state and cheats need you to be alone, because the game would change under the
  others.
- **A server says when a new version exists.** The Android app, the PC app and GameFlex OS already did. For administrators only, an orange mark
  on **About** leads to **This server**, with the command to run and what changes. It looks on GitHub once a day at
  most, and **Advanced settings › Server › Settings › Look for new versions** turns it off. See [Update](docs/update.md).
- **An administrator is told before the storage is full**, among the notifications of **Live**: when less than a twentieth of GameFlex's disk is
  left, and less than 50 GB. The line opens the cache, which can be emptied.
- **The games of a read-only disk get their covers.** Their pictures and sheets now go in the server's folder by themselves; they could not be
  written on the disk, and nothing said so.
- **The login page says what to do about a forgotten password**: an administrator can give a link to choose a new one.
- **Sign out of GameFlex OS, and leave a player account on the TV.** Signing out led straight back to the administrator's account. The machine
  now opens on the account that signed in last, restarts included, and on the sign-in page once you have signed out. A player finds there what
  they may set, and nothing else: the controllers, the network, restarting and turning off (**My account › Preferences › This machine**). See
  [GameFlex OS](docs/os.md#accounts-on-the-tv).
- **A Raspberry Pi 4 says when a stream is too big for it.** Above 720p, its picture skips frames. On its own screen, the sizes above now show
  in orange, with the reason, in **Stream settings** and in the menu of a game; **Detect the network** stops at 720p there.
- **In the settings, the consoles that have games come first**, then the others.
- **Sizes are written in your language**: 176,3 Mo in French, 176.3 MB in English, on every page. The performance panel wrote them in French for
  everyone.
- **The launch screen only says what helps.** The name of the container, the file and "256x224 @ 60.1" are gone; they still go with a report.
- **Home closes the game menu too.** It opened it, and only B closed it, one screen at a time. Home now closes the menu and everything it
  opened, and gives the game back. See
  [Controllers](docs/controllers.md#the-game-menu).
- **Pages open faster away from home.** A server sent its page and its lists of games as they are; they now travel compressed: four times
  less for the page, eight times less for the 10,000 games of a console. A phone that serves other devices does the same. Your browser also
  keeps the page until the next version instead of asking for it at every opening, and a settings page shows at once what it knew, then reads
  it again.
- **Adding a server takes less typing.** Its address already starts with `https://`, and your username is filled in.

### Removed

- **The buttons of each PC or Steam game.** In its **Preset**, a game could give a key, a click or another button to each button of the controller
  and to its sticks. A controller's buttons are now set in one place, **My account › Preferences › Gamepads**, for every game that shows the same
  virtual controller, PC and Steam included; **Mouse mode** stays in the game menu. What you had set for a game, and the layout chosen for a PC
  game before this version, are not kept: every game starts with the PlayStation 5 controller.
- **Join a server, on the home screen of the Android app, the PC app and GameFlex OS.** GameFlex FE and your server are now two separate things: a home screen sets up this machine's server, and another server is played from GameFlex itself, with a federated account (**My account › Federation › Add a federated account**). The list of servers you joined is not kept.
- **Federated servers in the console of GameFlex OS and the PC app.** That page joined a server the old way, which this version removes. Add a federated account in GameFlex itself instead (**My account › Federation › Add a federated account**); an administrator twins servers in **Advanced settings › Federation**.
- **Twins and federated accounts made before this version.** Federation changed shape and is not compatible with older versions: updating removes your twins and your federated accounts, on both sides: the federated accounts you added, the connections that let another server or a GameFlex FE play with your account, and the lists of federated accounts kept by GameFlex FE. The accesses given to a phone stay. Twin again and add your accounts again with a 6-digit code, once both servers are up to date. Everything else (accounts, settings, saves, controllers, library) is kept.

### Fixed

- **The key that closes the game menu stays in the menu.** On the recent consoles, PC and Steam, Escape and Backspace closed the menu and also reached the
  game: a setup program asked whether to give up, a game opened its own menu.
- **A request lost on the way no longer leaves a page in error.** A phone that goes from Wi-Fi to its mobile network could lose one, and the page said that the game
  list could not be loaded until you reloaded it. GameFlex now asks again.
- **An installed PC game keeps its sheet when its setup files are gone.** Deleting or renaming its folder in the library, once it was installed, took away its title, its pictures
  and its preset, and **Metadata without a game** offered to delete them. They now stay with the installed game.
- **An installation you cancel says so.** It ended with "The game stopped by itself"; it now says that the installation is not finished. Start it again to go on
  with the same emulator.
- **The launch screen covers the whole page.** When you installed a PC game or opened Steam from the settings, on a computer or a phone held sideways, the
  coloured band on the left stayed over it.
- **Fullscreen tells the truth.** Asked with a controller, a browser refused it without a word while the menu said **On**; the game now asks you to touch the
  screen, and gives the browser's own reason when it has another one. In the Android apps, which are always full screen, the menu said **Off**.
- **Coming back to the Android app no longer reloads its page.** The first time you came back from another app, it could ask whether to leave the page, in the
  middle of a game.
- **The keyboard no longer covers what you type in the Android apps**, such as the PIN asked before a game on a friend's server.
- **Remote Play works with a console protected by a login passcode.** A PS4 or PS5 whose account asks for four digits never showed its
  picture: the page waited for minutes without a word. The launch screen now asks for them, before every game, on a server, in the Android
  app, the PC app and on GameFlex OS; GameFlex does not keep them. A console that never answers ends the game in less than a minute, instead
  of leaving you waiting. In the Android app, the PC app and on GameFlex OS, turning the console off now closes the game's page, as on a
  server: it stayed on its last picture. See [Remote Play](docs/remote-play.md#play).
- **GameFlex finds the saves of your PC, Wii U and Switch 2 games.** For a PC or a Wii U game, **See its saves**, in **My favorites** and on the
  game's page in **Advanced settings**, said there were none even when **My saves** had them. The saves of the Switch 2 showed nowhere: they
  are now in **My saves**, with the same backup, copy, restore and delete. An Xbox game leads to the disk of the console, which holds the
  saves of all its games, and a console whose saves GameFlex does not read yet (Xbox 360, Steam) says so. See
  [Storage](docs/storage.md#my-saves).
- **The Android app no longer asks whether to leave the page when a game starts.** The question covered the first seconds of every game
  started in the app, and answering it wrong left the game.
- **Play starts the copy you are looking at.** When a game sits on two disks and you hide one of them (**My account › Preferences › Application › Disks**),
  its page shows the other copy, but the game still started from the hidden disk.
- **An extracted PlayStation 3 or Xbox 360 game starts.** A game kept as a folder (`PS3_GAME/`, or `default.xex` for the Xbox 360) was in the
  library, then **Play** refused it, with a message about something else. A PS4, PS5, Wii U or Xbox game kept one folder too deep was refused
  in the same way. When nothing in a game can start, the launch screen now says so.
- **Copying a game no longer freezes GameFlex.** While a large game was being copied to one of its disks, every page of the server stayed on
  "Loading…" until the end of the copy, for everyone. A page now waits one second at most for a busy or sleeping disk, then shows what it
  knew, and follows as soon as the disk has answered. The same goes for a memory card or a USB disk in the Android app, whose pages also
  open faster: each game's page used to read the whole library again. Starting a game of a recent console no longer reads all the others.
- **Each console's on-screen controller has its own buttons.** On the Nintendo 64, A did nothing and B did A; the GameCube had no X, Y nor R
  trigger; the Dreamcast, the Saturn and the Neo Geo had A and B reversed; the Mega Drive had two X buttons, and an A that did C. Each now
  has its console's buttons, checked against what every emulator declares, the Master System, the Wii, the Neo Geo Pocket and the PC Engine
  too. In the Android app and the PC app, +, −, ZL and ZR of the Switch, and the triggers of the Xbox, did nothing. A layout you saved for
  the Mega Drive keeps its places; the consoles that now have their own controller start from its default layout.
- **Controllers your browser does not know.** On a PC and on GameFlex OS, a controller of another brand (GameSir, 8BitDo in Bluetooth…)
  arrived with its buttons in another order: its D-pad did nothing, Select moved in the header and Home opened the wrong menu. They now
  work like the others.
- **Lending your controller no longer costs you your saves.** In a retro game, once the controller was back in your hands, **Saves**, cheat codes,
  the disc and rewind did nothing until you reloaded the page, without a word. And who took the seat another player had just left, in a
  full game, read "Connection failed" every minute, with a controller that never vibrated.
- **Playing in the browser of the computer that runs the server.** The controllers a game of a recent console creates for itself were taken
  for yours: four controllers nobody had plugged in, the on-screen one hidden, and what you pressed in a PC, Steam or PS5 game reached
  the menus of GameFlex too. The page no longer sees them.
- **The GameCube and the Wii can be set up on a new server again.** Since the end of 2026, their emulator needs a newer system than the one
  the games of a server ran on: installing it was refused, and a new server had neither console. That system is now up to date.
- **GameCube, Wii and PSP: nothing to copy by hand anymore.** Their emulators read files of their own, next to the BIOS files, that you had
  to find and copy: without them, a Wii showed nothing. They now come with the emulator, on a server, in the Android app, the PC app and on
  GameFlex OS. Already installed? Delete it and install it again to get them. See [Consoles](docs/consoles.md).
- **PSP games can be sharp, and heavy ones run at full speed.** On a server, in the PC app and on GameFlex OS, the processor drew them, always
  at the size of the console's small screen. The graphics card now does, at the resolution you pick in the game's settings: in 1080p, *God of War:
  Ghost of Sparta* goes from 33 to 60 frames per second, for a seventh of the processor. A machine without a graphics card plays them as before,
  and your save states still load.
- **The PSP's own windows can be read.** To save or to load, the console opens a window of its own: its letters were missing, or showed as
  grey boxes, on a server, in the PC app and on GameFlex OS.
- **The PC app and GameFlex OS share their retro emulators.** They announced them as a phone's: no server nor other PC could take one from
  them, and they found none on your other disks.
- **A PlayStation 2 game says that it needs a BIOS.** Without one, it stopped on "retro_load_game returned false". The launch screen now says it, and
  leads an administrator to the folder to put it in, under any name. When an emulator, a game or the graphics card stops a retro game from
  starting, the page now says which, in your language.
- **The PC app says when an emulator is too recent for your system.** It was installed, and its games never started.
- **Going back gives the highlight back.** After a page, the search or the menu of a game, nothing was highlighted and the D-pad started again
  from the top of the page.
- **A cheat code you already have says so.** Added during a game, a code that is already in the game's list joined the other without a word,
  under the name it had there. It is now refused, as in the settings.
- **Times are right in every time zone.** In the usage data, "last played" was off by the difference with UTC, one hour in France in winter;
  on the PC app and GameFlex OS, so were the dates of your account: connections, members, sessions. A day chosen in the usage data is now a day
  where you are.
- **The on-screen keyboard shows in a full-screen game.** In a web browser, typing with a controller during a full-screen game opened a
  keyboard nobody could see.
- **"State saved" means it is on the disk.** What a program writes can stay in memory for up to 30 seconds: a device unplugged right after
  a game, such as a TV box on GameFlex OS, could find the first save of that game empty. Your saves, your settings and your paired
  consoles now reach the disk before GameFlex says so.
- **A full disk no longer costs you a save.** A save state that could not be written could leave neither the new one nor the old one, and
  **Save the state when leaving** ended the game all the same, without a word. The old state now stays, the game goes on, and GameFlex
  says why. It also says when the save a game writes itself cannot be kept, and keeps it as soon as there is room again.
- **Two controllers on one device no longer block the save states nor the cheats.** A server only allows them when one person plays, but it
  counted controllers. With a friend playing from their own device, what is refused is now greyed out, with the reason.
- **A save that does not load says why, in your language.** Loading an empty slot from a button of the controller showed a message for
  developers, with a path of the server; the save chosen to start a game was skipped without a word.
- **Covers and console backgrounds emptied by a power cut come back.** An empty file counted as a picture, for good.
- **The path under a page's title shows names only.** Opened from a link or reloaded, some settings pages showed a word of their
  address there, such as "external" or "ps1".
- **Moving the sticks of the on-screen controller no longer throws them out of place.** In **Edit the layout**, in landscape, a stick jumped to the side at the first touch and could not go back to where it was; so did the touchpad of the PS4 and PS5 in portrait.
- **A group of on-screen buttons moves as a whole.** In **Edit the layout**, dragging a chosen group, such as the D-pad, moved only the button you touched.
- **The size of the PS4 and PS5 touchpad applies to its width too, in landscape.** In a game, the size set in **Edit the layout** only changed its height.
- **Two Bluetooth controllers of the same model can be told apart in GameFlex.** The name given to a controller in **Bluetooth**, on GameFlex OS or the PC app, only showed on the machine's own pages. **My account › Preferences › Gamepads › Connected controllers** now has **Recognize a controller**: press one of its buttons, and the controller takes that name until it disconnects (see [Controllers](docs/controllers.md#several-controllers-on-one-device)).
- **The page that creates the administrator account looks like the other settings pages.** It was a narrow form in the middle of the screen; it now has their width, and a description under each field.
- **A federated account on the Android app, the PC app or GameFlex OS sees their games.** They opened their library only to a twinned server: an account of theirs, added to GameFlex FE or as a federated account, was refused there. They now serve it as a server does, and say so when the account is suspended or deactivated. A twinned Android app also lends its emulators to another one.
- **The search finds the games of your internal disks.** It only looked in the server's own folder, so a library kept on disks found nothing but PC games.
- **A code of the other kind says so.** Typing the code of **Federate my account** to join a server (or a server's code to add a federated account) said the server was not waiting for a code. It now says which page to open on that server.
- **A game that is refused is no longer a breakdown to report.** A wrong PIN, a game already running elsewhere, too many games on the server or an emulator to install showed **Report the error**, and the recent consoles without their emulator an untranslated step. The screen now says why the game does not start; reporting stays for what really broke.
- **A server that restarts no longer signs you out.** Opening GameFlex while its server was restarting, or without a network, erased your
  session and asked for your password. The page now says that GameFlex is not answering, tries again by itself, and opens as soon as it
  is back. In a page already open, a cross follows the server's name when it stops answering, and what could not be read is read again when
  it returns.
- **Changing your password, or signing out your other devices, no longer freezes the page.** The games in progress stopped updating there
  until it was reloaded.
- **A page that breaks says so.** It left a black screen with nothing to press. You can now reload it, report the error to an
  administrator, or go back to the home screen.
- **An archive that holds several copies of a game starts the right one.** Many Game Boy Advance and Master System archives hold every
  region of a game, with damaged, modified or translated copies next to the good ones, and GameFlex started the largest file. It now starts
  an unmodified copy, in the region of your language or the closest one, the verified one first. A game you already saved keeps its copy.
  See [Organize your library](docs/library.md#1-add-your-games).
- **A browser that cannot decode the games' video says so at once.** Some builds of Chromium, and Firefox before its video module is
  installed, waited forever on "Starting…".
- **The sign-in page says why you are there** when your session has ended.
- **Full screen is greyed out where the browser refuses it.** On an iPhone, the switch turned on and did nothing; it now says how to get it.
- **Root is no longer offered when you invite someone to a game**, since it no longer plays.
- **A member's saves page opens at once.** It measured the saves of every account to show those of one.
- **Smaller things.** The shapes of a PlayStation controller and its D-pad are drawn as on the virtual controller wherever a button is named. The
  choice in use can be read under the light of the controller and the keyboard. Dates without a time follow your
  language, and calendars start on Monday. The logo of a game is downloaded at the size it is shown. The browser's tab names the page. The
  arrows between the pages of a list have a name for screen readers, and the path under a title is easier to touch. The **Preset** of a
  PlayStation 3, Xbox, Wii U or Switch game no longer asks which BIOS to use: these consoles take all of theirs.

### Security

- **A retro game runs locked in.** A game is a file found on the Internet, read by an emulator that such a file can trick. It ran with
  full rights in its container, on your network, with every account's saves at hand. It now has no rights and no network: it reads your
  library, writes its own player's saves, and nothing else. Nothing to do, and nothing changes in a game. See
  [Security](SECURITY.md#running-gameflex-safely).
- **Another app of your phone can no longer act as you.** On the Android app and the PC app, a program running on the same device reached
  GameFlex as its owner, without signing in. Only the page you signed in on does now. On GameFlex OS, the screen still opens on its owner.

## [0.24.2] - 2026-12-28

### Fixed

- **Covers, logos and console backgrounds are back.** The site the pictures of retro games came from (libretro's) went down in
  mid-November 2026: a new install had none, and no game added since got its own. They now come from libretro's GitHub repositories, and
  the games missed since are looked up again by themselves. A cover you scroll past before it arrives is no longer given up for an hour.
- **The recent consoles can be set up on a new PC.** In the PC app and on GameFlex OS, the page of the PlayStation 3, 4 and 5, the Xbox, the
  Xbox 360, the Wii U, the Switch and the Switch 2 said that they had no emulator, so none could be installed, and **Play** stayed greyed
  out without a word. Their emulators are there now, and **Play** leads to the one that is missing.
- **Large copies between two servers no longer stop after two minutes.** An emulator, a firmware or a game that needed longer, on a slow connection, was cut each time. A copy now lasts as long as something arrives, and a server that falls silent no longer blocks the download queue. One that takes more than six hours keeps its progress and its cancel button.
- **Deleting a game stored as a folder deletes all of it on the Android app, the PC app and GameFlex OS.** Only the file that starts was removed: the others stayed, and the game with them, broken, in the library.
- **The Neo Geo BIOS copied from a twinned server works on the Android app, the PC app and GameFlex OS.** `neogeo.zip` was unpacked on arrival, when the console expects it whole, and the download queue stayed blocked behind it.
- **A page opened at the very first launch no longer keeps the power to create administrators.** Before the first administrator account exists, any page of your home network creates it without a password; those pages kept that right for a week. They now lose it as soon as the account exists.
- **Titles are readable on devices whose web view is no longer updated.** On an older TV or phone, page and game titles showed dark on dark.
- **A Remote Play console that cannot be reached says it is offline.** A console turned off, or in rest mode without its network, stayed in standby with a **Turn on** button that could not reach it. GameFlex now tells rest mode from off by the console's own answer on the network, and shows **Offline**.
- **Retro emulators can be installed on the Android app again.** Their page greyed them out, saying the phone does not run them: **Install the emulator**, after a launch that lacked one, led nowhere.
- **A game left alone stops again.** After 29 minutes without a press, GameFlex asks whether you are still there, then takes the controller back; but the open page sat down again by itself, and the game never ended. The controller now stays free: the page says why, **Take the controller** gives it back, and a game nobody plays stops after five minutes. The question also goes away as soon as you touch the controller.
- **Someone watching a game without an account is told when it ends.** Their page waited for a picture that would not come back, then showed the sign-in page without a word.
- **An invitation names the game.** It showed an internal identifier, on the page and in your device's notifications, which now also follow the language of your browser.
- **Play says when a game of yours is already running.** The button of another game was greyed out without a word; it now reads **Already playing**.
- **The invitation of a new member opens on its QR code.** On a phone, the page stayed scrolled to the bottom, below the code.
- **What you save inside a PlayStation 2 or Dreamcast game is kept.** Their memory card was thrown away at the end of every session: a game never found its own saves again, and only GameFlex's save states survived. Each game now has its own memory card, kept with your account's saves. A new PlayStation 2 card is ready to use, with no need to format it. What the Dreamcast's old card still held goes to each game's new one.
- **Amstrad CPC and PC-FX games start.** Both consoles crashed at launch, whatever the game. The Kronos emulator, for the Saturn, refused every game: it works on the server, the PC app and GameFlex OS.
- **Games in a `.zip` archive start in the PC app and on GameFlex OS.** A Game Boy Advance or Nintendo DS game was refused, a
  Super Nintendo, Mega Drive or Master System game stayed black: nothing opened the archive there.
- **The Android app no longer unpacks your games inside your library.** Starting a game stored as a `.zip` replaced the archive
  with its content: the game changed its name, and its saves stayed with the old one. The archive now stays as it is.
- **A disc game in a `.zip` archive starts on a server.** Only the biggest of its files was given to the game; its `.cue`
  sheet and all its tracks now are.
- **Arcade games are given whole to their emulator.** The archive of a Neo Geo, CPS-1 or CPS-2 game was opened like a
  cartridge's, and the server refused them all. The Neo Geo now finds `neogeo.zip` in its BIOS folder. See
  [Consoles](docs/consoles.md#arcade-games).
- **Every disc of a game, without a playlist.** A game on several discs, one folder or one file per disc, named alike but for the disc ("(Disc 1)", "(Disc 2)"), now gives them all to the game, whichever you start with: swap them from the game menu. The `.m3u` playlist still works, and is no longer needed. GameCube games can swap discs too.
- **Changing discs works after a folder was renamed.** The `.m3u` list of a game on several discs names the folder of each disc: rename one, and the game still started, then refused the next disc hours later. GameFlex now finds the disc by its file name, on the server and in the Android app, and leaves your files as they are.
- **Game Boy Advance games no longer fill the server's logs.** Their emulator repeats the state of the controller's vibration at
  every frame, and a server wrote it down each time: more than 50 MB for an hour of play. Only what changes is written now. The
  old logs can be deleted in **Settings › Logs › Show logs**.
- **PlayStation 2 games use the same BIOS in the PC app and on GameFlex OS as on a server.** With several BIOS files and none
  chosen, the emulator took the first it met on the disk, sometimes one that leaves a game on a black screen.
- **Choosing the most recent BIOS of a console works on a server.** Once the console had been played without a choice, its
  emulator saw all the other BIOS files next to that one, and could take another.
- **The clock of a Game Boy cartridge keeps running between sessions.** Pokémon Gold, Silver and Crystal started again each time from the hour given at the very beginning.
- **GameFlex OS finds Wi-Fi networks.** Its images lacked the program that searches for and joins a Wi-Fi network: **System › Network** showed the Wi-Fi switch, but never a network. The new images have it. Updating GameFlex does not bring it: write the new image on your USB key or SD card (see [GameFlex OS](docs/os.md#update)).
- **GameFlex OS shows the local time.** It always showed the time in UTC. Once it reaches the Internet, it now sets its time zone from its Internet address, and again when its network changes: behind a VPN, that is the time zone of the VPN. Like the Wi-Fi fix, it comes with the new images (see [GameFlex OS](docs/os.md#first-start)).
- **Writing a new GameFlex OS image on the key keeps your data.** It erased the whole library: the new image did not know the partition where your games, settings and accounts are, and made a new, empty one. On its first start, GameFlex OS now finds that partition and keeps it as it is, from a key written with any earlier version. Your Wi-Fi networks and paired controllers are now kept there too: a key written with an earlier version asks for them once more. Raspberry Pi Imager clears the last megabyte of the key: new keys leave it free; on an older key, write the image with `dd` or copy your saves first (see [GameFlex OS](docs/os.md#update)).
- **Your only account can no longer lock you out.** The PC app and GameFlex OS no longer offer "Deactivate my account", and no server lets the last administrator deactivate their account (the recovery account `root` no longer counts as another administrator). A machine whose owner was deactivated shows the sign-in page instead of reopening forever.
- **Federated servers no longer go silent behind some routers.** A connection to a federated server that the network dropped without a word (a 4G box, an address that changes) was kept and reused: the game page waited, then the library said the servers did not answer, for up to half an hour. Each connection is now checked, and a dead one is replaced within half a minute.

## [0.24.1] - 2026-12-11

### Fixed

- **No game picture in a Docker install of 0.24.0**: the published `docker-compose.yml` did not tell the video gateway
  where the server is, and the gateway, which asks the server who may watch a game before giving its picture out,
  refused every player. Games started, but their page stayed black. Replace your `docker-compose.yml` with this
  version's (or add `- GAMEFLEX_KERNEL_URL=http://127.0.0.1:10201` to the `gameflex-gateway` service), then restart
  GameFlex. The AppImages (PC and Raspberry Pi) and the Android app were not affected.

## [0.24.0] - 2026-12-11

### Added

- **GameFlex FE and the GameFlex OS images in every release**: `gameflex-fe.apk` (with `gameflex-fe.json`, where the
  app looks for its updates), and the two GameFlex OS images, `gameflex-os-x86_64.img.xz` for a PC and
  `gameflex-os-arm64.img.xz` for a Raspberry Pi 4 or 5, each with its checksum (`.sha256`) and the list of its packages
  (`.manifest`). **Settings › Downloads** offers them, and each has its guide, [GameFlex FE](docs/fe.md) and
  [GameFlex OS](docs/os.md), also listed in **Settings › GameFlex**. The images carry GameFlex's licenses and the third-party notices in
  `/usr/share/doc/gameflex/`, and their recipe (`tools/os/`) is now in the public repository.
- **Internet for a PC game, turned on by an administrator**: Wine and Proton games have an **Internet** switch, off
  by default, in a game's settings before it is installed (**Settings › PC**) and in its **Preset**. Turned on,
  the game reaches the internet (an online game, a launcher that signs in, a download), while your home network and
  the server stay closed to it. Only an administrator turns it on; a member sees it greyed out. A game whose internet
  cannot be set up does not start.
- **Sign in with the two-step verification code instead of the password**: on the sign-in page, **Sign in with the
  code** under the password field swaps it for the six-digit code of your authenticator app, for any account with
  two-step verification. After three refused codes the page starts again from the username; after 20 wrong codes,
  signing in with the code alone closes for that account until it signs in with its password and code. Recovery
  codes still need the password.
- **Set up GameFlex OS from the Android app**: the app's home has a **GameFlex OS › Configure GameFlex OS** page. Scan
  the QR code the machine's TV shows (or type its address), then type the 4-digit code the TV shows next: the code is
  on the TV only, so pairing needs someone in front of it. The machine's home then opens in the app, under a back
  button to the app, with the same pages as on its own screen (network, Bluetooth controllers, server, storage,
  update, turning the machine off). Before the machine's first administrator account, **GameFlex › Create the
  administrator** creates it from the phone, then comes back to the machine's page; the phone does not open the
  machine's GameFlex otherwise. The paired machines
  stay listed; a machine's page reopens its settings or forgets it. On the machine, **System › Paired phones** lists
  the phones and forgets one; a phone does not forget itself there (**Forget this machine**, in its app). Once a
  phone is paired, the machine refuses another one until it restarts (or that phone forgets it), and says so. The phone
  shows itself under the name it has in Android's settings (« Galaxy S25 »). A wrong code three times, or an
  unanswered code after 5 minutes, ends the request; the next request then waits, longer after each failure. A machine
  with no network is set up with an ordinary keyboard and mouse.
- **GameFlex OS says what to do when nothing controls it, and goes to GameFlex when something does**: when the machine
  has no controller, keyboard or mouse (at start, or a controller that turns off during a game), its TV shows the
  GameFlex logo and asks for a
  keyboard and a mouse or a paired controller, and shows, in a section, the QR code to pair the Android app and the
  machine's address, over any page, its home and a game included. Once a phone is paired, the TV names it instead:
  carry on from the phone; to pair another one, restart the machine. As soon as a controller, a keyboard or a mouse is there, at start too, the TV goes to GameFlex;
  **Settings › App home** leads back to the machine's home. With no network, it asks for a keyboard and a mouse.
- **Name a Bluetooth controller on GameFlex OS**: a paired controller's page has a **Name** line, to tell two
  « Pro Controller » apart. The name stays on the machine; left empty, the controller takes back its own. For now it
  shows in the machine's pages only: GameFlex's **Settings › Gamepads** still lists the controller's own name.
- **Sign out of Steam**: **Settings › PC › Steam** has a **Sign out** section under the account. Once confirmed, the
  server forgets the Steam account: its sign-in, the automatic sign-in and the accounts Steam remembers. The next
  **Sign in** opens Steam's sign-in screen. It is refused while a Steam game is running: quit it first.
- **A picture filter for retro games**: a retro console's **Stream settings** and the game menu's **Video** panel have
  a **Picture filter** row: **Sharp pixels** (the default), **Smooth**, or **CRT screen**, with scanlines, a phosphor
  mask and a slight curve, drawn by the screen that watches. It is kept in this browser, per console, and changes the
  picture at once; a TV you cast to follows the choice of the phone that sends the game.
- **Change a retro game's picture size while playing**: the game menu's **Video** panel now offers 540p, 720p, 1080p
  and 1440p for a retro game on a server, as the picture's maximum size; the game keeps running and the picture settles
  on the new size within a second, for everyone watching. A game played on the phone keeps the size chosen at launch.
- **Swap A/B and X/Y on any controller**: **Settings › Gamepads** has a **Controller buttons** section above the
  buttons, with the controller choice and **Swap A/B and X/Y**; the same switch is in the game menu, in a controller's
  panel. The bottom and right buttons trade roles, as do the left and top ones, in the pages (confirm, go back), in
  every game and in the button labels shown. It is kept in this browser, per controller, and replaces the automatic
  swap that only the GameSir Pocket Taco had.
- **Home, M1 and M2 on any controller**: the **Controller buttons** section (**Settings › Gamepads**, and a
  controller's panel in the game menu) has a row for each, kept in this browser per controller. Home opens the menu
  (the default) or goes back home while the game keeps running. M1 and M2 do a GameFlex action in a game (open the
  menu, go back home, rewind, fast-forward, full screen, on-screen controller, compact view, my microphone, mouse mode,
  quick save or quick load **#auto**, **#1**, **#2**, **#3**) or copy one of the controller's buttons; below, **Where
  Home, M1 and M2 are** has a row for each, like the buttons, to set the button that plays the role. By default M1
  copies L3 and M2 copies R3; they are greyed out on a controller with no extra button. Another button can open the
  menu, such as Capture on a controller whose Home goes to the phone's home screen. A button number 0 is no longer
  shown in red.
- **HOME in the buttons**: the last row of a virtual controller's buttons (**Settings › Gamepads**, and a controller's
  panel in the game menu) opens the game menu. Set it to a button the game does not use, such as L2 or R2 in a retro
  game, or to a key: it no longer reaches the game, on every console.
- **A guide for the Linux PC app**: [GameFlex on a Linux PC](docs/appimage.md) explains how to install and start the
  AppImage, its home screen, your games and disks, playing, the PC as a server for your network, updates and running
  without a window. **Settings › Downloads** and **Settings › GameFlex** link to it.
- **Search the settings**: **Settings** now opens with a **Search** section. Type part of a page's name to get links
  to the matching pages, only those you can open. Under the empty field, your recent searches (kept in this browser,
  each with its own remove button, and **Clear all**) and suggested keywords (**Gamepads**, **Federation**, **Saves**,
  only those that lead to a page you can open) fill the field with one tap.
- **Set a controller's buttons from the game menu**: in a game, **Connected controllers** opens a panel for each
  controller: give up its place, then, on a retro console, set its buttons with the same lines as **Settings ›
  Gamepads**, or reset them. A button set there, in the game or in the settings, applies to the running game at once.
- **A retro game's cheat codes in Settings**: in **Settings › Consoles**, a game's page has a **Cheats** line, greyed
  out when the game's emulator does not apply cheats. Its page lists your own codes, a page to add one, the game's other
  codes (the libretro database's and other accounts', with a search) and the libretro cheat database section. A code
  added there is offered switched off in every account's games, and only its author can delete it; you still switch
  codes on in the game. The Android app serves the same pages.
- **PC game saves in My saves**: **Settings › Profile › My saves** now lists the saves of your PC (Windows) games,
  one per game, named after the game of the library. They can be backed up, restored and sent to a federated server
  like the other consoles' saves.
- **Download a retro game's cheat codes**: a retro game's preset and the game menu's cheat codes panel have a
  **libretro cheat database** section. It downloads the codes the libretro database knows for that exact version of
  the game, found in the No-Intro or Redump list by its checksum (for a NES game, also without its header), its serial
  or its file name (a PSP game's codes, by its serial); downloading again asks for confirmation and leaves the codes added by accounts alone. In a game,
  the downloaded codes show up without restarting it, all switched off: each player chooses theirs. The panel lists
  your own codes first, then the game's. The section is hidden for emulators that do not apply cheats. The Android app
  does the same, and now keeps a game's codes, and the ones you switched on, from one game to the next. **Settings ›
  Credits** says that libretro-database (CC BY-SA 4.0) provides these codes.
- **Suspend an account, or deactivate your own**: in **Settings › Members**, a member's page has a **Suspension**
  switch. Suspending asks for confirmation, stops the member's sessions and games at once, and refuses every sign-in
  and connection until an administrator lifts it; nothing is deleted. Neither root nor your own account can be
  suspended. Members can deactivate their own account from **Settings › Profile**, with their password; signing in
  again offers to reactivate it. The last active administrator and the owner of a phone cannot deactivate theirs.
- **Built-in VPN**: GameFlex can now host its own WireGuard server, to play away from home without another VPN. In
  **Settings › VPN**, choose **Off** (the default) or **Built-in VPN**, give your public
  address (not one proxied by Cloudflare or a similar service), and add a device: it gets a QR code and a `.conf` file
  for the WireGuard app, shown once. A device that pairs with a code or an invitation gets its tunnel with its access;
  revoking the access removes the tunnel, and a suspended or deactivated account's tunnel is refused. Each device's last connection
  shows up live, and removing a device closes its tunnel. `docker-compose.yml` publishes its UDP port, 10204 by default.
  Nothing listens there until the built-in VPN is on and has its public address.
- **Reach your servers through their VPN, on GameFlex OS, the AppImage, the Android app and GameFlex FE**: **Settings › This device's VPN** has
  **Go through the servers' VPN**, off by default. Each server you joined is tried directly first; only those that do
  not answer go through their built-in VPN, and this is checked again each time the network changes. Each server shows
  **Direct**, **Through the VPN**, **Unreachable**, **No built-in VPN** or **Refused**. A device runs either its own
  built-in VPN or this one, not both. On GameFlex OS and the AppImage it needs NetworkManager, which GameFlex OS has.
  On Android, turning it on asks for Android's VPN permission; Android keeps only one VPN at a time, so another VPN app
  in use would be cut, and the page says so. **Allow the VPN** asks again if the permission was refused. In GameFlex
  FE, the tunnel uses WireGuard's Android library, which makes the app about 13 MB bigger; while the VPN is on, opening
  the app briefly shows Android's VPN icon, even at home, until each server has been tried directly. In a browser
  (an iPhone, a Fire TV Stick on Vega, a PC), a page cannot open a VPN: the page says it is not available yet, and points
  to the WireGuard app with the QR code or `.conf` file the server's administrator creates in Settings › VPN › Add a device.
- **Who uses an access**: in the list of accesses your server delivered, each line now says whether a server or a
  phone redeemed it.
- **Who uses your account, and where**: the list of your connections now reads like "Gino at gameflex-dev • 2 hr.
  ago", with the name of the person who signed in.
- **Federated server status**: a green check after a federated server's name means it answers and your access there
  works; a red cross means it does not answer, or it refused your access.
- **Account line on a federated game**: between Origin and Status, the game's details show the account you play with
  and until when, or **Sign-in required** with a link to sign in.
- **Code conventions for contributors**: `CODE_CONVENTIONS.md` says how the code here is written and how to approach a
  change. `CONTRIBUTING.md` points to it, with the two checks of the web interface (`tools/audit/`), each in a
  throwaway container.
- **New connection durations**: 2 hours, 6 hours, 24 hours, 72 hours, 1 week, 1, 3 or 6 months, 1 year, and **Until
  sign-out**, which lasts until the device signs out or you revoke the connection.
- **Touch shortcuts in a game**: on a touch screen, buttons of the game's floating bar, next to rewind, fast forward
  and the microphone, turn full screen, the on-screen controller and the compact stats on and off.
- **Battery level in the header** on a phone or a tablet, next to the time: "80% • 23:55". It follows the battery
  without reloading, in the app and in Chrome over https.

### Changed

- **Server configuration, one page per setting**: **Settings › Server configuration** shows its **Details** first,
  then one row per setting, each opening its own page and saying what is set: **Identity** (the server's name and the
  GPU of its games), **Controllers per game** and **Games at the same time**. Both of the last two are sliders, one
  per console, saved as soon as they move. **Controllers per game** now covers the retro consoles too, from 1 to the
  console's controller ports (its ports by default), with a search field; the recent consoles go from 1 to 8.
- **Server configuration on the phone, the PC and GameFlex OS**: the Android app, the PC app and GameFlex OS now have
  **Settings › Server configuration**, with what applies there: the name under which they appear to their federated
  servers (empty: the device name), and the controllers per game.
- **GameFlex OS plays sound at full volume**, on a PC and on a Raspberry Pi: the HDMI or headphone output opens at
  100 %, unmuted, at every start and every time it is plugged in, and no lower volume is kept from before. The TV sets
  the volume. It used to open at 40 %.
- **Federation starts with pairing mode**: the server that shares turns on **pairing mode**, after a confirmation, and
  shows a 6-digit code for 5 minutes with its own address; the other server types the address and the code, and no
  name: each side takes the name the other server gives itself, and **Display name** changes it afterwards, on the page
  of a joined server, of an access or of a connection. In **Deliver a new access to this server**, only the
  remote rights are asked before the button; in a new connection to your account, its duration. **QR code** and
  **Token** move to **Other ways**, each on its own page, below pairing mode — the same in **Join a server**. Signing
  in to a federated server shows its address, and says where its pairing mode is: Settings › Profile › Federation ›
  **Allow a remote connection**. In **Settings › Profile › Federation**, the two links are now **Sign in to a
  federated server** and **Allow a remote connection**.
- **Federated servers from GameFlex OS's console**: the console of GameFlex OS, and therefore the paired Android app,
  has a **Federated servers** page: join a server with its address and its pairing mode code, then sign in to it under
  the machine owner's account, or remove it. The access token never leaves the machine.
- **The list first**: the pages that add something show what is already there first, then how to add more: the
  Android app's **GameFlex OS** (paired machines, then scan or type the address) and **Join a server** pages, and on
  GameFlex OS and the PC app the **Join** and **Paired phones** pages.
- **The name says the platform**: the top bar and the footer say **GameFlex OS** on GameFlex OS, **GameFlex MB** in
  the Android app, **GameFlex DK** in the PC app (AppImage) and **GameFlex FE** in GameFlex FE; a server stays
  **GameFlex**.
- **Create the administrator: back at the top**: the page that creates the first administrator has its back button
  at the top, next to its title, as in Settings, instead of **Leave** next to the button. In an app it goes back to
  the app's home; in a browser it signs out.
- **GameFlex OS pages have a breadcrumb**: under each page title, as in Settings, the pages above it up to the
  machine's home (« GameFlex OS / Disks »), each a link; **Create the administrator** has it too, opened from GameFlex
  OS or from an app.
- **One top bar for every home screen**: the PC app (AppImage) and GameFlex OS now show GameFlex's top bar with its
  name, instead of a title in the page, as the Android app does. The Android app's home screen loses its round
  controller button at the top right: **Open GameFlex** is its first line.
- **On-screen keyboard: numbers always on top, triggers as shortcuts**: the number row stays above the letters and the
  symbols; **L2** switches to capitals, **R2** to the symbols (**#+=**) and back, and their keys show their button.
- **GameFlex OS: no on-screen controller settings**: **Haptic feedback** and **Invisible sticks**, in **Settings ›
  Gamepads** and in a game's menu, only serve the on-screen controller; GameFlex OS no longer shows them, unless
  its screen is a touchscreen.
- **The server switch leaves the home screens**: in the Android app, the PC app (AppImage) and GameFlex OS,
  **Server › GameFlex server** opens its own page, in three sections: **Details** (the server's state, its address
  while it runs, its port, its VPN port and its version), **Operations** (**Start**, **Stop** and **Restart**, each
  after a confirmation) and **Report** (**Report a problem** opens a new issue on GitHub). On GameFlex OS, the server
  runs while the machine is on: its page has no **Stop**.
- **The machine's pages look like Settings**: on the PC app and GameFlex OS, their back buttons are blue like those of
  **Settings** and of the Android app, the top bar leaves no empty space under it on a narrow screen, and the pages say
  « this machine » rather than « this PC ». The QR code of **Configure from a phone** comes with the machine's
  address as text, without a **Copy** button.
- **Values in color, under their title, everywhere**: the pages of the PC app (AppImage) and of GameFlex OS, and the
  Android app's own pages, show a value as **Settings** does: under the row's title, in color (blue, green when
  something runs, red when it is stopped or at zero), several values on one line joined by « • ». The state of
  **GameFlex server** is under its title, no longer at the right edge.
- **Emulators updated**: RPCS3 0.0.44-20699, Xenia Canary `47c5fe5`, Eden nightly `34de325f73`, Lichii build-596,
  xemu 0.8.140, DXVK 3.2.1 and GE-Proton11-17 on the server; RPCS3, xemu, Lichii and Eden on the phone at the same
  version, and the PS3 package for x86_64 devices catches up from 0.0.43-20508.
- **Sharper retro pictures, with less bandwidth**: the picture size chosen for a retro game on a server is now a
  maximum. A game that renders smaller is sent at twice its own size (a NES or Super Nintendo at 512x448, a Game Boy
  Color at 320x288), and the page enlarges it with sharp pixels, in the game's proportions. The stream uses 2.5 to 3.5
  times less bandwidth, and the server drops far fewer frames when it is busy. The **Video** panel of the game menu
  shows the maximum size chosen and, below it, the size being sent.
- **A floating bar for the game's buttons**: in a game, the menu button and the touch shortcuts sit together, smaller,
  in a floating bar across the whole width of the screen, at the bottom, easy to see over the picture. It slides up when you touch the screen or move the mouse, and slides
  down after 3 seconds without a gesture; a press on a button of the on-screen controller does not bring it back. The
  menu button no longer slides half out of the screen on its own.
- **A form's button has its own section, and answers in it**: under the fields, a section without a title, with what
  the button would do now ("Nothing has changed.", "Changes to save.", "A field needs to be filled in or fixed.", or
  what is still missing), then the button. Once pressed, its answer takes the place of that line, instead of a window:
  a large icon at the top left, then the text, all in green for a success, red for a failure, orange for a warning,
  until you change a field; an answer with several things to say lists them (Detect the network: the latency, the
  download speed, what it set). What has no button to answer under (a "Danger" action, a form that leaves its page
  once saved) says it with a toast in its colour. A window stays only
  where you are asked to confirm twice. Everywhere: the settings, the sign-in screens, the game menu and the PC app.
  **Detect the network** keeps its last measure ("Measured at 21:46: 3 ms, …"), and the recovery codes say whether
  they were copied.
- **No more tiles anywhere: sections and their rows**: a game's settings panel has a **Settings** section with
  **Preset** and **Stream settings**, and so does a Remote Play console's panel (**Stream settings**).
- **The home screen of the Android app and of the PC app in sections, no more tiles**: **GameFlex** (open GameFlex,
  join a server), **Server** (the server's page, invite people to join, its port),
  **Controllers** (on a PC with Bluetooth), **Root account**, **Storage**, **System** (on a PC that offers the network
  and turning the machine off) and **About**. While the server is stopped, the lines that need it are greyed out.
- **The game menu in sections, no more tiles**: **Notifications**, **Session** (its status and how long it has been
  running, **Restart the console** or **the PC**, and **Quit the game**), **Control** (the controller, and on a PC or Steam game the mouse mode
  and typing some text), **Screen** (fullscreen, rotate right, rotate left: switches), **Game** (save states, cheats,
  the disc, the game's details), **Time travel** (rewind and fast forward, two switches), **Stream settings** (video,
  sound), **Input** (controller, connected controllers), **Players** and **Invitations**. The game's details are those
  of its page: the console, where it comes from, its status, release, publisher, developer, genres, players and size.
  Rewind and fast forward are in the menu on every screen, as well as on the screen of a touch device. **Quit the
  game**, the same for everyone, opens its own panel: the owner chooses there to end the game or leave it running, to
  pause a retro game and save its state, or on Remote Play to put the console to sleep; a guest leaves (giving back a
  borrowed controller), a spectator stops watching. B or Esc closes the menu. **Video** no longer has an
  orientation setting (the half-screen layout stays in **Settings › Application**), and the slide that opens the menu
  is a quarter shorter.
- **The game's on-screen shortcuts follow the screen, not the controller**: on a touch screen, rewind, fast forward,
  full screen, the on-screen controller and the compact stats stay at the bottom of the game with a controller plugged
  in, a phone's clip-on controller included. A TV, GameFlex FE or a PC without a touch screen still only has them in
  the game menu.
- **No more cursor dropped in a field when a page or panel opens**: signing in, two-factor authentication, the PIN, the
  root account, an invitation and the panels with a field (adding a cheat code, typing a text, pairing with a friend's
  server) no longer put the cursor in their first field, so a phone's keyboard does not pop up by itself. A field
  still gets the cursor after a gesture, such as choosing a server found on the network before typing its code.
- **Connected controllers, with none seen yet, says to press a button on the controller**: the browser only shows a
  controller to the page after one of its buttons is pressed.
- **Settings › VPN has two choices: Off or Built-in VPN.** *My own VPN* is gone: it only differed from *Off* by its
  texts, and your own VPN still works with the built-in one off. Each choice says more clearly what it does.
- **The VPN port is chosen before the server starts**, like the page's port: on the home screen of the Android app,
  the PC app and GameFlex OS, **Server › VPN port** (saving it restarts the server); on a server, `launch.sh` asks for
  it when it installs (`GAMEFLEX_VPN_PORT` in `.env`, then `./launch.sh` after a change). Without a choice it stays the
  page's port plus 4. **Settings › VPN** shows it and says where to change it.
- **Settings › Downloads** replaces **Settings › Android app**: one section per product, the Android app, GameFlex FE,
  the PC app (AppImage, for a PC and a Raspberry Pi) and GameFlex OS (with each image's checksum). Each row says where
  its file comes from: this test server's own build, the latest published version, or *Not published yet*, greyed
  out. A row that downloads a file to your device now shows a download arrow on its right edge, everywhere in the
  settings.
- **Adding a cheat code has its own panel**: the game menu's cheat codes panel only lists codes now. "Add a code", in
  its *More* section (before the game's codes, which can number in the hundreds), opens a panel of its own that closes
  on the new code. A row brought into view by the controller now shows whole, its title included.
- **Notifications are coloured by what they say**: something done is green, a refusal or a failure is red, a warning
  is yellow, and information (a download waiting its turn, a cancellation) is blue; a plain notice stays white. The
  notices over a game use the same colours.
- **Retro cheat codes are shared by game**: a code you add in the game menu is offered to every account on the server,
  switched off; only you can edit or remove it. What you switch on stays yours. Codes in a game's folder,
  `cheats/<console>/<game>/` at the root of the server, all show up in its list, switched off until a player chooses
  them.
- **"Detect the network" shows what it measured**: in the stream settings it says the latency and download speed to
  the game's server (the federated one for a federated game or console), what it set, and the bitrate an **Auto**
  stream will use. The same button is in a game's **Video** menu, where it picks the stream your network allows.
- **Back during a game asks first**: the browser's or phone's back button opens the same panel as the menu's **Quit
  the game**, instead of leaving the game at once. **Cancel** keeps playing; after quitting, back
  no longer returns to the game page or to the game's page twice. Watching a game still leaves without asking.
- **"Not the right game?" on its own pages**: a game's **Not the right game?** page lists IGDB, SteamGridDB and your
  federated servers, and each opens its own page with its search and its button. A page never shows two forms with a
  button any more.
- **"Play as …" everywhere**: the Play button of a game says which account plays, as GameFlex FE already did ("Play as
  Claude", "Continue as Claude", "Resume as Claude"). That is your account for a game of this server, and your account
  over there for a game of a friend's server.
- **Pages renamed**: **Create a new access** is now **Deliver a new access to this server**, **Create a new
  connection** is now **Deliver a new federated connection**, and **Join a server** is now **Join another GameFlex
  server**.
- **Signing out of a federated server revokes the connection there**: the token no longer works anywhere. If that
  server does not answer, you are signed out anyway and the page says so.
- **Home opens the game menu on every console**: the controller's Home button no longer reaches the game, and holding
  L2 + R2 + Home is gone. In Remote Play, Home first offers **PS** (the console's PS button) or **Menu**. The PS3 has
  no PS button any more.
- **Mouse mode**: R3 is the left click and L3 the right click; L2 and R2 are the game's triggers again.
- **A download says its step**: "Downloading • 570 MB of 4.3 GB", then "Unpacking", then "Adding to the library".
  The server now reports unpacking an archive too.
- **Wider windows** (600 px, at most 90 % of the screen) and **white notifications**, with more room inside, in a
  game too: its plain notices ("State saved") are white instead of dark, while errors, warnings and successes keep
  their colour.
- **The on-screen keyboard shows the controller buttons**: Erase, Space and OK carry the button that does the same
  (□, △ and Options on a PlayStation controller).
- **Every section has a description** under its title, in Settings, the game menu and the filter panels.
- **The controller focus is inverted**: the button, key, line or switch you are on turns light, with dark text,
  everywhere in GameFlex, the home screen of the Android app included. It no longer blends into a blue button, and
  nothing moves or changes size.
- **A game's status has its own page**: in Settings, touch the **Status** line of a game's details to open **Status
  and history**. **Fix the information** keeps the information only.
- **Two-step verification**: new recovery codes and turning it off each have their own page, opened from **Manage**.
- **On-screen controller sticks in landscape**: on every controller, the left stick now sits under and to the right
  of the D-pad, above the round buttons, and the right stick mirrors it, clear of the menu button. A saved layout keeps
  its own positions.
- **Rewind and fast forward stop at any key**: away from a touch screen, they are switches of the game menu; while one is
  on, any key or controller button brings the game back to normal, and the middle of the screen says so.
- **PC and Steam: the same buttons on the three layouts**: the PlayStation layout no longer draws the PS button and
  the touchpad, so Xbox, Nintendo Switch 2 and PlayStation all map the same 16 buttons. Home opens the game menu on
  every controller.
- **PC and Steam presets: the sticks as buttons**: **Left stick** and **Right stick** (Controller, Mouse, Keys) and
  **Mouse speed** (Slow, Normal, Fast) are now a row of buttons instead of a list. The four keys of a stick set to Keys
  stay lists.
- **The right stick of a controller scrolls the page**, outside a game: the highlight follows what scrolls into view.
  On the consoles and in a library, it changes console or game, like the D-pad.
- **Settings save as soon as you change them**: a switch, a list or a slider saves on its own a moment after you
  change it, and a short message says it is saved, or why it is not (the setting then goes back). Only typed fields
  (a name, an address, a key) still have a **Save** button. The controller layout editor keeps its button.
- **GameFlex OS has no Full screen switch any more**, in Settings › Application or in a game's menu: it is always full
  screen. A browser and the PC app keep theirs.
- **One corner radius everywhere, 10 px**: buttons, fields, sections, dialogs, notifications and badges share the
  same rounded corners. A button with only an icon is a rounded square instead of a circle, in the pages and over a
  game's picture.
- **GameFlex OS: no buttons over a game's picture, except on a touch screen**: played with a controller, only the menu
  button stays, and rewind and fast forward are switches of the game menu. On a touch screen, the round buttons come back
  on screen, as on a phone.
- **The mouse pointer hides when it stops moving**: after 3 seconds, on the page, and in the picture of a PC or Steam
  game. It comes back as soon as it moves.
- **Two PC and two Steam games at the same time by default**: a server that never set **Games at the same time** now
  runs two PC (Windows) games and two Steam games at once, instead of one PC game and no limit for Steam. What you saved
  on that page still applies.
- **A PC game follows the stream's frame rate by default**: its **Frame rate limit**, under Wine and Proton, now starts
  at **Follow the stream** (60 images per second for the default stream), as on the PlayStation 5, instead of no limit.
  A game faster than the stream kept the graphics card busy for images nobody saw, and the picture moved by jumps:
  capped, every image it draws reaches the stream. **No limit** is a new choice.

### Removed

- **The shortcuts and federation buttons of the header**: it now only has the tabs, the time (with the battery on a
  phone) and the gear. The shortcuts panel is gone; **Join another GameFlex server** stays in **Settings ›
  Federation**.
- **The optional wg-easy VPN**: `./launch.sh wireguard`, the `gameflex-wireguard` service and its page on port 51821.
  The built-in VPN replaces it, and [Play away from home](docs/remote-access.md) is rewritten for it. `./launch.sh
  update` stops the old container; its keys stay in the Docker volume `gameflex_wireguard` until you remove it
  (`docker volume rm gameflex_wireguard`). To keep wg-easy, run it yourself, with GameFlex's VPN left **Off**.
- **The 1 day and 2 years durations**: a connection that already has one keeps its date.

### Fixed

- **Turning the screen back in a phone's browser**: after **Rotate right** or **Rotate left** in a game's menu, or a
  landscape in **Settings › Application**, some phones stayed in landscape when the rotation was turned off, even
  after leaving full screen. The screen now turns upright first, then follows the phone again.
- **A third and a fourth player in PlayStation games**: they took a place in the game but the game never saw them —
  the PlayStation's Multitap was off. It is now plugged into the second controller port, so a four-player game sees
  every player, and a two-player game still sees player 2. When the third player left, the game also said player 2
  had disconnected: leaving no longer touches another player's controller.
- **GameFlex OS: a Bluetooth controller found without its name now shows**: with two controllers already connected,
  a third one in pairing mode could be found without its name, and **Pair a controller** hid it, staying on "Looking
  for controllers…". It now shows as « Controller » and its address, and pairs like the others. That line now shows only
  while Bluetooth is really searching, and a search that stopped starts again on its own.
- **GameFlex OS and the AppImage update to a newer build of the same version**: an update compared version numbers only,
  so a rebuilt 0.23.0 was "the latest version", and a GameFlex OS machine kept the interface it was first installed
  with. It now compares build dates, like the Android app, and the update offer gives that date. A new GameFlex OS
  image replaces an older installed GameFlex, never a more recent one, and an AppImage is no longer built with an
  interface older than its sources.
- **GameFlex OS: the home counts the Bluetooth controllers as they connect**: its **Bluetooth controllers** line said
  "None connected" with two controllers connected, until you left the home and came back. It counts only controllers
  now, not headphones or keyboards.
- **A friend's server offers only the PC games installed on its disks**: through federation, the installers of a
  server's internal disks were offered as games, and the games installed on them were missing.
- **Windows game installers** can start from a read-only PC library on a Windows drive.
- **A streamex game's page finds its save**: the gear of a PC or Wii U game said "No save" when your account had one,
  and **Play** did not offer to continue. The page now finds the save through the game the server matched it to. A Wii
  U save is matched to its game by the game's product code, read in its .wud or .wux image, or in the meta.xml of an
  unpacked game.
- **Cheat codes now work on the PSP**: a cheat switched on in a PSP game had no effect. PSP games now apply them, on the
  server and in the Android app.
- **Reopening the cheat codes panel in a game**: after you switched a cheat, closing and reopening the game menu showed
  the codes as they were when the game started, and the next switch could turn a code back on. The panel now shows the
  codes as the game applies them.
- **A viewer who vanishes no longer freezes everyone else's game**: when a viewer on your home network closed the
  browser without leaving the game (a phone leaving the Wi-Fi, for example), everyone else got almost no picture until
  GameFlex noticed, about 30 seconds later, and then a picture stuck on a few frames per second. Each viewer now gets
  its pictures on their own, so the others keep playing at full speed. A viewer who falls behind starts again from a
  fresh picture instead of a pile of late ones.
- **Full screen and rotation in a game only last for that game**: the game menu's **Rotate right** and **Rotate left**
  switches say it is for this game, and leaving the game brings back the orientation chosen in **Settings › Application**, and full screen as
  it was before the game. In the Android app, a game's rotation is no longer kept for the next launch. The full screen
  switch of **Settings › Application** is now kept: it comes back every time GameFlex opens (in a browser, at the first
  touch).
- **Resuming a game after leaving the browser**: on a phone, leaving Chrome for another app and coming back no longer
  leaves **Resume** stuck on "Connecting to the stream". A connection attempt made while the phone had cut the network
  could hold every other connection of the page; it now gives up after a few seconds, and right away when the page comes
  back. The page reconnects by itself, checks that the server still answers, takes your seat back, and no longer treats
  a network cut as the end of the game.
- **A controller's stick moves the D-pad on retro consoles without sticks**: on the NES, the Super Nintendo, the Mega
  Drive and the like, and on the PlayStation with its original controller, the left stick of a real controller, and the
  one drawn on screen, now act as the D-pad, together with it. The DualShock and the consoles with sticks keep their
  analog sticks. The PlayStation controller chosen in the game menu is set again each time you join the game, so the
  game always has the one the menu shows. Its help now says that older games, such as *Final Fantasy VII*, do not
  answer the DualShock.
- **Retro games no longer freeze on a grey screen when they have cheat codes**: the emulator received every code the
  game offers, switched off ones included, and some emulators (the NES one, for one) switched them all on.
  *Super Mario Bros.*, with its 709 codes from the libretro cheat database, stayed on a grey screen. Only the codes you
  switch on reach the emulator now, on the server and in the Android app.
- **A switched-off switch stays readable under the controller's focus**: its "Off" label no longer disappears when its
  row is highlighted.
- **Retro games on a server keep up with their sound again**: a game that does not draw a new image on every frame
  (many PlayStation and Nintendo 64 games, *Final Fantasy VII* at 25 images per second, its movies at 15) streamed
  behind its sound, with fewer images shown than the game drew. Each image now leaves stamped with the moment the game
  drew it, as on the Android app and the desktop app.
- **Buttons that are on hide like the others**: in a game, a button that is on (the on-screen controller, the
  microphone…) now slides away with the game's floating bar after a few seconds. Only rewind and fast forward keep the
  bar up while they run, and a press on the on-screen controller now stops them too, as any key or controller button
  does.
- **A player whose account is cut during a game returns to sign-in**: when an administrator suspended, deleted or
  reset an account mid-game, the game stopped but the player's page stayed on "Stream connected". It now goes back to
  sign-in; a game link opened without an account can still be watched.
- **Network measurement behind a compressing proxy**: the download used to measure your network could be compressed on
  the way, and then reported a speed far above the real one, for "Detect the network" and for the **Auto** bitrate of
  every launch. It no longer compresses.
- **Switch games start again with Eden** when Citron was used before: Eden no longer stops on "Orphaned Profiles
  Detected!". Before each game, the save folders Eden does not know join its profile; when a game was saved on both
  sides, the most recent save stays.
- **"Shut down" in Steam ends the game**: Steam closes cleanly, then the game ends. It used to wait forever for a
  system service the game does not have.
- **The PC app's home screen works with a controller**: B goes back, and the highlight is where you left it.
- **A retro game left paused** ("Quit and pause") no longer stops after 15 seconds.
- **The end screen of a game** puts its message and its Back button at the bottom, no longer over the GameFlex logo.
- **A PC or GameFlex OS takes a federated server's emulator for its own processor**, no longer the phone's version.
- **A federated game shows its players' display names**, asked to their own server.
- **Retro cheat codes in several parts work**: the parts are joined with "+", which the cores understand; a line
  break was ignored. A code is limited to 255 characters.
- **Saved cheat codes show in the game menu** when a game starts. Adding a code no longer erases the saved ones.
- **Two cheat codes with the same name** no longer overwrite each other: a game's codes are kept in one file.
- **The game menu's cheat codes line is greyed out on Dreamcast, GameCube and Wii**: their emulators accepted codes and
  ignored them.

### Security

- **What an admin opens from Settings is now private**: Steam opened from Settings › PC › Steam, and the installation
  of a PC game or of its update. It no longer shows in **Live**, and only the account that opened it and this server's
  admins can watch it (an admin can ask another for help). Members, visitors without an account and federated servers
  can't, even with its link: the video itself is refused. Before, anyone could watch the Steam client: the sign-in QR
  code, or a bank card being entered. A game played through Steam still shows as usual.

## [0.23.0] - 2026-12-06

### Changed

- **The first start asks no password**: from the machine or your home network, GameFlex opens and asks you to create
  your administrator account. `root` becomes a recovery account: it signs in from your home network only, plays no
  game, and only creates administrator accounts; its password stays in `.env` (or the app's home screen).
- **PlayStation 5 games run faster and freeze less** with our KytyPS5 build: their shaders are prepared away from the
  rendering thread (Black Myth: Wukong's first freeze drops from about 10 to 4 seconds, and disappears once its shaders
  are kept), and Final Fantasy VII Rebirth plays, with lighter lighting, at about 23 frames per second.
- **RPCS3 0.0.44-20684 and Lichii build-457**, on the server and on the phone.
- **"This server" is now called "Main"**, in a console's sources, the preset groups and the saves.
- **Your favorites** show each game with its console only.

### Added

- **An on-screen keyboard for controllers**: press A on a text field and type with the D-pad, on every platform.
- **The PC app's home screen has a System section**: pair Bluetooth controllers, choose a Wi-Fi network, restart or turn
  off the machine — shown where the system offers them.
- **The PC app offers the plugged-in disks** when you add a disk: choose one, its name and folder fill in.
- **Windows games, on a new PC console** (experimental): Wine, with DXVK and VKD3D-Proton, or Proton as a second
  emulator, each game in a sandbox without network. A game is installed once for every account from **Settings › PC**,
  with its installer or as a game that needs none; an ISO is read without being extracted, and a game's updates go in
  its `updates` folder. The game always sees an Xbox controller: its **Preset** chooses the controller drawn on screen
  (Xbox, Nintendo Switch 2 or PlayStation) and what each of its buttons sends. Its frame rate shows in the statistics.
- **Steam, on a Steam console** (experimental): sign in from **Settings › PC › Steam** with the Steam app. The games you
  install in Steam join your library, and your friends' servers play them from yours; they are never downloaded.
- **A console without a background image** gets one from the metadata providers, like a game's images.
- **New KytyPS5 settings** (PlayStation 5): the shader compile threads, compiling every shader in the background, the
  largest texture size, the video memory kept free, the textures loaded per frame, and a **1440p** console.
- **A game's Preset** also chooses, for one launch, the game's own settings and the options of its patch.

### Fixed

- **The PC app's update** is written to disk before it replaces the running AppImage: a power cut right after an
  update no longer leaves an AppImage that cannot start.
- **A 1440p stream no longer loses a second every few seconds**: a picture from a recent console can now weigh up to
  64 MiB (a 1440p key frame went over the old limit, 1 MiB, and cut the link).
- **A controller only gives up its own place** from the game menu: controller 1 no longer disconnects controller 2.
- **The D-pad reaches every switch**, in Settings and in the game menu: it no longer skips the switches under a narrow
  button, no longer jumps to a panel's close button while the panel scrolls, and no longer stops on the hidden boxes
  of a segmented choice.
- **The image search shows its search field** again: a console's images, a game's images, the Remote Play background.

## [0.22.2] - 2026-11-30

### Fixed

- **The Android app's Join a server field** gives a generic example address, no longer one of our own network.

## [0.22.1] - 2026-11-30

### Changed

- **The shader compilation wheel** is 40 % smaller, and PlayStation 5 games show it too: KytyPS5 no longer draws its
  own in the picture, so it is out of the video stream and keeps turning while a game is stalled.

### Fixed

- **A patch from the official source** was readable by GameFlex only: its folder and files now belong to the library's
  owner, readable like the other patches.

## [0.22.0] - 2026-11-30

### Added

- **Hide the games of a disk**: **Settings › Application › Disks** has a switch per disk, like the one per federated
  server. Turned off, its games leave your library for your account, on all your devices; the Catalog and the console
  settings still show them. A game also on a disk you show stays, from that disk.

### Changed

- **More disks of games are declared by one line each again**: `<the disk's folder>:/mnt/<name>` in the
  `gameflex-kernel` service of `docker-compose.yml` (see [Storage](docs/storage.md#more-disks-of-games)), kept by
  `./launch.sh update`. A disk not mounted when GameFlex starts shows as *Missing*.
- **Settings › Federation**: after **Sharing**, a **Start sharing** section (**Create a new access**, **Join a server**)
  and **More › Pending shares**. A new access is created by **Pairing code** (the default), **QR code** or **Token** on
  one page — the pairing code's own page is gone —, and **Join a server** uses the same three words and starts with
  the pairing code too, as does signing in with your account on a federated server.
- **Pairing codes** have no discovery mode switch anymore: creating a code opens it, for five minutes or until the code
  is used or cancelled. The six digits show without a space, so they paste as they are.
- **Settings › Profile › Federation** has two links: **Connection to federated servers** (each server says
  *connected • last use* or *sign in*; connected, its page shows what it announced and **Sign out**) and **My account
  to a federated server**. **One token per connection**: each server or device that plays here with your account has
  its own connection — created by pairing code, QR code or token, with a name and a duration —, which is
  extended, regenerated or revoked alone; unused invitations wait under **Pending connections**. The single account
  token is gone: devices that played with it create a new connection.
- **A delivered access** shows only its games, metadata and last use under **Details**; **Console access**, **Remote
  rights** (remote administration), **Remote uses** (metadata providers, relaying) and **Relay federated servers** have
  their own sections. A joined server shows its graphics card and its video memory on two lines.
- **PC Ports is not a console anymore**: a port is a way to launch a PS5 game. The game's **Preset** lists it with
  the emulators, as *AstroHybrid (streamex - ports)* (*ports-mobile* for a port that runs on the phone), greyed out
  when it does not accept that copy. The game keeps one sheet and one play time.
- **Stream settings**: 360p is gone; the resolution is chosen with buttons, like the frame rate. In the game menu,
  **Video** comes before **Sound**.
- **AMD graphics cards** are named by their model (*AMD Radeon RX 6700 XT*), not only *AMD*.
- **PlayStation 5**: the emulator package moves to KytyPS5 of 2026-11-22 with our fixes; *Final Fantasy XVI* plays,
  with its **Patch** from the official source (the game's page in **Settings › Consoles › PlayStation 5 › Games**).

### Removed

- `GAMEFLEX_DISKS` and the disks folder: declare each disk by its line instead.
- **Settings › Resources ›** a disk **› Disk enabled**, and unplugging a disk while GameFlex runs.

### Fixed

- **Installing an emulator from the official source** failed for most recent consoles ("does not match its index"):
  the list of packages no longer matched the files it points to.
- **On a public page, a game from a federated server added by a local address** (192.168.x.x) made the browser ask
  for access to the local network: your server now relays that server.
- **Scrolling the home screen with a touchpad** did not turn the page.

## [0.21.0] - 2026-11-28

### Added

- **Unplug a disk**: **Settings › Resources ›** a disk **› Disk enabled** turns a disk off — GameFlex stops using it,
  its games leave the lists, and it can be unplugged; GameFlex refuses while a game in progress plays from it. Plugged
  back in, it shows up by itself, and its games return once it is turned back on.

### Changed

- **More disks of games are declared by one folder**: mount them inside one folder of the server's computer, one mount
  point per disk, and set it as `GAMEFLEX_DISKS` in `.env` (see [Storage](docs/storage.md#more-disks-of-games)). The
  `<folder>:/mnt/<name>` lines of `docker-compose.yml` are no longer read: move such a disk into the disks folder.

### Fixed

- In a game played on a federated server, the controller keeps its button mapping and its on-screen layout.
- A device is no longer signed out by a page still open from before a password change, nor by a Remote Play error.

## [0.20.0] - 2026-11-27

### Added

- **Several controllers on one device**: every controller plugged into the same device takes its own place,
  **Alex (Pad 1)**, **Alex (Pad 2)**…, in order; a controller without a place waits for the next one. The game menu's
  **Connected controllers** gives one's place up; **Settings › Gamepads › Connected controllers** enables them, numbers
  them and sets their buttons. Not for Remote Play.

### Changed

- **Federation**: an access's sheet reads the same on both ends (what it opens, remote administration, the relay, the
  relayed servers as a list), and **May relay me to its devices** can be set when creating an access.
- **Settings › Consoles** shows every console by default; a list keeps its search when its filters shorten it.
- **Signing in to a federated server** with a token says it worked.
- **Lists** write each item's details as coloured text, joined by « • », instead of badges: green when active, red when
  off or empty.

### Fixed

- A relayed server can be hidden in **Settings › Application**.
- On the phone, the second player of a retro game feels the rumble.

## [0.19.0] - 2026-11-26

### Added

- **Relay a friend's server to your devices**: on the access you give a device, **Relayed servers** chooses, server by
  server, which of your joined servers it also sees; the friend allows it with **May relay me to its devices** on the
  access they gave you. The device sees and downloads their games through your server; a relayed server shows a relay
  icon next to its name. Playing on it, and its Remote Play consoles, still need the device to join it directly: its
  play button says **Relay disabled**.

### Changed

- **Creating a member**: the administrator chooses, in **Settings › Members › New member**, between giving the
  password (**By an invitation link** off) and sending an invitation link where the member chooses it.
- **The clock** sits to the left of the two header buttons.
- **Android app page**: the installation steps give way to its guide.
- **Joining by pairing code**: choosing a server found on the local network fills its address and puts the cursor in
  the code field; **Search again** sits in its own **Search** section.

## [0.18.0] - 2026-11-26

### Added

- **Two-step verification**: in **Settings › Profile › Two-step verification**, turn on a six-digit code from an
  authenticator app (Google Authenticator, Aegis, 1Password…) on top of your password, with ten single-use recovery
  codes. An administrator can require it for a member (**Members**, the member's page) or for every account of the
  server (**Members › Security**), and can reset it for a member who lost their phone. Tokens, pairing codes and
  federation are not affected. Its key lives in a new `keys` folder of the library, apart from the databases: add the
  `keys:/keys` volume to `gameflex-credential` when you update from the Docker Compose file.
- **GameFlex on a Linux PC, without Docker**: `GameFlex-x86_64.AppImage`, in each Release. It opens a window on its
  console, like the home screen of the Android app: start or stop the server, its port, the GameFlex folder, other
  game disks, the root password, **Invite**, **Join a server** (another GameFlex in the same window), and **Update**
  (it downloads the new AppImage, checks it and restarts on it; tools such as AppImageUpdate can also update it by
  difference). Closing the window stops GameFlex; `--no-window` runs it as a server without a screen. Retro consoles
  play on a PC, and so do the recent consoles: **PlayStation 3, 4 and 5, Xbox, Xbox 360, Wii U, Switch and
  Switch 2**. Install their emulator from **Settings › Emulators** (the AppImage carries none); they run on the PC's
  own graphics driver, with sound. Without `/dev/uinput`, the Xbox 360 has no controller on a PC yet, and a PS4 game
  must be unpacked (a `.pkg` is not yet).
- **The closed binaries in each Release**: the video gateway, Remote Play, streamex and the PC program, as
  `*-x86_64.tar.gz` archives under the binary license, so that anyone can build their own AppImage with
  `tools/appimage/` of this repository.
- **The interface in each Release**: `gameflex-interface.zip`, the web interface of the version, to change it and load
  it back in the Android app (**Install from a .zip file**). **Back to the APK's interface** downloads the one that
  matches the app; the app keeps its own copy.
- **External resources**: **Settings › Internal/external resources** reads the games of Samba, WebDAV, kDrive, FTP and SFTP shares; they
  join the catalog and can be downloaded. This replaces the separate `gameflex-federation` service (see Removed).
- **Voice chat while playing**: in the game menu, **My microphone** and **Hear the others**; the owner decides whether
  spectators may talk.
- **Send to the TV, on every platform**: the ID of your Google Cast receiver is set in **Settings › Google Cast**,
  with the receiver address to register at Google (it is no longer a build-time variable:
  `GAMEFLEX_GOOGLECAST_APPLICATION_ID` is not read anymore). Games offer **Send to the TV** from Chrome on any server,
  from the Android app, and from the PC window, which opens the cast page in your browser.
- **1440p and 120 fps streams**, in a console's stream settings. Remote Play stays within the console's own modes
  (up to 1080p and 60 fps). RPCS3 gets a 200 % resolution scale and a 120 frame limit, KytyPS5 a 1440p render height.
- **Controller**: the d-pad moves through the header too (left and right), next to L2 and R2. The game menu opens with
  **Home** for a retro game (the game pauses while the menu is open), and with **L2 + R2 + Home held for two
  seconds** for the other games, where Home belongs to the game.
- **The clock** shows on every device, next to the settings button.

### Changed

- **New settings pages**: every section says what it is for and has its colour, a form saves with its own button and
  answers in a dialog, long lists can be searched and paged, and every page has its guides. The texts were rewritten
  to say what each setting does.
- **Notifications**: the last ten on **Live** and the last five in the game menu; a request (a controller, an
  invitation) is answered right on it, and a finished notification goes away by itself. Spectators come and go
  silently.
- **The game menu closes after an action** (a switch, a save state, a disc, the video quality…), except inviting, the
  QR code and asking a player for their controller.
- **Default stream: 720p at 60 fps** for every console.
- **Server configuration moves into the settings**: the server name, the players and the limits of each recent console,
  and the GPU are set in **Settings › Server configuration**. `GAMEFLEX_SERVER_NAME`, `GAMEFLEX_MAX_PLAYERS`,
  `GAMEFLEX_CONSOLE_LIMITS` and `GAMEFLEX_GPU` are not read anymore: set them again there after updating.
- **Account tokens**: each member turns on their own token.
- **KytyPS5** follows its upstream of 2026-11-22, with GameFlex's changes on top.

### Removed

- **The `gameflex-federation` service**, its volume and its `GAMEFLEX_FEDERATION_ROOT_*` variables: external resources
  are part of GameFlex now. Remove the service from your Docker Compose file when you update.
- **Zelda 64: Recompiled** and the page that created a port.
- **The mirror** (`GAMEFLEX_MIRROR_URL`): emulators, BIOS and patches come from their official sources, a federated
  server or your own files.

## [0.17.0] - 2026-11-20

### Added

- **Manage your server from another GameFlex**: with **Remote administration** on the access of one of your devices,
  your administrator account manages your server from that device: **Settings › Federation › Joined servers**, your
  server, **Shared with you as an admin** opens its **Members**, **Federation**, **Consoles**, **Remote Play**, **Logs**
  and **Rescan everything**, under its name in orange. Off by default, it is set access by access, so a TV that others
  use can stay on playing only, and your server logs each change made this way.

### Changed

- **Remote rights**: an access's **Also share my metadata providers** is now **Remote metadata providers**, in a
  **Remote rights** section with **Remote administration**, on the access and when you create it, from **Create a new
  access** or a pairing code.
- **Create a new access** starts with **Share with**: **Classic token** or **QR code**, instead of the **Rather the
  address and the token** switch.

## [0.16.1] - 2026-11-19

### Added

- **A controller tile** at the top of the game menu: **Take the controller (2/4)** shows which one you would get, **No
  controller left** when every place is taken; with two tabs or devices of your own, **Release the controller**
  on the one that plays and **Get the controller back** on the other.
- **Each notification says when it happened** (*5 seconds ago*).
- **Remote Play: put the console to sleep, then quit**: **Quit the game** offers **Put the console to sleep, then
  quit**. You watch the console go to sleep, and the game ends once it is off. **Quit and end the game** is gone from
  Remote Play: this choice does it.

### Changed

- **Notifications show two per page**, and the subtitles of the settings and menu lines are a little smaller.
- **Quitting while others play** starts on **Quit and leave the game running**, so their game goes on.
- **The controller changes hands only after a request**: **Lend my controller** and **Give my place**, which chose a
  spectator without asking, are gone from the menu.

### Fixed

- **The one who asked for a controller is told when it is handed over.**
- **Remote Play: a game ends by itself when the console is turned off.**
- **Remote Play: after lending your controller, getting it back works again**: its buttons stayed dead.

## [0.16.0] - 2026-11-19

### Added

- **Players, in the game menu**: one line per controller of the console, with who holds it and for how long, or a free
  place. Signed in and watching, touch a player to ask for their controller, or a free place to join the game.
- **A bell instead of pop-ups**: a request for your controller, someone joining or leaving, the answer to your own
  request ring a small bell at the top right of the game, without covering it. The **Notifications** section, at the
  top of the game menu, keeps them for the whole game, five per page; a request is answered from there.
- **Rewind and fast forward on screen**: on a retro console, two buttons at the bottom left of the game turn them on
  and off while you watch the game, without opening the menu.
- **Edit the game's page**: from a game's page in the library, **More**, for an administrator; and back, **See its page
  in the library** from **Settings › Consoles › Games**.
- **Delete a report** from a game's status history: touch it in **Fix the information**; the status follows the
  reports left.
- **Two statuses**: **Playable with a patch** and **Graphical glitches**. **Settings › Consoles › Games** shows each
  game's status and filters by status.
- **PlayStation 4: EA Sports FC 27 plays its matches**, with its patch, and **FIFA 22** no longer stops during a match
  and draws its pitch right.

### Changed

- **The on-screen controller is at 40 % opacity** by default.
- **The GameFlex name leads to Live**, with the number of games and invitations; the **Live** tab is gone.
- **The game menu**: **Save states** moves to **Game**, rewind and fast forward to the screen, and **With others** is
  now **Invitation**.
- **The texts over the game** (**You are watching this game**…) fade out like the menu button.
- **A game's page shows the note of its status** under the badge.

### Removed

- **Ask for the controller**, in the game menu: the **Players** section does it.

### Fixed

- **Live shows display names**, not account names.
- **Emptying a status note removes it** from the game's page; an older note no longer shows instead.

## [0.15.0] - 2026-11-19

### Added

- **Switch a console off for everyone**: **Settings › Consoles**, a console, **Console enabled**. Turned off, nobody
  launches it on your server, members and friends alike, for instance while your computer needs its graphics card.
- **Choose the consoles of a delivered access**: **Settings › Federation › Delivered accesses**, an access, **Console
  access** — the same switches as a member's (all the retro consoles, each recent console, each Remote Play console).
  A friend's server only launches what its access includes, on top of its players' own accounts.
- **A switched-off console says so**: its games show **Console disabled** instead of **Play**.
- **Take the controller back on another device**: opening your game on your phone while your computer holds the
  controller asks the computer to release it; without an answer within 15 seconds, it stays where it is.
- **Discovery mode leads to the forms**: while it is on, **Create a new access** and **Pairing code** show right under
  it.

### Changed

- **Settings › Profile › Federation › See my connection token** (it was **Create my token**, although the token exists
  already).
- **A refused request for the controller is said to the one who asked**, who was not told before.

### Removed

- **Also share the consoles**, the switch of a delivered access that only showed the Remote Play consoles: they show
  with the games now, and **Console access** decides what can be launched.

### Fixed

- **gameflex-federation no longer reports itself unhealthy**: its health check looked at the wrong port.

## [0.14.2] - 2026-11-18

### Fixed

- **The documentation follows the interface again**: the recent consoles' emulators are installed from **Settings ›
  Consoles**, on each console's page (there is no **Settings › Emulators** anymore); `GAMEFLEX_SECRET` encrypts the
  metadata providers' keys, no longer network shares; gameflex-federation's games show only in the catalog.

## [0.14.1] - 2026-11-18

### Fixed

- **The list of tested games in the README**: Grand Theft Auto V, Kingdom Hearts III and Final Fantasy XV Pocket
  Edition play on PlayStation 4, and FIFA 22 is not playable yet; the games tried on the phone itself; the recent
  consoles' emulators come from the gameflex-streamex packages.

## [0.14.0] - 2026-11-18

### Added

- **The Android app updates its interface without a new app**: **About › Update › Interface** installs the latest
  interface made for your version of the app (from the `edge-versions` release), or one of your own from a .zip file,
  and goes back to the app's own interface.
- **gameflex-federation makes the sheets of its games**: **More › Metadata providers** takes your IGDB and SteamGridDB
  accounts. A game on a disk that already has its sheet keeps it; the games of a network share, and those of a disk
  without a sheet, get one made by the service.
- **Who uses your token**: **Settings › Profile › Federation › Connections with my token** lists each server or device
  that opened a session with your account token: the name it gives itself, the account that pasted the token there,
  whether it is a GameFlex server or the app, the address it came from (**From your current network** when it is
  yours), and the first and last time. **Revoke the connections** regenerates the token, to cut someone who should not have it.

### Changed

- **gameflex-federation has the same Federation pages as GameFlex**: **Delivered accesses** (invitations with their QR
  code, tokens, pairing codes in discovery mode, each access with when it was last used, and revoking it), with its
  disks and shares under **Internal resources**. A pairing code can be cancelled, and its window says who used it.
  **Also share my metadata providers** lends its IGDB and SteamGridDB accounts to an access, as in GameFlex.
- **The recent consoles' emulators come in streamex packages**: **Settings › Consoles** installs the console's
  package from the [gameflex-streamex](https://github.com/zinosaure/gameflex-streamex) releases (the version tested
  with GameFlex, and for shadPS4 and KytyPS5 our build of it), after checking its fingerprint, instead of downloading
  from each emulator's publisher. A publisher who removes a version or moves no longer breaks the download.
- **A game's patch has an official source**: on its page, **Get it** offers GameFlex's streamex packages first, before
  internal disks and federated servers, for the games whose settings we have tuned.
- **Our builds of shadPS4 and KytyPS5 are patches on the official repositories**: `tools/shadps4/patches/` and
  `tools/kyty/patches/` (`patches-phone/` for the phone), applied by `build.sh` to the official source at a pinned commit.
- **The Android app learns its emulators' versions from the same index**: it reads the streamex packages' index when it
  starts and before installing an emulator, installs the version listed there after checking its fingerprint, and keeps
  the last one it knew when offline. A new emulator package no longer needs a new app.

### Fixed

- **The games of gameflex-federation only appear in the catalog**: the service only lends its games and their files
  to download, so its games no longer show as playable in the console menus or the home screen, and its patches,
  settings, BIOS, emulators and sheets stay in the catalog (**Settings › Games**).

### Removed

- **Adding a network share directly to a GameFlex server or to the app** (WebDAV, kDrive, Samba), a feature without a
  screen since the old interface left: shares go into **gameflex-federation**, which every device and server joins
  like a friend's server. The shares registered the old way, and their cached listings, are deleted at startup.

## [0.13.1] - 2026-11-18

### Fixed

- **The on-screen controller in portrait sits lower**: it no longer covers the compact performance view and the
  « GameFlex » line under the video, on phones whose visible screen is shorter (in the Android app, for one).
- **The touchpad of the PlayStation controller in landscape is a little narrower** (345 px instead of 360): it no longer
  almost touches the buttons beside it.

## [0.13.0] - 2026-11-18

### Added

- **gameflex-federation**, a new service in `docker-compose.yml` (port 10206): one address that shares a library with
  every device and every GameFlex linked to it — games, emulators, BIOS files, patches and emulator settings. It runs no
  game, so a NAS or a small computer can host it, on its own with `./launch.sh federation`. It shares your library
  folder, other folders you add to its volumes, and network shares (Samba, WebDAV, kDrive, FTP, SFTP); its page lists
  them under **More › Resources**. Devices join it with a token, an invitation link and its QR code, or a pairing code
  in discovery mode; **Connections** lists them, and **More › Logs** shows what it did. Its code is open source, under
  `src/microservices/federation/`.
- **A game found in several places shows its sources**: on a federated game's page, **Sources** lists where it is, the
  recommended one first (an internal disk before a network share; Samba or WebDAV for a big game, FTP or SFTP for a
  small file; then the fastest), and you can choose another one before you copy it.

### Changed

- **Two new settings in `.env`**: `GAMEFLEX_FEDERATION_ROOT_PASSWORD` (required) and `GAMEFLEX_FEDERATION_ROOT_USERNAME`
  (default `root`), the account of gameflex-federation's page. `./launch.sh setup` asks for them, and `./launch.sh` or
  `./launch.sh update` makes up the password, and shows it once, for a `.env` that has none.
- `./launch.sh update` keeps the disks you added to gameflex-federation, as it keeps those of the kernel.
- **The Android app downloads its emulator packages from their own repository**,
  [gameflex-streamex](https://github.com/zinosaure/gameflex-streamex/releases/tag/phone-emulators), the same packages
  as before.

## [0.12.0] - 2026-11-17

### Added

- **The Android app shares like a server**: catalog tokens, federation accesses given to other servers, and its Remote
  Play consoles lent to them — a lent console is for every account with a valid token there, as on a server.
- **The Android app looks for its updates by itself**, when its home screen comes back: *Update* shows the version and
  its date on two lines, and an orange exclamation mark when a newer one exists.
- **A second, smaller stream for every game**: a game launched in 1080p also offers 720p and 540p, one in 720p offers
  540p, at the frame rate it was launched with. The top one follows the emulator's own settings. *Auto* moves down a
  step when the network weakens, and back up when it is steady.
- **Invisible sticks** (**Settings › Controllers › This device**, and the game menu): the on-screen sticks are only
  drawn under your thumb while you use them.
- **L3 and R3 on the on-screen Switch, Switch 2 and Wii U controllers**, and ZL from a physical controller.

- **Pairing codes**: join a server, or sign in with your account there, by typing six digits that the other server
  shows, instead of passing a link or a token around. A code works once, for 2 minutes, and only while its server (or
  your account) is in **discovery mode**, which lasts 5 minutes and can be extended. In discovery mode, a server shows
  itself on the local network, and *Join a server* lists the servers found there; you can always type an address
  instead. Five wrong codes close discovery mode. Invitation links, QR codes and tokens work as before.
- **Watch a federated server's games without an account there**: *Live* now shows the games running on every federated
  server, even one where you have not pasted an account — those only offer **Watch**. The tab's counter counts them too.
  A server shares its running games with whoever holds its link, and updates them as they start and end.
- **Watch a game from its link, signed in or not** (the public watch page, also what a Chromecast shows): the video,
  with a short menu — information, sound, fullscreen, the link and QR code to invite others to watch, the video quality,
  and Quit. No controller, no saves, no cheats.

- **Your favorites on Live**: under the live games, *My favorites*, ten per page, each opening its game's page in the
  library; a favorite whose game is gone opens its page in *My favorites*, which says why. With none yet, the box stays,
  with a greyed line and a link to the Catalog.
- **Settings › Invite**, for every account: this server's address, to open GameFlex on another device — a QR code to
  scan with a phone's or a tablet's camera, and the link to copy. It creates no account: everyone signs in with their
  own. A phone that is on no network says so instead of showing a link nobody can open.
- **A download queue for games**: games downloaded into the library from a federated server wait their turn and download
  one after the other, in the order asked for. Each shows its place in the queue on its page and in the source's list;
  **Live › Downloads** lists them all, the running one with its progress; **Remove from the queue** or **Cancel** stops
  one. The server keeps the queue, so you can close the page. Emulators, BIOS files and patches still download at once
  on a server; the Android app downloads one thing at a time.
- **Settings › Profile › Federation** (it replaces *Token*): **Create my token**, and **Sign in at federated servers** —
  each user pastes the invitation or the token of their own account at a federated server (a valid one lets them play
  on its consoles), and sees which account they play under there.
- **Download the metadata into the library** (a federated game's settings page, **More**): its sheet alone — texts and
  images — copied into your metadata under its game id, without the game. A game already here is refused; a server
  running an older version does not lend its sheets yet.
- **Choose which federated servers' games you see** (**Settings › Application › Federated servers**): one switch per
  federated server, on by default, a server added later too. Off, its games leave your libraries and their counts on
  every device you sign in on — the choice is kept with your account. The Catalog and **Settings › Consoles** still show
  every game.
- **Guide sections**: the settings pages that explain something (Controllers, a pad layout, Remote Play and adding a
  console, Consoles, an emulator's settings, Internal resources, Cache, Logs, Rescan everything, Android app, a token)
  link to the matching guide of the public repository, at the right heading.
- **The catalog** (**Settings › Catalog**, a tile at the top), for every account whatever its role, even one that
  cannot launch a console: every game of this server (its library and its internal disks) and of your federated servers.
  Search by name; filters for your favorites, the sources, the status, a minimum size and the consoles. A game's page
  shows its information, a **Download** section — the game and its metadata (its `metadata/<console>/<game id>/`
  folder as a `.zip`), both downloaded by your browser — on the Android app, in the phone's browser —, never into the
  library — and a **More** section: its sheet in the library, its saves, adding or removing it from your favorites. A
  federated game's metadata archive is read at its server (a server running an older version does not lend it).
- **Favorites**, per account: they follow you on every device. Add or remove one from a game's settings (the gear,
  section **More**) or from its page in the catalog. **Settings › Profile › My favorites** lists them, a federated
  server's games included: a favorite opens the game's page of the catalog, the same one. A favorite whose game is gone
  (removed, its console removed, its server no longer federated) says so, and can be removed.
- **See its saves**, on a game's page in the catalog and in My favorites: the game's page in **My saves**, on this
  machine or at its federated server under your account there; greyed out, with the reason, when it has none or when
  your account token for that server is missing.
- **A note on a backup** (**Settings › Profile › My saves › Backups**): why you set a save aside, and when. It is
  written when making the backup (*Backup* now opens a small form: an optional note, then *Back up*), shown in the
  backups' list and on the backup's page (the note, when it was written, by which account), and edited or removed with
  *Write a note* / *Edit the note* in its *More*. It is kept in a `note.json` beside the backup, and goes with it when a
  newer backup (or a restore) replaces it, or when the backup is deleted.
- **Federated servers are a source for your own games' metadata** (chantier 57): **Choose an image** offers, after
  IGDB, SteamGridDB and libretro, the images of the same game (same identifier) or of a game with that title at each
  federated server; **Not the right game?** has a group per federated server, and picking one of its games copies its
  sheet and images into this server, where they stay when it goes offline (**Forget a source › Federated server** removes
  the copy). A game downloaded from a federated server brings its sheet along. **Settings › Metadata provider** shows how
  many federated servers there are.
- **Share my metadata providers**, a new option of a federation access (**Settings › Federation**, when giving access
  and on a token's page), off by default: with it, for a title this server does not have, the other server's search also
  asks this server's IGDB and SteamGridDB accounts. The keys never leave this server; the searches count against its
  quota.
- **A federated game's sheet and images come from its server** (chantier 57): in the library, in Live and on the
  game's page (**Settings › Consoles › a console › Games › a federated server › a game**), its release date,
  publishers, developers, genres, series, identifier and images are read at the server that lends it, read-only — they
  are corrected on that server. When the server refuses our token, does not answer, or runs a version that does not lend
  sheets yet, the page says so, and nothing is taken from this server's own providers instead.
- **The Android app shows a federated game's sheet and images too**: the covers in a federated server's game list, the
  background and logo of the game in the library, and its information (the gear, its settings page) are read at the
  server that lends them, with the same access as its games. A server running an older version does not lend them yet,
  and the app says so.
- **The Android app has its own metadata provider** (**Settings › Metadata provider**, back on the phone): its own IGDB
  and SteamGridDB accounts, kept on the phone. Its own games get their sheet and images (what the game carries,
  libretro, then those accounts), written next to them — in the app's library when *Write the metadata to the game's
  disk* is off —, and every gesture of a game's page works there too: correct the text, choose an image (its federated
  servers are offered after the providers), *Not the right game?*, forget a source, reset, and *Metadata without a
  game*.
- **The Android app has its consoles' background images**: the strip behind a console and its **Appearance** (**Settings
  › Consoles › a console**), filled from the phone's own metadata providers (libretro without an account, then its IGDB
  and SteamGridDB accounts); an image is replaced from a search, and **Reset the default images** downloads them again
  from those providers. They said *Not yet on this device*.
- **A console with no background image shows those of your first federated server**: when its folder has none — no
  image dropped by hand, and nothing found by the metadata providers (no account, or a console libretro does not have)
  —, its strip and its **Appearance** show the images of the first federated server, in the order of your servers, that
  lends some, and say where they come from; they are read at that server, nothing is copied. A server that does not
  answer, refuses our token or runs an older version is skipped. Replacing an image, or resetting them, acts on this
  device's images.
- **What the server writes to its logs** (**Settings › Logs › What gets written**, administrators): the kernel log on
  or off; when on, its levels (Debug, Info, Warn, Error) and *HTTP requests* apart, whatever levels are on; game
  session logs on or off; the reports players send from an error screen (`reports.log`) on or off — off, *Report the
  error* is no longer offered. Applied at once, without a restart, a running game included; only the files change, the
  services' output (`docker logs`) shows everything as before. By default the kernel log writes Info, Warn and Error but
  not the HTTP requests, which made up nearly all of a day's file, and game sessions write their logs.
- **The launcher keeps what the current interface had** (chantier 56):
  - a game status now takes a **note**, and the game's **history** of reports (status, emulators, note, who, when,
    emulator versions) is listed under it (**Settings › Consoles › a console › Games › a game › Information**);
  - the **status of a whole console**, which every game without its own takes (**Settings › Consoles › a console ›
    More › Console status**);
  - a **federation invitation link opened in a browser** (`/invite/<code>`) shows where to paste it, signed in or not;
  - a console's warnings (still experimental, heavy games, firmware, the GPU of the machine that will run it) are in
    the **Information and settings** panel of a game;
  - a **minimum size filter** and an optional **heaviest first** order in the games list of a source, to find the
    heaviest games before deleting them.
- **On the phone**, the launcher follows the phone's rules: only an administrator starts a game, a recent console
  needs its emulator on the device, and a game download opens in the phone's browser.
- **Member invitations** (**Settings › Members**, administrators): a new member is created without a password; the
  administrator gets a one-time link (`/join/<code>`, valid 24 hours, with its QR code) and the member chooses their
  own password on the launcher's public join page, then is signed in. A pending member's page shows the link's
  expiry and author, and *New invitation link*; the members filter *Invitation accepted* works.
- **Password reset by an administrator** (**Settings › Members › a member › Danger**): every session of the account
  ends on every device, its running games end, and a new link lets the member choose a new password.
- **Log out other devices / all devices** (**Settings › Log out**): two new rows next to *Log out*, each with a
  confirmation. *Log out all devices* also ends the account's running games (saved), like a reset; *Log out other
  devices* and changing your password leave them running.
- **Metadata without a game** (**Settings › Consoles › a console**, administrators): the metadata folders, on the server
  and on each internal disk, that no reachable game carries any more — a removed disk, a deleted game —, each deletable
  after a confirmation; the server checks again before deleting, and never touches a console's own images.
- **A new web interface** (the launcher of the previous notes, now named edge), at the web address itself
  (`GAMEFLEX_PORT`) — it replaces the previous interface, see *Changed*. Tabs Live, Retrogaming, Streamex and Remote Play; one console per
  screen and one game per screen, scrolled vertically (finger, wheel, Up/Down); a search panel
  with source and status switches and a paged game list; a game settings panel (preset — disc,
  emulator, BIOS —, stream, saves); *Continue* when the game has saves, *Resume* when one of your games is
  running (any other game is then greyed out). Built for the gamepad: L2/R2 walk the header,
  A plays or opens, B goes back, X searches, Y opens the settings, Start goes to Live, Select
  opens the settings; a shortcuts panel shows the buttons of the connected pad or keyboard;
  optional navigation sounds. *Play* opens the launcher's own game page: the picture, the
  on-screen pad, and a menu (L2 + Home held 3 s, Escape or the round button) with the players,
  the saves, the stream settings and *Quit*. Friends' games and Remote Play devices open there too. Its settings are pages, each with its own address (a
  link opens it, a reload keeps it, B goes back one level), in a centred box, their sections in
  cards; a list row only opens its page, where its actions are; the forms, the searches and the
  pagination are those of the current interface; buttons and fields share a 3 px corner.
- **Game information**: publisher, developer, genre, release date and series, from the
  libretro-database for retro consoles (downloaded once per console, no account) and from IGDB
  once its account is entered in **Settings › Metadata**. Kept on the server's disk, so they stay
  visible offline once fetched.
- **Multi-disc games are grouped**: the game list tells which entries are the discs of one game
  (`[Disc1of4]`, `(Disc 1)`, named discs such as GDI/NOD) and which series each game belongs to.
- **A game's status and release date in the launcher** (**Settings › Consoles › a console › Games › a game › Fix the
  information**, administrators): a *Status* section, one choice per emulator of the console (*Playable*, *Crashes in
  game*, *Not playable*, *Untested*), shown at once on the game's sheet and in the library's search; the release date
  is either *The year only* (a list of years) or *The full date* (a calendar).

### Changed

- **Game and console statuses are kept in the database**, on a server and on the Android app, instead of one file per
  console (`status/<console>.json`). The files are moved into the database at the first start, then removed.
- **The Android app downloads its emulator packages from the project's GitHub Releases** (`phone-emulators`), its
  official source, whatever server it was built for.
- **Emulators updated**: RPCS3 0.0.43-20607, Xenia Canary `f9431eb`, the Eden nightly of 2026-11-17 (`d85bad8924`) and
  Lichii build-316 (Switch 2), on the server and in the Android app (RPCS3, Eden, Lichii, and KytyPS5 with the touchpad
  fix). Download them from **Settings › Emulators**. Citron stays at its current version.
- **The on-screen controller, redrawn**: the sticks are always floating — touch anywhere in the lower part of the
  screen, under the buttons, and the stick starts there; the buttons sit higher, the menu row lower; in landscape, the
  PlayStation touchpad takes most of the middle of the screen. The button opacity goes from 1 % to 100 %.
- **The game menu button sits in the bottom right corner, and opens by sliding it to the left**: a tap does nothing, so
  a thumb on the screen never opens the menu by accident. It fades to 10 % while you play, and stays there to be grabbed.
  Escape, Enter (with a controller) and L2 + Home still open the menu.
- **The Android app's settings pages**: *Guide* and *Good to know* are plain text sections, as on a server; *How it
  works* moved into the Guide; *Root account* shows the root account and how many administrators and players there
  are, and says to sign in as root first when there is no administrator; the GameFlex banner shows **Open**.
- **Portrait, half screen** can only be chosen with a physical controller connected.
- **The Android app's home screen looks like GameFlex's settings**: GameFlex at the top, with a controller button that
  opens GameFlex itself, as does the GameFlex banner below it (both greyed out while the server is stopped); four tiles —
  *Start / Stop the server*, *Restart*, *Invite to join* (the phone's address as a QR code and a link, *Share the link*)
  and *Join a server* (scan or type a link; the servers you joined, to open again or remove); then *Storage* (*Location*,
  *External disk*), *Root account* (reset the root password, shown once with *Copy*), *About* (*Update*, and *The
  phone*: its model, processor, memory and GPU, and whether it can run the recent consoles), and the settings' footer.
  Each line opens its own page; the Back button comes back. Removing a disk or a joined server now asks first.
- **The default stream is 540p at 30 frames per second, for every console**: retro games, recent consoles and Remote
  Play, on a server as on the Android app, whenever nothing is chosen. It was 720p at 60 for Remote Play and recent
  consoles, and the console's own size at 60 for retro games. The choice is still kept per console in each browser.
- **An automatic bitrate now follows your network**: at each launch, your browser measures its throughput to the
  server that runs the game — this one, or the federated server it starts on — for a second at most, and the stream
  takes 60 % of it (between 0.5 and 15 Mbps), kept for the whole game. It was a fixed bitrate (per resolution for Remote
  Play, 10 Mbps on the Android app). The stream panel's fields each say what they change.
- **The video stream choice** (a game's menu › Video) shows its three options as cards, each with its icon and what it
  does: *Automatic*, *Current stream*, *Low quality*. A multi-disc game's discs are chosen the same way.
- **A federated game's settings** (the gear): *Forget my token* is gone — the account you play under at its server is
  managed in **Settings › Profile › Federation**, which the section *At <server>* now links to.
- **Remote Play stream settings are each user's choice**: a Remote Play console's gear (on the Remote Play screen)
  opens the same stream panel as a game's (resolution, frame rate, bitrate, network auto-detection), for every account,
  and for a federated server's console as for one of this server. The choice is kept for that console in this browser
  and sent with each connection, and the server checks it. With no choice, the service's defaults (720p, 60 FPS, auto
  bitrate). **Settings › Remote Play** no longer sets the stream.
- **Settings › Federation** (administrators) now only creates the connection between servers, and starts with two
  lines: **Delivered accesses** (the friends this server shares its games and consoles with; **Create a new access**,
  **Pending delivered accesses**) and **Joined servers** (the friends who share theirs; **Join a server**). A joined
  server's page shows its information in sections (the server, with its address opening in a new tab; its machine;
  what its access opens); an access's page shows **Games**, **Consoles** and **Metadata**, each *Allowed* or *Not
  allowed*. Playing on a friend's consoles is set in **Settings › Profile › Federation**. The `alert` boxes are gone;
  section help texts and a **Guide** section explain federated servers and accounts.
- The federation guide (`docs/federation.md`) explains federated servers and federated accounts, and follows the
  current settings.
- **The top bar**: the controller-shortcuts and settings buttons are outlined, and filled while their panel or the
  Settings are open. Next to *GameFlex*, only the *staging* badge of a test install — no more version (it stays in the
  Settings footer).
- **Remote Play**: a console's screen says where it comes from, above its name — *This server*, or the federated server
  that lends it.
- **Settings**: *App home* (in the Android app) moves from *About* to *Session*, next to *Sign out*; the groups only an
  administrator sees (*The server*, *People and sharing*) carry the green administrator badge; the Android app page
  drops *What this build does*, and on a test install its download reads *Download the test version*.
- **No more alert boxes**: why a game cannot start here is the first line of its *Information*; an emulator settings
  file that is missing or unreadable is a *State* line; with no controller, the *Controller* line says *None*; a member
  who cannot be managed here says why in the help of the page's first group; the other notices are a muted line, and a
  refused sign-in a red line.
- **A member's console access saves at each switch** (**Settings › Members › a member › Console access**): no more
  *Save* button; a refused change goes back, with a notice.
- **A game's settings** (the gear): **Download the ROM** is replaced by **Add to my favorites**; downloading a game
  moved to the catalog.
- **My saves starts with its sources**, in sections, like a console's games: *On this server* — this machine (the
  saves your games play), the backups, and the copies a federated server sent you — then *Federated servers*, each with
  your saves there; each source opens its list. Internal disks have no section: saves stay with each account on the
  server, whatever disk a game is on.
- **The phone's log is set from Settings › Logs**, like a server's: *What gets written* shows the one switch the phone
  has, the kernel log, applied at once and kept by the phone's kernel for its next starts. Settings › Logs shows only
  what a host can set.
- **The launcher's Live tab, reorganised**: your game in progress first (*Resume*, and a square stop button on the
  right, after one confirmation), then the other players' live games, shown by their muted live video (*Join* while a
  controller is free, *Watch*; an administrator can stop someone else's game after two confirmations, the second saying
  who is cut off). When no game is running at all, a carousel of five library games that have a picture (*See the game*
  opens its page), or the GameFlex intro picture when the library is empty. Notifications and downloads come below,
  each keeping its box with a greyed line when empty.
- **The web interface is the new one** (chantier 56): the launcher, out of beta, replaces the previous interface at
  the web address — no more second port, no more *beta* badge. It can be installed as an application from the browser
  (its manifest and icons, without an offline cache: nothing plays offline). Signing in again is needed once, and the
  settings this browser kept for the launcher (language, sounds, last tab and console, a console's stream settings)
  start from their defaults; what this browser kept for the previous interface (vibration, screen orientation) carries
  over, and the on-screen pad layouts are kept on the server. Its sources live in the `edge` service
  (`src/microservices/edge`), next to the web front that serves the page in a public install: one service for the
  interface and its front, and the one table of the API domains. The `gameflex-edge` image of a public install serves
  it (a production build, with `build-info.json`), and is built from the repository root. The development stack's page
  port is `GAMEFLEX_PORT`, as in a public install (formerly `GAMEFLEX_WEBAPP_PORT`; `GAMEFLEX_LAUNCHER_PORT` is gone).
- **The Android app carries the new interface** (chantier 56): the page it opens is the new web interface. What the
  phone's server does not do yet — downloading an emulator, a BIOS or a patch, a console's default emulator, game
  artwork and metadata, console backgrounds, cartridge saves — says *Not on this device yet* on its page instead of a
  bare failure. A game download from the phone still opens in the phone's browser.
- **Strong passwords**: a password a person chooses (the join page, **Settings › Profile › Password**) must be 8 to
  20 characters long with an uppercase letter, a lowercase letter, a digit and a special character; the form shows
  each rule as it is typed, and the server enforces the same rule. Changing your password logs out your other devices.
- **Administrators no longer set a member's password**: `password` is refused by `POST` and `PATCH /api/v1/users`.
- **Deleting a member also deletes their saves** (**Settings › Members › a member › Danger**): their whole saves folder
  on the server (retro states and cartridge saves, recent consoles, backups and copies received from federated servers),
  after their running games end; the confirmation says so. Before, the saves stayed on the server. Not yet on the
  phone.
- **The launcher's panels and settings pages, redesigned** ("tiles and groups"): the game menu,
  the game settings and every settings page open with tiles for the most used actions, then
  rounded groups; a button carries a text or an icon, never both. The game menu groups what
  concerns other people under *With others*, and the on-screen stats become one three-way choice.
- **A console's settings in the launcher, on one page** (**Settings › Consoles**, administrators):
  its emulators and its BIOS (installed or not, version, size in MB; the one in use highlighted),
  then its games, its emulator settings and its appearance. An emulator or a BIOS has its page:
  *Use this version*, *Default emulator* or *Default BIOS*, *Delete*; when it is missing, *Get it*
  from the official source or a federated server — each source says whether it has it, and the
  download shows its progress. The tabbed console page and its source selector are gone.
- **A console's games in the launcher, under the console** (**Settings › Consoles › a console › Games**,
  administrators): its sources (this machine, each internal disk, each federated server, with their game counts),
  a source's games, and a game — its information, then its patch, its appearance and its information fixes, each on
  its own page, and removing it. A patch is deleted, or fetched from an internal disk or a federated server; a
  federated server's game downloads into the library; both show their progress. The **Settings › Games** page is
  gone, and remote resources (Samba, WebDAV, kDrive) are no longer a source of games.
- **Images are chosen, no longer uploaded** (**Settings › Consoles › a console › Appearance**, and a game's *Appearance*,
  administrators): a search among the metadata services (IGDB, SteamGridDB, libretro-thumbnails — the last one needs no
  account) lists their images; touching one asks for confirmation, then the server fetches it from that service's image
  host only. A console's strip has eight fixed slots: a free one is filled, a taken one is replaced or emptied; images
  already in its folder beyond the eight are listed as extra, never shown nor erased. A game lists one image per kind; an
  image chosen by hand can be deleted, and *Reset the default images* removes them all. A running download (an emulator,
  a BIOS, a patch, a federated server's game) now has a *Cancel* row under its source.
- **The metadata services in the launcher, one page each** (**Settings › Metadata**, administrators): the list of the
  services the server reads — IGDB and SteamGridDB (configured or not), libretro-database, libretro-thumbnails and the
  game's own files (no account needed) — then a page per account service: its keys (never shown back; an empty field
  keeps its value, only the fields typed are sent) and *Remove this account*, confirmed in a window.
- **The launcher's settings pages, after a round on the phone**: each page opens with the round *Back*
  button and its title, as on a console's games, the breadcrumb below, no line under it; a row says at its
  right edge what it does (a chevron for a page, *?* for a question, *i* for information, an arrow for an
  outside link, nothing for an action done on the spot); lists come first, then *More*, then *Danger*.
  **Federation** has no more tabs: its servers and accesses, then *Join a server* and *Give access to this
  server*. **Resources** only manage the internal disks (remote resources leave the launcher; a disk shows its
  game count under its name). **Credits** name the emulators, their authors, licences and source addresses,
  instead of the console icons. **Application** groups language and orientation under *Appearance*; in a
  browser, choosing a landscape orientation turns fullscreen on and locks the screen, or says the browser
  refused. Navigation sounds also play on touch and mouse.
- **The launcher's members and token pages, after the same round**: **Profile › Token** opens on its details,
  with the real expiry date the server keeps; no duration is pre-selected any more; *Create my QR* moves to
  *More*, *Disable the token* to *Danger* with a confirmation, and the account invitation no longer offers
  *Share*. **Members** puts *New member* under the list, filters it from a button next to the search
  (administrators, players, token enabled; *invitation accepted* is not available yet), marks administrators
  with a green shield and shows only *@username* under each name, like the *My account* card. A member's
  account (username, name, an *Administrator* switch, password) is one group; their console access and their
  saves are pages of their own, and **Settings › Users' saves** is gone. Every list filter (members, the logs'
  period, a log's level, the saves' console) now opens in a side panel from the button next to the search, and a
  calendar day can be picked with the gamepad. **Give access to this server** chooses *rather the link and the
  token* with a switch, under one button. A page header carries no subtitle any more; an empty list keeps its box
  with one greyed row; a group of controls has no dividers, saved or not, and switches carry no icon.
- **A game's sheet no longer says what was changed by hand**: an administrator can always change the metadata folder
  directly, so the sheet, its images and the game list never claim a value was "set by hand". One **Reset the sheet**
  row, on the game's page, brings back what the services give, corrected texts and replaced images alike; *Forget a
  source* starts with no source chosen and no longer offers the hand correction.
- **Settings › Metadata provider** (formerly *Metadata*) has a **Write metadata on the game's disk** switch, on by
  default. Off, the metadata of a game on an internal disk live in the server's folder — useful for a read-only disk,
  such as an NTFS disk on the phone; a game already known there keeps its own. A write refused by a read-only disk says
  so.
- **Remote Play consoles are added, set and removed in the launcher**, **Settings › Remote Play**
  (administrators): the list, pairing (discovery, name, address, PSN account ID, PIN), a console's
  stream settings, waking it, removing it.
- **The launcher's screens, after a round on the phone**: every side panel opens with a round close button on the left
  and its title, without subtitle nor line. A game's settings panel shows its background with its logo or icon on top,
  two tiles side by side — **Preset** (disc, emulator and BIOS in one form) and **Stream** — and, in *Information*, its
  status and, when the libretro-database knows it, its number of players (also shown on the game's sheet). The library
  search keeps one switch per source and per status, all on, and the search bar (a single letter keeps the titles that
  start with it); the letter grid and the series headers are gone, and the games are the paged list of the settings
  pages, each row saying its source, status and series. The **Remote Play** tab is greyed out without a console; a
  console's screen shows one large image chosen in **Settings › Remote Play › a console › Background image**, and its
  button follows the console: *Turn on* in standby, *Play* once online, *Busy · Watch* when someone else plays, greyed
  out when unreachable; its gear shows its information and its stream settings (saved on the server by an
  administrator). Only registered Remote Play consoles have a screen (consoles are registered in **Settings › Remote
  Play** only), and touching a console's image no longer opens or wakes anything: only its buttons act.
- **Quitting a game in the launcher asks for confirmation**, in the launcher's confirmation window: *What to do with the
  game?* — *Quit and end the game* by default, or leave it running, or pause it (retro) — and *Save the state when
  leaving* in its body, then *Cancel* and *Quit*; no second window. *Cancel*, B or a tap outside cancels.
- **The launcher's searchable lists** show the search bar and its result count in a box of their own, a line, then the
  list; the library search panel titles its switches *Sources* and *Status*.
- **The launcher's pages, another round**: pages without an image (Settings, Live) have a soft gradient from the top
  of the screen, under a transparent top bar with the same veil as on the console screens; a page's breadcrumb sits
  under its title, smaller, and a long one wraps instead of being cut; administrators are marked with a green check
  badge. **About › GameFlex** links to the public GitHub repository and each of its documents (README, guides,
  licences, contributing) and shows GameFlex's licence in full; **About** also links to *Buy me a coffee*, and the
  settings footer reads *GameFlex · GitHub · Buy me a coffee*; the *Licence* entry is hidden for now. **About ›
  Android app** explains the installation step by step. **Log out** keeps *Log out* alone, in a normal colour, and puts
  *Log out other devices* and *Log out all devices* in their own group. A disk's consoles (**Resources**) open the
  console's page; **My saves** filters with one switch per console; a console's *More* says *Games*.
- **A console's eight images** (**Settings › Consoles › a console › Appearance**, administrators): *Reset the default
  images* moves to *Danger*, asks for confirmation, and really empties the eight slots before filling them again with
  the default images; slots are only replaced — no more *Free* slot nor *Add an image*.
- **My saves names each game**: a save of a recent console (Switch, PlayStation 3, 4 and 5) shows the title of its game
  in the library or on an internal disk, found by its title ID, instead of the bare ID (`01000EA014150000`); without
  such a game, the title the save gives itself, its ID last. Every line of **My saves** starts with its console, then
  where its game is (the disk, or *Library*), like the other lists; a save's page is titled after its game.

### Removed

- **The per-console Remote Play stream setting** that an administrator set for everyone: its
  `/api/v1/playstation/device-settings/{id}` route, on servers and on the Android app, and the column that stored it
  (dropped when the service starts). A console that was set to another stream (1080p…) starts from the defaults until
  its user chooses.
- **The game in progress and the log switch on the Android app's home screen**: the game is seen and stopped from the
  web interface (home, *Live*), the log is set in **Settings › Logs**.
- **The previous web interface** is no longer served: the new one has taken its address (*Changed*).
- **`GAMEFLEX_FILE_LOGS_OFF`**: the log settings above replace it.
- **The phone's free self-registration** (`Register`), which only tests still called: an account on the phone is
  created by an administrator and joined through its link, as on a server.
- **The game page of the old interface**: the launcher replaces it. The current interface no longer
  plays, watches or joins a game; its game list, its settings and the Remote Play device pages stay.
- **The key test of Settings › Gamepads**, in both interfaces: nobody used it.
- **The custom TURN server**: the **Settings › TURN server** screen (coturn, eturnal, Cloudflare),
  its `/api/v1/turn-config` routes and the encrypted settings behind them, and the
  `GAMEFLEX_PASSPHRASE_SALT` variable. Games use STUN only, as before: on a network that cannot
  reach the server directly, play through the WireGuard VPN.

### Fixed

- **The touchpad of the on-screen controller on PlayStation 5**: KytyPS5 ignored it; a finger, a slide and a click on it
  now reach the game.
- **The Video panel said “0p · 0 fps”** for a retro or a Remote Play game: it now says the stream it really receives.
- **The *Auto* bitrate is capped by the resolution** (1080p 15 Mbps, 720p 6.7, 540p 3.8, 360p 1.7), and *Video bitrate*
  counts the video alone.
- **Sound after reloading a game page, or when watching one**: the picture came back without the sound, and only
  leaving the game and resuming it brought it back. The sound now starts at the first touch, click or key press on the
  page, which says so, and at once in the Android app.
- **The link of a federated game opens that game**: opening the address of a game from a federated server (a link,
  a reload) showed the first game of the library instead when this console also had games here — they arrive first.
  The game page now waits for every source while the requested game has not arrived.
- **A federated account pasted or forgotten in Settings applies everywhere at once**: *Live* and the game page kept
  their own copy of the session at the federated server, and went on using a forgotten account until it expired.
- **The background of a Remote Play console says where it comes from**: when a federated server lends it, its page
  now shows the **Source** line, like the other background pages.
- **Send the link, in the Android app**: during a game played at a federated server, the game menu's *Send the link*
  did nothing — the request for the phone's share sheet went to that server, which does not have it. It now always
  goes to the phone, and when the sheet cannot open, the link is copied (or shown to copy) instead of nothing
  happening. The link of such a game now points to the server that hosts it, where it can be opened.
- **Launching a game no longer leaves the browser's fullscreen**: started from a fullscreen launcher (**Settings ›
  Application › Fullscreen**), the game page exited fullscreen as it opened. A game now keeps the state it finds:
  fullscreen stays fullscreen, and a page that is not fullscreen does not become so on its own. The Android app,
  always fullscreen, is unchanged.
- **The controller-shortcuts panel fits a phone's screen**: a long label pushed its buttons out of the frame; it now
  wraps, and the buttons of one gesture stack when space runs out. Every information line wraps its label the same way.
- **The Android app offers the federated servers again in *Get it*** (an emulator's or a BIOS's page, when it is
  missing): the official source (the core for this device, at libretro's buildbot) and each federated server, asked when
  the page opens, greyed with their reason when they do not have it — it said only *Not yet on this device*.
- **The Android app downloads a game into its library** from a federated server (it said *Not yet on this device*):
  its kernel now serves the download command, one download at a time, with the app's progress and cancelling.
- A download refused by the federated server, or cancelled, no longer leaves an empty console folder in the library.
- A list of several thousand pages (the catalog) no longer turns the page blank after a search: its page selector
  overflowed the browser's stack.
- **A federated server no longer looks offline while its disk wakes up**: before showing a server's games, a phone or a
  server asks it whether its listing changed, and gives it five seconds. The server answered by reading the folders of
  its internal disks every time, and a sleeping hard disk took up to half a minute to wake: the server was then shown as
  *not responding* for a minute, and its games were missing. It now answers from memory, without touching a disk; what
  changes its listing (a scan, *Rescan* of a disk, an import, a deletion, a disk added or removed) moves the date
  forward. What you drop on an internal disk by hand reaches your friends once a list of that disk shows it, or after
  its *Rescan*. A phone serving its games to a friend does the same.
- **A console's library counts, and opens, the games of your federated servers**: its **Library (N)** button counted
  only the games of this device or server, so a phone without games of its own showed *Library (0)*, greyed out, on
  every console, and none of its servers' games could be reached. The count now adds each federated server's games (as
  the copy of its listing counts them), *Show consoles with no games* off no longer hides a console whose games are all
  on a server, a library still reading its servers says *Loading…* instead of *No games found*, and one whose servers
  did not answer says so.
- **The save of a Switch game without its title ID in its name is found again** (« Crash Bandicoot.xci »): the server
  reads the title ID inside the `.xci` or `.nsp` itself — the ticket of a package, otherwise the header of its program,
  with the console keys already installed (`bios/switch/prod.keys`) — so the game's page lists the console save made
  with it. The same ID now names its per-game settings (`patches/switch/<title id>/`) and its metadata folder: the
  folder it had under its library reference moves there by itself, the first time the game is shown, without
  overwriting a folder already there.
- **An empty save folder no longer counts as a save** (recent consoles): a game stopped before it wrote anything used to
  offer Continue instead of Play, and showed a save dated 1 January of year 1.
- **A game's page now offers Resume for the recent-console game you are playing** (Switch, PS3, PS4, PS5, Xbox): it
  used to grey Play out instead, as if another game were running. The server's GPU is also shown by its full name
  (« AMD Radeon 780M Graphics » rather than « AMD ») in a game's settings panel.
- **The kernel log no longer keeps writing to yesterday's file** after midnight, nor to a log deleted from
  **Settings › Logs** while it was being written (today's kernel log, a running game): the next line starts a new file.
- **PAL games ran 20 % too fast, with their sound lagging** (PlayStation 2, and any emulator that changes its
  frame rate once the game has started, such as a Dreamcast or GameCube/Wii game switching between 50 and 60 Hz): the
  game now runs at its own frame rate, and its sound stays in time with the picture.
- **Remote Play: a controller input is no longer lost** when the gateway's input channel is not open yet (or any
  more): it goes through the input socket instead, under the same player queue.
- **Remote Play at 60 frames per second**: each picture is now dated at the frame rate asked of the console (16.7 ms at
  60), instead of 33 ms whatever the rate; on the server and on the phone.
- **Reloading a page whose address ends with a file name** (a game of a console, a log) no longer answers 404 when the
  page is served by the web front of a public install or by the phone: only a missing file of the page itself
  (a script, an image, a download) does.
- **Deleting an administrator who had configured a metadata provider** no longer fails (an error 500): the provider
  keeps its settings and loses only its author.
- **The date pickers** (Settings › Logs) wrote "???" when no day was chosen, and named the months
  in the browser's language instead of the app's.
- **Launcher game sessions**: the launch screen now covers the game sheet's buttons; opening a game no longer turns the
  screen to landscape by itself (only **Settings › Application › Orientation** decides); quitting a game played in
  fullscreen no longer stops the page with an error.
- **A replaced image came back to the old one** after a reload (a console's image, its background slots, a game's images,
  a Remote Play console's background): the browser kept the old one for a day. Images are now revalidated on every read.
- **A PlayStation 4 save named "Saved Data"**, a generic label some games write, no longer shows it as the game's name:
  it takes its game's title from the library, or its ID.

### Security

- **Sessions can now be revoked**: every token carries the account's session generation; a reset, a password
  change or *Log out other/all devices* invalidates older tokens at once — the launcher returns to the sign-in page
  as soon as its channels close (code 1008) or the accounts service answers 401.
- A member link code can never be redeemed as a federation invitation, whatever kind the other server claims.
- **Only an administrator manages the server's Remote Play consoles**: discovering, pairing, setting
  the stream of, or removing a console now answers 403 to a member, and to a session opened from
  another server. Members still list, wake and play them. Pairing keeps one route,
  `POST /api/v1/playstation/bind`; `POST /devices/register`, `POST /discover-and-bind`,
  `POST /devices/discover` and `PUT /devices/{id}/settings` are gone.

## [0.11.0] - 2026-11-11

### Added

- **Nintendo Switch 2, a new console** *(experimental)*, through the Lichii emulator: keep the games
  in `roms/switch2/` (`.xci`, `.nsp`, or `.nup`, a game packed with its updates by Lichii) and
  `prod.keys` in `bios/switch2/`, download Lichii in **Settings › Emulators**, and add `switch2` to
  `COMPOSE_PROFILES`. Only a few games start yet. A Switch 2 game can use up to 20 GB of memory. Its
  image carries the same mesh shader fix of the AMD Vulkan driver as the PlayStation 5 one, and its
  *Mesh shaders* setting uses Lichii's compute fallback by default (faster in our tests, and lighter
  on the graphics driver); *Native* hands them to the driver. See [Consoles](docs/consoles.md).
- **A compact view of the game's figures**: a second switch in the menu's Performance section
  shows them in small type on two lines, the emulator's then the stream's, under the picture on an
  upright screen or along the top on a sideways one; it and the connection statistics replace each
  other.
- **New PlayStation 5 settings**: *Coarse shading* (on by default) computes one pixel in four in
  the images a game draws at least twice as tall as its window, which the stream shows smaller
  anyway; *Run-ahead of the graphics processor* (1 by default) lets a game prepare its next image
  while the graphics processor finishes the current one, for the games whose own settings ask for
  it.

### Changed

- **PlayStation 5 games run much faster**, with our own build of KytyPS5 (offered by the
  mirror, in **Settings › Emulators**): its command thread waits for the
  graphics processor far less and does less work per draw, and the shaders it translates run
  faster. On a Radeon 780M, *Astro Bot*'s Celestial Garden went from about 5 to about 20 frames per
  second, *Clair Obscur: Expedition 33* reaches 20 (with its own settings, from the mirror), and
  *Black Myth: Wukong* holds its 30.
- **KytyPS5 keeps its shader cache across its own updates**, as long as they leave its shaders
  alone: a new version no longer recompiles every game from scratch.
- **The Performance panel writes video memory as used (change since the game started) / total**,
  and a memory change that rounds to zero as ±0, like the other figures.
- **PlayStation 5 games that draw with mesh shaders spend much less time handing their work to the
  GPU** (55 to 70 µs per submission instead of 210 to 270 in *Tekken 8*, *Clair Obscur*, *Astro Bot*
  and *Wukong*): the PlayStation 5 image carries its own build of Mesa's AMD Vulkan driver (RADV),
  Debian's with one patch, which no longer rebuilds the compute queue's preambles at every
  submission. The first session of each game after the update compiles its pipelines again.

### Fixed

- **A slow screen capture no longer slows the stream down**: the capture runs on its own thread,
  and the stream keeps the emulator's frame rate.
- **An encoder that fails to open no longer brings the whole streaming service down.**
- **A GPU hang that could reset the whole graphics processor, after some mesh shaders**, on AMD
  Radeon RX 7000 graphics and newer (and their integrated relatives): the PlayStation 5 image's
  Vulkan driver also carries Mesa's own fix for it (Mesa 26.2.5), backported to the Mesa it is
  built on.

## [0.10.0] - 2026-11-08

### Added

- **PC Ports, a new console**: Nintendo 64 games remade for the PC by their community, which read
  only their data from your own ROM — widescreen, 60 frames per second, high definition. The first
  is *The Legend of Zelda: Majora's Mask*, through Zelda 64: Recompiled: keep its US 1.0 ROM in
  `roms/n64/`, download the port in **Settings › Emulators**, and add `ports` to
  `COMPOSE_PROFILES`. See *PC Ports* in [Consoles](docs/consoles.md).
- **New PlayStation 5 settings**, in the emulator panel: *Render height (Unreal Engine)*, the
  height an Unreal Engine game draws its 3D scene at, its menus and text staying sharp (540p by
  default; 720p, 360p, or the game's own); *Frame rate limit*, which follows the stream by
  default, so that a faster game does not give its pictures unevenly; and *Console resolution*,
  1080p by default instead of 4K. The PlayStation 4 gets *Render height* too.
- **A game's own settings**, for PlayStation 4 and 5 games: `patches/<console>/<game ID>/settings.json`,
  in the library or on an internal disk, applied at launch over the console's settings and those
  of the game's engine. The mirror has the ones we use.
- **The Performance panel in sections** (session, gateway, emulator, machine), with the game's
  resolution and the emulator's, and the emulator's frame rate next to the gateway's.
- **The game page in portrait**: GameFlex under the video, the controller above the menu, and a
  smaller touchpad that stays next to a real controller.
- **A small spinner while a PlayStation 5 game compiles its shaders**, at the top left, with their
  number inside, instead of a line of text.
- **360p is back** among the stream sizes.
- **The emulator settings in French**, when the page is in French.

### Changed

- **Emulators updated**: KytyPS5 2026-11-04 (`91c5820`), shadPS4 0.20.0, RPCS3 0.0.43-20508 and
  Xenia Canary `57cddf7`, on the server and in the Android app (Xenia: the server only). Download
  them from **Settings › Emulators**. GameFlex's own builds of KytyPS5 and shadPS4, with the
  patches this version relies on (the PlayStation 5 settings above among them), are on the
  mirror.
- **PlayStation 5 games run much faster** with GameFlex's build of KytyPS5: the game's memory is
  shared with the graphics card, which also writes the occlusion counters the game waits for.
  *Final Fantasy VII Remake* goes from about 11 to 22 frames per second, on the same picture. A
  PlayStation 5 game gets up to 20 GB of memory, instead of 12.
- **The sound is 60 ms behind the picture instead of 120**, in the browser and in the Android app.
- **The launch screen** keeps GameFlex's backdrop until the game's first picture.
- **The French interface says « vous »**.

### Fixed

- **Jumps in the picture of the recent consoles**, in the browser and in the Android app. Three
  causes: the page showed each frame as soon as it was decoded, so two frames arriving together
  fell into the same screen refresh; the server's capture took one picture twice every second;
  and it could read a picture the emulator had not finished drawing, so an older picture came back
  for a moment. The page now plays the video 50 ms behind (about 20 ms more latency), and the
  capture takes each picture when the emulator has finished it.
- **PlayStation 5 games**: *Kingdom Hearts III* no longer stops at its first video; *Final Fantasy
  VII Rebirth* no longer crashes when it reads its cache again; *Final Fantasy VII Remake*'s
  opening video is no longer pink, and its lighting and its sound are right; *Black Myth: Wukong*
  has its sound, keeps running past its memory clean-up and runs in its performance mode; *Tekken
  8* starts. With GameFlex's build of KytyPS5.
- **PlayStation 4 games**: *Final Fantasy VII Remake* passes its title screen, and *EA Sports FC 27*
  saves and reaches its menu. With GameFlex's build of shadPS4.
- **The PlayStation 5 sticks, L2 and R2 in the Android app.**
- ***My saves* names the PlayStation 4 games**: it showed their `CUSA…` code only.

## [0.9.0] - 2026-10-29

### Added

- **The source code of GameFlex**, in this repository, under the MIT License: the kernel, the
  accounts service, the retro engine, the front server, their shared modules, the web interface,
  the console recipes and the patches of our emulator builds, with what it takes to rebuild every
  image (see *Source code* in the README). The video gateway, Remote Play, streamex and the Android
  app stay published as binaries only, free to use and to redistribute unmodified, under the new
  [GameFlex binary license](LICENSE-BINARIES.md). Pull requests are welcome: see
  [CONTRIBUTING.md](CONTRIBUTING.md).
- **Saves by source in *My saves***, for the retro consoles and the PlayStation 3, 4 and 5, Switch,
  Wii U and Xbox: *Saves from* shows this device's saves or the ones you have on a federated
  server. **Backup** sets a game's saves aside, **Send to…** copies them to a federated server,
  where they land in its copies and replace nothing, **Download** brings a copy home, and
  **Restore** puts a copy back, one game at a time (one slot for a retro console); what it
  replaces goes into the backups first. On the server and in the Android app.
- **Write some text, in the game menu** of the recent consoles: a field that opens the phone's
  keyboard, typed into the game letter by letter, then Enter — a profile name, for instance.
- **The temperature and the battery in the Android app**: the phone's own, at the top of the
  Performance panel and in two circles next to the menu button, wherever the game runs; then,
  when it runs on a server or on another phone, that machine's.
- **The change since the game started**, in brackets in the Performance panel: the temperature,
  the battery, the processor, the memory and the video memory.
- **`GAMEFLEX_GPU`, the graphics card games run on**, on a machine that has several (a chip in the
  processor and a card added over OCuLink, for example): its PCI address. Empty, the first one.
  A game now receives that card only, and the Performance panel reads that card's load.

### Changed

- **The Android app is a release build**: 25 MB instead of 45 MB. It installs over the previous
  version.
- **The game menu opens with L2, then Home**, held for a second, instead of Select + Start: holding
  Start turns some controllers off.
- **A controller labelled like Nintendo's** (A on the right, such as the GameSir Pocket Taco) gets
  each button by its position. A mapping already saved for it stays as it was until **Auto** in
  the controller mapping settings.
- **The launch screen**: the step under a spinner in the middle, and a round cross at the top
  right that closes the game — also once a step has failed, with *Report error* in place of the
  spinner. The Android app no longer says a game takes two to three minutes to start.
- **The Performance panel spans the whole width**, in columns, over a lighter veil.
- **The Android app has no full-screen switch any more**: it is always full screen.

### Removed

- **Favourites**: the switches in the game menu and on a game's sheet, and the page that listed
  them. The favourites saved so far are deleted at the first start.
- **Synchronise with…** in *My saves*, replaced by the sources above.

### Fixed

- **No keyboard reached the recent consoles that use virtual controllers**: streamex dropped every
  key. A plugged-in keyboard, and *Write some text*, now reach the emulator.
- **The Xbox 360 signs in the account's profile at every game** when it has only one, so the game
  can save: Xenia forgot the signed-in profile, because a game ends by being stopped.
- **The Android app offered Rewind and Fast forward for a recent console**, where they did nothing.

### Security

- **What an account can send is bounded**: a save state over 512 MB is refused, error reports
  stop after 60 an hour, and wrong invitation codes are slowed down after five.
- **A token naming an unknown account is refused**, and a new account's name is limited to
  letters, digits, `.`, `_` and `-`, 3 to 32 characters: the names the kernel accepts for a game.
- **A retro game's title comes from the library**, not from the request that launches it: it
  showed in *Live now*.
- **A game's container has a process limit.**

## [0.8.0] - 2026-10-28

### Added

- **The game engine on a game's page**: Unity, Unreal, Frostbite or RAGE, recognised when the
  library is scanned, for the PlayStation 4 and 5 games.
- **Settings per game engine**: the PlayStation 4 and 5 emulator panels get *Settings per game
  engine*, a preset applied at launch to every game of that engine.
- **The sources of the emulators on the mirror**: a `src/` folder next to `cores/` says, for each
  emulator file, which upstream version it comes from and, for GameFlex's own builds, the patches
  and scripts exactly as they were when the file was built. A written offer covers the rest.
- **A script to copy the mirror at home**, `gameflex-mirror.py`: it only downloads what changed,
  resumes a cut transfer and never deletes anything.

### Changed

- **PlayStation 4 and 5 games start much sooner in the Android app**: Box64's call/return
  optimisation is now off by default. On a Galaxy S25, *Kingdom Hearts III* reaches its first
  pictures in 42 s instead of 159 s, *Final Fantasy VII Remake* in 40 s instead of 109 s, and a
  PlayStation 5 game uses about a third less processor for the same picture.
- **The Android app keeps the desktop emulators' saves under the account that plays**, in the same
  place as the server does, instead of a private folder of the app.
- **The launch line shows on every path**, and in the Android app the intro waits for the emulator
  to draw its first picture; for a PlayStation 4 or 5 game it says that loading takes two to three
  minutes.
- **My QR is at the top of the account token** in **Settings › Profile**, instead of below every
  other action, and it shows greyed out while the token is disabled.

### Fixed

- **PlayStation 4 games made with Unity no longer freeze at their first garbage collection**, on the
  server and in the Android app: *Kingdom Hearts Melody of Memory* stopped for good on its loading
  screen. shadPS4 now delivers a game's signal only where the console would.
- **PlayStation 4 games no longer stop at their first video**, on the server and in the Android
  app: shadPS4's video player kept a lock while it told the game a video had started, and the
  game's answer took it again. *Kingdom Hearts Melody of Memory* is now playable.
- **FIFA 22 no longer hangs at boot one launch out of two** on the PlayStation 4, on the server and in
  the Android app: shadPS4 lost a timer the game had just set when its service thread was going
  back to sleep, and the game waited for it forever.
- **FIFA 22 no longer stops before its menu** on the PlayStation 4: shadPS4 could not copy an image
  with several mipmap levels, and it stopped when the game's sound engine finished a batch for a
  sound it had already dropped. The game still stops after a few minutes of a match, on other
  limits of shadPS4's renderer.
- **The PlayStation 4 of the server runs the latest shadPS4 under development** instead of its last
  release, with GameFlex's fixes on top: *Grand Theft Auto V*, *Kingdom Hearts III*, *Final Fantasy
  VII Remake* and *Melody of Memory* play as before.
- **The PlayStation 4 of the Android app takes four players**, as on the server, instead of one:
  shadPS4 now reads the app's controllers as four real gamepads, with analog sticks, where it only
  had one set of keyboard keys.
- **Options, Share and the touchpad did nothing on the PlayStation 4 and 5 of the Android app**,
  from the controller on screen or a controller plugged in: Options now acts as Start, and Share
  and the touchpad press the touchpad, as on the server.
- **A game whose emulator exits by itself ends the game**, and the page says the game stopped,
  instead of showing a frozen picture. KytyPS5 no longer crashes when a game exits.
- **The Android app refuses an emulator package that is not the expected version**, instead of
  running a stale one without controllers.
- **Floating panels fit narrow screens.**

### Security

- **Everyone has to sign in again once after this update.** Tokens are now signed with Ed25519,
  and a game's container only receives the key that checks a token, never the server's secrets.
  A token pasted for a friend's server has to be pasted again once that server is updated too.
- **The desktop consoles and Remote Play only stream to the GameFlex video gateway**: their
  connection to it is sealed, and a gateway that cannot prove it is GameFlex's gets nothing.
- **A player could read, overwrite or delete another account's save states.** Fixed.
- **Importing a game from a friend's server could write outside the library** (administrators
  only). Fixed.
- **An account could launch a console that was not given to it.** Fixed.
- **A Remote Play game could be stopped by anyone who reached its container.** It now asks for a
  token, and only its owner or an administrator ends it.
- **A session opened from a friend's server can only play** here: it no longer reaches the server
  list, the shared folders or the invitations.
- **Checking a server before adding it is for administrators**, as adding it is.
- **An emulator core that the console does not declare is refused at launch.**

## [0.7.0] - 2026-10-27

### Added

- **An intro before every game**: three silent seconds with the GameFlex name and the address of
  its repository, played by the video gateway to everyone who opens a game — the player and every
  spectator, each time they open it. Live now thumbnails skip it, and so does a page that only
  reconnects.
- **Disk read in the Performance panel**: how many megabytes per second the emulator reads from
  its disk — how fast the game loads. For the desktop consoles on the server, and for every game
  on the Android app.
- **Two PlayStation 4 settings in the Android app**: *Adreno driver workaround (Turnip)*, for a
  game whose log ends with “Device lost”, and *CPU shown to the game*.

### Changed

- **The launch screen shows the intro's first picture** as its background while the game starts,
  and the steps on a single line at the bottom; a failed launch says its whole error. On the recent
  consoles, whose emulator window stays black while the game loads, the intro waits for the game's
  first real picture (five minutes at most) and the screen says *The game is loading*. The screen
  lifts on the game's first picture, not the intro's.
- **A PlayStation 4 game starts sooner in the Android app**: the processor shown to shadPS4 is now
  an AMD one, like the console's, and shadPS4 no longer scans the whole game at every start for
  instructions it has nothing to change on it. *Final Fantasy VII Remake* on a Galaxy S25 reaches
  its first videos in 2 min 06 instead of about 3 min 45.
- **The Android app spends less processor time on a slow game**: its screen capture no longer
  converts a picture that has not changed since the previous one.
- **PlayStation 4 games need far less processor in the Android app**: Box64 no longer checks the
  game's code each time it runs it. That check took 62 % of the processor time of *Final Fantasy
  VII Remake* on a Galaxy S25. The setting is *Game code in shared memory*, on by default.

### Fixed

- **Final Fantasy VII Remake** died at its start in the Android app: Box64 lost the x86 flags
  around an empty `rep cmps`, and the game's own `memcmp` compared wrong. Box64 now keeps the flags
  safest by default for the PlayStation 4 (*Flags safety*, 2).

## [0.6.1] - 2026-10-26

### Changed

- **Retro games are *Playable* by default**: a console of libretro cores that no administrator
  has set reads *Playable*; the recent consoles stay *Untested*. **Settings › Games › Status of a
  whole console** shows the default that applies.
- **Emulators updated**: shadPS4 0.20.0, KytyPS5 2026-10-26 (`597137e`), RPCS3 0.0.43-20404,
  xemu 0.8.139 and Xenia Canary `291f0c9`, on the server and in the Android app. Download them
  from **Settings › Emulators**; the previous files stay and can be removed there.
- **KytyPS5 keeps each game's shaders**: they are compiled again when the game starts, before its
  first frame, instead of the first time a scene appears. **Shader cache** in its settings, on by
  default.

### Fixed

- RPCS3 0.0.43-20404 crashed before every game: its Qt 6.12 looked for PipeWire, which GameFlex
  does not run. Qt's sound now goes through PulseAudio.

## [0.6.0] - 2026-10-26

### Added

- `GAMEFLEX_STAGING`: a test server writes *staging* next to its name and in the browser tab, and
  its app download gives the APK it builds itself.
- **A status for every game**: *Playable*, *Crashes in game*, *Not playable* or *Untested*, shown
  next to its name, with a filter on the **Games** page and the notes in its panel. Administrators
  set it in **Settings › Games**, for one game (per emulator, with a note) or for a whole console
  at once. Friends see your statuses through federation.
  The Android app has the same, for its own library.
- **Invitations instead of tokens**: **Generate a federation token** and **Settings › Profile ›
  My QR** now give an invitation, a link and a QR code that work once, within 12 hours. **Add a
  server** and **Play at…** accept it, pasted or read from the image of the QR; your server
  exchanges it with your friend's for the token, which no longer goes through a messaging app.
  Pending invitations are listed and can be revoked. The link and the token still work, as before.
- **A 540p stream for weak connections** on the recent consoles (PS3 to PS5, Switch, Wii U, Xbox,
  Xbox 360): when a screen's network weakens, it moves to a 540p stream at 30 frames per second,
  and back once the network is stable. The game encodes it only while someone watches it. The game
  menu's new **Video** category chooses **Automatic**, **Current stream** or **Low quality**; the
  **Live now** thumbnails always use it.
- **Join a friend's GameFlex from the Android app**: the home screen's **Join on the network** now
  has two tabs. **Share** shows your QR code and link, as before; **Join** scans another GameFlex's
  QR code (Google's reader) or takes its link, checks that a GameFlex answers there, and opens it
  in the app. **Settings › Back to the app's home screen**, or the Back button, returns to your home
  screen; the servers you joined stay listed.

### Changed

- **Settings › Download the GameFlex app** now appears on every server, and leads to the GitHub
  Release unless `GAMEFLEX_STAGING` is set.
- The Android app's page footer gives its version and build date once, instead of twice.
- On a phone server, the share and download-through-the-browser buttons are offered only in the
  phone's own app, no longer to the people who join it.

### Fixed

- After a lost packet, the picture no longer stays damaged until the next keyframe (up to two
  seconds on the recent consoles and the Android app): the browser's request for a fresh keyframe
  now reaches the game, which sends one at once.

### Removed

- The **360p** resolution of the stream settings: 540p is now the smallest. A saved 360p choice
  falls back to the default.

## [0.5.0] - 2026-10-25

### Added

- The page footer links to the GitHub repository and to Buy Me a Coffee.
- **Live now** shows how long each game has been running.
- An administrator can end somebody else's game from **Live now**, after two confirmations.
- The federation guide shows every step with screenshots, and how to play on a friend's server.

### Fixed

- Remote Play: starting a stream after opening the console list stopped the session container
  (the server answered 502). Introduced in 0.4.3.
- Two players in the same game no longer crash the video gateway: their inputs were written to the
  game at the same time, and every crash cut the picture for everyone watching.
- A game no longer stays without a picture for good when the video gateway restarts: a failed
  reconnection is now retried.
- **Settings › Federations › Add a server** no longer says that a friend's game is fetched to your
  server to be played: it runs on theirs.

### Changed

- The Android app's server listens on port **10200**, like a GameFlex server, instead of 18400. The
  addresses, QR codes and federation tokens a phone gave before must be given again.
- The menu says **Retro gaming** instead of *Embedded consoles*, translated like the rest.

## [0.4.3] - 2026-10-25

### Fixed

- Remote Play: after **Turn on**, a console stayed on *Standby* until you left the page and came
  back. A console lent by a federated server never updated; one of your own stopped updating once
  the page's connection had dropped (a proxy closes a quiet connection after a minute).

## [0.4.2] - 2026-10-25

Version 0.4.1 was skipped: its changes come with this one.

### Fixed

- `./launch.sh update` only downloaded the new images: an install never received the new
  services and settings of `docker-compose.yml`. It now also downloads the `docker-compose.yml` and
  `launch.sh` of the version in `.env`. The disks you added (the `/mnt/<name>` lines) move into the
  new compose file, and the previous one stays in `docker-compose.yml.old`. **Installed 0.4.0?**
  Download `launch.sh` once more before updating:
  `curl -fLO https://raw.githubusercontent.com/zinosaure/gameflex/main/launch.sh`
- The Android app showed an old version (0.2.0) at the bottom of its pages: its built-in
  interface took the version from where it was built, not from the release.

## [0.4.0] - 2026-10-24

### Added

- An optional WireGuard VPN ([wg-easy](https://github.com/wg-easy/wg-easy)) in
  `docker-compose.yml`, to play away from home without putting GameFlex on the Internet: one UDP
  port on the router, and only the devices you add get in. `./launch.sh wireguard` turns it on;
  [Play away from home](docs/remote-access.md) explains the steps.

### Security

- The passwords and tokens of network shares (Samba, WebDAV, kDrive) are stored encrypted with
  `GAMEFLEX_SECRET`; they were stored in plain text. Existing ones are encrypted at the first start.

### Changed

- The administrator password in `.env` only creates the administrator account, at the first start.
  A password changed in GameFlex is no longer set back at the next restart;
  `./launch.sh reset-password` sets it back on purpose, if you lost it.
- GameFlex asks for Docker only: the README no longer says it needs Linux. It has only been tried
  on Linux so far.

### Fixed

- `launch.sh` downloads `docker-compose.yml` when `.env` already exists, instead of failing
  with "no configuration file provided".
- `./launch.sh setup` offers the consoles already chosen instead of dropping them.

## [0.3.0] - 2026-10-24

### Added

- First public release.
