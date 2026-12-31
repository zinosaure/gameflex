# GameFlex OS — l'image d'une clé USB ou d'une carte SD qui démarre sur GameFlex

Chantier 93 ([plan](../../docs/roadmap/chantier-93-gameflex-os.md)). Une image disque à écrire sur une clé USB : on
démarre un PC dessus (UEFI), et GameFlex apparaît en plein écran, comme une console — l'AppImage de GameFlex dans une
session « kiosque », sans bureau.

```bash
tools/os/build.sh                         # rend dist/os/gameflex-os-x86_64.raw (UEFI, x86_64)
tools/os/build.sh rpi                     # rend dist/os/gameflex-os-arm64.raw (Raspberry Pi 4 et 5, arm64)
tools/os/test.sh wait:30 shot:accueil     # démarre la clé USB dans une machine virtuelle, capture l'écran
```

Rien ne s'installe sur l'hôte : mkosi (l'outil d'images de systemd) et QEMU tournent dans l'atelier (`Dockerfile`).

## Ce que contient l'image

| Pièce | Où | Ce qu'elle fait |
|---|---|---|
| Le système | `mkosi.conf` | Debian 13 minimal : le noyau, systemd, NetworkManager et wpa_supplicant (que Debian ne fait que recommander : sans lui, aucun réseau Wi-Fi, `#1003` ; `build.sh` refuse une image qui ne l'a pas), les fuseaux horaires (`tzdata`, `#984` : la console y pose celui de l'adresse de la machine, `timezone.go`), BlueZ, PipeWire (et RTKit), Mesa, cage, les firmwares des cartes graphiques, Wi-Fi et Bluetooth (`non-free-firmware`), ce qu'Electron prend au système |
| Le démarrage | `mkosi.conf` | UEFI, systemd-boot, une image unifiée du noyau ; aucune question au premier démarrage (`systemd.firstboot=no`) |
| Les partitions | `mkosi.repart/`, `mkosi.extra/usr/lib/repart.d/` | dans l'image : la partition de démarrage et le système, à leur taille ; au premier démarrage (`systemd-repart`), le système passe à 6 Gio et **les données** (`gameflex`, ext4) prennent le reste de la clé, moins le dernier Mio (que Raspberry Pi Imager remet à zéro avant d'écrire, `#1004`) |
| Les données | `mkosi.extra/etc/fstab` | la partition `gameflex` montée sur `/home` : le dossier de l'utilisateur `gameflex` — la bibliothèque (`~/GameFlex`, le choix par défaut de l'accueil), les réglages, l'AppImage qui se met à jour ; et, dans `/home/.gameflex-os`, les réseaux Wi-Fi et les appairages Bluetooth du système, montés à leur place (`usr/lib/gameflex/system-data`). **Une nouvelle image écrite sur la clé la garde** (`#1004`) : sa table de partitions ne l'a plus, et `gameflex-keep-data.service` (`usr/lib/gameflex/keep-data`) l'y remet avant `systemd-repart`, qui sinon la recréerait formatée (éprouvé le 2026-12-25, `#1003`). Une clé installée avant la marge du dernier Mio garde ses données jusqu'au bout : `keep-data` dit alors à `systemd-repart` de s'en passer (`/run/repart.d`) |
| L'utilisateur | `mkosi.extra/usr/lib/sysusers.d/` | `gameflex`, identifiant fixe (1000) : ses fichiers restent les siens d'une image à l'autre ; root est verrouillé |
| La session | `mkosi.extra/usr/lib/systemd/system/gameflex-session.service` | `gameflex` connecté seul sur le premier écran (une session logind : l'écran, le son, les manettes passent à lui), cage, et GameFlex dedans ; relancée sans fin |
| GameFlex | `mkosi.extra/usr/lib/gameflex/session` | l'AppImage livrée (`/usr/lib/gameflex`) copiée une fois sur les données, écrite sur le disque avant d'être mise à sa place et refaite si elle n'est pas entière ; lancée avec `GAMEFLEX_KIOSK=1` (la fenêtre sans cadre, plein écran : `window/main.js`) |
| Les droits | `mkosi.extra/etc/polkit-1/rules.d/` | la session éteint, redémarre, règle le réseau et l'heure sans mot de passe (il n'y a ni clavier ni autre utilisateur) |
| Les disques branchés | `mkosi.extra/usr/lib/udev/rules.d/90-gameflex-media.rules` | une clé USB, un disque USB, une carte SD montés d'eux-mêmes sur `/media/<UUID>` (FAT et exFAT à l'utilisateur `gameflex`) ; jamais les disques internes du PC ni les partitions de la clé (leur type GPT) ; « Ajouter un disque » de la console les propose |
| Le son à 100 % | `mkosi.extra/etc/wireplumber/wireplumber.conf.d/` | toute sortie (HDMI, jack) s'ouvre à 100 %, non muette, à chaque démarrage et à chaque branchement, et rien n'est gardé d'avant (`#967`) : la télé règle le son. Sans lui, WirePlumber ouvre une sortie à 40 % et garde le dernier volume |

L'AppImage est celle de `dist/appimage/` (`tools/appimage/build.sh`, construite par `build.sh` si elle manque). Une
fois sur la clé, elle se met à jour seule, depuis la Release publique (la console de GameFlex, `update.go`).

## La carte SD d'un Raspberry Pi (P5) : le profil `rpi`

Une seule image pour le Pi 4 et le Pi 5 (`tools/os/build.sh rpi`). La recette commune (`mkosi.conf`, `mkosi.extra/`)
vaut aussi ici ; le profil `mkosi.profiles/rpi/` porte ce qui change :

| Pièce | Où | Ce qu'elle fait |
|---|---|---|
| Le dépôt de Raspberry Pi | `mkosi.sandbox/etc/apt/` | le noyau, le micrologiciel, les firmwares Wi-Fi et Bluetooth du Pi, comme Raspberry Pi OS sur la même Debian 13. Sa clé est celle du paquet `raspberrypi-archive-keyring` (CF8A 1AF5 … 7FA3 303E, re-signée sans SHA-1) : celle du site porte encore une signature SHA-1, que l'`apt` de Debian 13 refuse |
| Les noyaux | `mkosi.conf` du profil | `linux-image-rpi-v8` (Pi 4, `kernel8.img`) et `linux-image-rpi-2712` (Pi 5, `kernel_2712.img`) côte à côte |
| Le démarrage | `mkosi.postinst.chroot` | le Pi n'a pas d'UEFI : son chargeur lit la partition FAT — `config.txt` (`[pi5]` choisit son noyau), `cmdline.txt` (le système par l'identifiant de sa partition, sans image initiale), les arbres de périphériques et les overlays, le micrologiciel du Pi 4 |
| Les partitions | `mkosi.repart/` du profil | la partition FAT (`bootfs`), puis le système à l'identifiant fixe ; les données au premier démarrage, comme la clé USB |

L'image arm64 se construit sur ce PC x86_64 par l'émulateur qemu-user, enregistré dans le noyau (binfmt_misc,
`qemu-aarch64`, drapeau F) par un conteneur Debian privilégié — l'enregistrement tombe au redémarrage (le porteur l'a
accordé le 2026-12-01) :

```bash
docker run --rm --privileged debian:trixie sh -c 'apt-get update -qq && apt-get install -y -qq qemu-user-static \
  && { mount -t binfmt_misc binfmt_misc /proc/sys/fs/binfmt_misc 2>/dev/null || true; } \
  && printf "%s" ":qemu-aarch64:M::\x7fELF\x02\x01\x01\x00\x00\x00\x00\x00\x00\x00\x00\x00\x02\x00\xb7\x00:\xff\xff\xff\xff\xff\xff\xff\x00\xff\xff\xff\xff\xff\xff\xff\xff\xfe\xff\xff\xff:/usr/bin/qemu-aarch64-static:OCF" \
     > /proc/sys/fs/binfmt_misc/register'
```

Un conteneur arm64 (`docker run --platform linux/arm64 …`) remplace alors l'étiquette locale de son image : remettre
celle du PC ensuite (`docker pull --platform linux/amd64 debian:trixie`).

L'AppImage qu'elle porte est `dist/appimage/GameFlex-aarch64.AppImage` (`ARCH=aarch64 tools/appimage/build.sh`) : le
programme compilé en croisé (`tools/appimage/program.Dockerfile`), l'atelier construit en arm64.
`APPIMAGE=none tools/os/build.sh rpi` construit le système seul.

**Écrire la carte** : `gameflex-os-arm64.raw` tel quel, ou en `.img.xz`, avec Raspberry Pi Imager (« Utiliser une image
personnalisée »), balenaEtcher ou `dd`. Le Pi 4 démarre une table GPT si son chargeur (EEPROM) date de 2020 ou après.

## L'essai dans une machine virtuelle : `test.sh`

`test.sh` démarre une copie de l'image agrandie à 16 Gio (l'image reste neuve), dans QEMU avec KVM et un micrologiciel
UEFI (OVMF), et joue des étapes (`vm.py`) :

| Étape | Effet |
|---|---|
| `wait:<s>` | attendre |
| `shot:<nom>` | capturer l'écran (`dist/os/test/<nom>.png`) |
| `click:<x>:<y>`, `scroll:<n>` | la souris (écran de 1280 × 720) |
| `key:<touche>`, `type:<texte>` | le clavier (noms de touches de QEMU) |
| `pad:<bouton>` | une manette (a, b, x, y, lb, rb, lt, rt, select, start, home, up, down, left, right) : créée sur l'hôte par uinput, aux identifiants d'une manette Xbox 360, et donnée telle quelle à la machine (virtio-input-host) |
| `link:<down\|up>` | le câble réseau de la machine, débranché ou rebranché (en première étape, elle démarre sans) : NetworkManager le voit comme un vrai câble |

**L'écran de la machine a deux images de retard** : une capture prise après un seul geste montre celui d'avant. Faire deux gestes qui s'annulent
avant `shot:` (`pad:down pad:up`, avec un `wait:1` entre chacun), et ne rien conclure d'un seul appui.

Le journal du système va sur le port série (`dist/os/test/serie.log`), par un complément de la ligne de commande du
noyau donné par SMBIOS : l'image n'en sait rien. Le serveur GameFlex de la machine répond sur `127.0.0.1:13300`.

| Variable | Effet |
|---|---|
| `PAD=<modèle>` | la manette des étapes `pad:` : `xbox` (par défaut), ou une que le navigateur ne connaît pas, `usb` ou `bluetooth` (`vm.py`, `PADS`) |
| `KEEP=1` | redémarrer sur la copie de l'essai précédent : un deuxième démarrage, ce que le premier a créé y est encore |
| `REWRITE=1` | écrire l'image par-dessus la copie de l'essai précédent (`dd`, sans toucher au reste du disque), comme une nouvelle image sur une vraie clé, puis démarrer : les données du démarrage d'avant doivent y être encore, et le journal série dit `gameflex-keep-data: … kept` (`#1004`) |
| `SHARE=<dossier>` | ce dossier de l'hôte, lu seulement, monté dans la machine sur `/media/essai` (des jeux d'essai), par une unité donnée au démarrage (un identifiant de systemd par SMBIOS) |
| `USB=<image>` | une copie de cette image disque branchée comme une clé USB (qemu-xhci, usb-storage) : la règle de montage s'éprouve ainsi |
| `WIFI=1` | deux cartes Wi-Fi simulées (`mac80211_hwsim`, un module du noyau de l'image) : la seconde diffuse « GameFlex Essai » (WPA2, mot de passe `gameflex-essai`) par son propre wpa_supplicant, comme le point d'accès d'un voisin ; la première, celle de la page Réseau, le trouve, et le journal série dit ce qu'elle voit. Le réseau n'a pas de DHCP : une connexion s'y associe (le mot de passe juste est accepté, un faux refusé), puis échoue faute d'adresse au bout de 45 s |
| `GPU=1` | une carte graphique accélérée (virgl, par le GPU de l'hôte) — jamais pendant la partie d'un joueur |

**La machine virtuelle ne dit rien du rendu.** Sans vrai GPU, Electron dessine en logiciel, et l'écran ne se redessine
qu'en partie (des morceaux de l'ancienne page restent) ; avec virgl, Chromium ne crée pas ses tampons d'affichage
(`Cannot create bo … usage=SCANOUT`). Le rendu s'éprouve sur le GPU de cette machine : cage sur une sortie d'écran
virtuelle, la fenêtre pilotée par CDP — le banc du rapport du
[2026-11-30](../../docs/reports/2026-11-30-gameflex-os/README.md).

La copie du disque reste dans `dist/os/test/disque.raw` (16 Gio, creuse) pour `KEEP=1` : la retirer après les essais.

## Écrire la clé

`gameflex-os-x86_64.raw` s'écrit tel quel, ou compressé (`xz -T0 -c … > gameflex-os-x86_64.img.xz`), avec
balenaEtcher, Raspberry Pi Imager, Rufus (en mode DD) ou `dd`. Une clé de 16 Go au moins : le démarrage et le système en prennent 6,5.
