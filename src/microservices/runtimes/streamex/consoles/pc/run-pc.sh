#!/bin/bash
# run-pc.sh <exe|iso> [arguments…] — lance un jeu Windows sous Wine ou Proton (chantiers 97 et 99).
# run-pc.sh — sans argument : le jeu installé du préfixe (.gameflex-game), sa
#             source partie (chantier 99 ; adapter.json, without_game).
# run-pc.sh --version — la version de Wine, ou de Proton.
#
# DEUX ÉMULATEURS, UNE INSTALLATION (chantier 99) : Wine (l'image streamex-pc) ou
# Proton (l'image streamex-pc-proton, GAMEFLEX_PC_RUNNER=proton), au choix du
# préréglage du jeu. Proton est GE-Proton, le Wine de Valve avec ses correctifs
# par jeu (protonfixes) et les codecs des vidéos, lancé directement par son
# script `proton`, sans umu-launcher ni le conteneur de Valve : il garde le même
# bac à sable, sans réseau. Il apporte ses propres DXVK et VKD3D-Proton. Les deux
# jouent le même préfixe : Proton le reprend tel quel (il ne copie que ce qui y
# manque) et range son état à côté (.gameflex-proton) ; changer d'émulateur ne
# réinstalle pas le jeu.
#
# streamex lui passe l'exécutable que l'adaptateur a trouvé : le premier .exe de
# la racine du dossier du jeu (adapter.json, scan_dir_for), ou l'ISO lancée.
#
# CE QUE LANCE LA SOURCE EST DÉCIDÉ PAR LE KERNEL (chantier 99, storage.PCProgramOf,
# manager.pcProgram), plus ici : GAMEFLEX_PC_INSTALLER=1 pour un installateur —
# lancé seul la première fois, puis le jeu qu'il a installé —, 0 pour un jeu
# lancé tel quel ; GAMEFLEX_PC_EXECUTABLE, pour une ISO, le programme à lancer,
# relatif à sa racine ; GAMEFLEX_PC_INSTALL=1, une partie d'installation
# (Réglages › Jeux PC) : l'installateur s'exécute même si le jeu est déjà
# installé — il repasse dans la même installation, et un installateur qui ne
# refait pas de raccourci laisse le jeu installé tel qu'il était ;
# GAMEFLEX_PC_UPDATE, une mise à jour (correctif A) : ce programme du dossier
# updates de la source s'exécute dans l'installation à la place de
# l'installateur, puis le jeu se lance — le même chemin qu'une réinstallation ;
# GAMEFLEX_PC_STEPS, une installation en plusieurs étapes (`#1103`, choisie avant
# de la lancer) : les programmes à exécuter l'un après l'autre à la place de
# l'installateur, un chemin par ligne, ceux d'une ISO sous /opt/iso.
#
# UNE ISO SE LIT SANS ÊTRE DÉBALLÉE (le porteur, 2026-12-05 : « Il me faut la
# possibilité de rajouter des iso comme jeux pour la place et aussi il y a des
# jeux gratuits qui sont en iso ») : elle est montée en lecture seule sur
# /opt/iso (UDF ou ISO 9660, reconnus par mount) et le jeu se lance depuis là,
# l'ISO servant aussi de lecteur D: (un lecteur de CD, pour les jeux qui
# cherchent leur disque). Le kernel donne au conteneur le droit de monter
# (docker.go, pcRights) ; Wine ne l'a jamais (le bac à sable, ci-dessous).
#
# WINE TOURNE DANS UN BAC À SABLE (sandbox.sh ; le porteur, 2026-12-05 : « corrige
# les problèmes de droit et limite wine. Pas besoin du réseau externe ») : un
# utilisateur sans droits ni capacités, sans réseau. Ce script prépare en root ce
# qui le demande (monter l'ISO, donner au jeu ses dossiers), puis se relance
# dedans pour tout le reste ; Wine n'y reçoit aucune variable de GameFlex ni de
# streamex.
#
# UN JEU S'INSTALLE UNE FOIS, POUR TOUS LES COMPTES (le porteur, 2026-12-05 :
# « une seule installation pour tous » ; installs/pc/ de l'emplacement choisi,
# chantier 99). Un installateur s'exécute au premier lancement, seul : un verrou
# fait attendre une autre partie du même jeu, puis renoncer en le disant. À sa
# fin, ce que lance le raccourci qu'il a créé (lnk-target.py) est gardé dans le
# préfixe (.gameflex-game), et le jeu se lance ; les fois suivantes, pour tous
# les comptes, c'est lui qui se lance.
#
# LES RÉGLAGES DE LA FICHE « PC (Windows) » (emuparams, shipped/pc/wine.json)
# arrivent en variables : GAMEFLEX_PC_FRAME_RATE (la cadence maximale, pour DXVK
# et VKD3D-Proton ; « auto », celle du flux), GAMEFLEX_PC_HUD (MangoHud par-dessus le jeu),
# GAMEFLEX_PC_WINDOWS (la version de Windows que voit le jeu), GAMEFLEX_PC_INTERNET
# (internet ouvert au jeu, que sandbox.sh lit).
#
# LE PRÉFIXE WINE (GAMEFLEX_PC_PREFIX) est le « disque C: » du jeu, à tous les
# comptes : le registre, ce que l'installateur y a posé. Le kernel en monte un
# par jeu (installs/pc/<jeu>) ; il se crée à la première partie.
#
# LE PROFIL (GAMEFLEX_PC_PROFILE) est à chaque compte : Documents, AppData,
# Saved Games, où un jeu range ses sauvegardes et ses réglages. Le dossier de
# l'utilisateur de Wine dans le préfixe (drive_c/users/<nom>, quel que soit le
# nom que l'archive de Wine lui donne) est un lien vers lui ; un compte qui
# arrive part du profil neuf du préfixe (.gameflex-profile).
#
# LES CACHES (GAMEFLEX_PC_SHADERS) : ceux de DXVK, de VKD3D-Proton et du pilote
# (Mesa). Gardés d'une partie à l'autre, ils évitent de recompiler les shaders.
set -u

runner=${GAMEFLEX_PC_RUNNER:-wine}
emulator_dir=$(ls -d /opt/wine/*/ 2>/dev/null | head -n 1)
wine_dir=$emulator_dir
proton=""
if [ "$runner" = proton ]; then
    # GE-Proton : son script à la racine, son Wine sous files/.
    proton="${emulator_dir}proton"
    wine_dir="${emulator_dir}files/"
    if [ -z "$emulator_dir" ] || [ ! -f "$proton" ] || [ ! -x "${wine_dir}bin/wine" ]; then
        echo "[pc] ERROR: Proton is not unpacked in /opt/wine" >&2
        exit 1
    fi
elif [ -z "$wine_dir" ] || [ ! -x "$wine_dir/bin/wine" ]; then
    echo "[pc] ERROR: Wine is not unpacked in /opt/wine" >&2
    exit 1
fi
export PATH="${wine_dir}bin:$PATH"
if [ "$runner" = proton ]; then
    emulator_version=$(cut -d' ' -f2- "${emulator_dir}version" 2>/dev/null)
else
    emulator_version=$(wine --version)
fi
if [ "${1:-}" = "--version" ]; then
    echo "$emulator_version"
    exit 0
fi

# Sans argument : le jeu installé, que le préfixe dit (plus bas). Sinon la source.
exe=${1:-}
[ $# -gt 0 ] && shift
installer=${GAMEFLEX_PC_INSTALLER:-0}
[ -n "$exe" ] || installer=1
game_root=${STREAMEX_GAME_PATH:-$(dirname "${exe:-/}")}
[ -f "$game_root" ] && game_root=$(dirname "$game_root")

# LA CADENCE MAXIMALE « SUIVRE LE FLUX » (auto, le défaut ; le porteur, 2026-12-09, comme la PS5) : celle du flux de
# la partie (STREAMEX_FPS, que le bac à sable ne laisse pas passer : traduite ici). Un jeu plus rapide que le flux
# occupe la carte pour des images que personne ne voit, et la capture de streamex passe derrière lui : 28 images
# neuves par seconde sur 60 pour un jeu à 82 i/s, 60 une fois plafonné (#931, docs/reports/2026-12-09-proton-cadence).
# « 0 » : aucune limite.
if [ "${GAMEFLEX_PC_FRAME_RATE:-auto}" = auto ]; then
    export GAMEFLEX_PC_FRAME_RATE=${STREAMEX_FPS:-0}
fi

# in_image <racine> <chemin> — le fichier `chemin` sous `racine`, sans tenir
# compte de la casse (une ISO se lit en ISO 9660 ou en Joliet, en majuscules ou
# non, selon le montage) ; vide s'il n'y est pas.
in_image() {
    local pattern="$1/$2"
    pattern=$(printf '%s' "$pattern" | sed 's/[][*?\\]/\\&/g')
    find "$1" -ipath "$pattern" -type f -print -quit 2>/dev/null
}

# L'ISO : montée une fois par conteneur (un jeu relancé retrouve le montage), sur
# un périphérique loop dont le nœud est créé ici (le /dev du conteneur n'a que
# les siens). Le montage est en autoclear : le périphérique se libère à l'arrêt
# du conteneur. Puis le script continue sur l'exécutable trouvé.
iso_root=/opt/iso
case "$exe" in
    *.[iI][sS][oO])
        iso=$exe
        if ! mountpoint -q "$iso_root"; then
            mkdir -p "$iso_root"
            mounted=""
            for attempt in 1 2 3; do
                device=$(losetup -f 2>/dev/null)
                device=${device%% *}
                [ -n "$device" ] || break
                [ -e "$device" ] || mknod "$device" b 7 "${device#/dev/loop}"
                if mount -o ro,loop="$device" "$iso" "$iso_root"; then
                    mounted=1
                    break
                fi
            done
            if [ -z "$mounted" ]; then
                echo "[pc] ERROR: cannot mount $iso" >&2
                exit 1
            fi
        fi
        echo "[pc] $(basename "$iso") mounted on $iso_root ($(findmnt -no FSTYPE "$iso_root"))"
        if [ -z "${GAMEFLEX_PC_EXECUTABLE:-}" ]; then
            echo "[pc] ERROR: the kernel named no program in $(basename "$iso")" >&2
            exit 1
        fi
        exe=$(in_image "$iso_root" "$GAMEFLEX_PC_EXECUTABLE")
        if [ -z "$exe" ]; then
            echo "[pc] ERROR: $GAMEFLEX_PC_EXECUTABLE is not in $(basename "$iso")" >&2
            exit 1
        fi
        export GAMEFLEX_PC_GAME_ROOT="$iso_root"
        ;;
esac
if [ -n "$exe" ] && [ ! -f "$exe" ]; then
    echo "[pc] ERROR: $exe does not exist" >&2
    exit 1
fi

# EN ROOT : LES DOSSIERS DU JEU À L'UTILISATEUR DU BAC À SABLE (le préfixe, le
# profil, les caches), une fois — le kernel les crée en root, et les préfixes
# d'avant le bac à sable sont à root. Puis la suite dans le bac à sable.
if [ "${GAMEFLEX_PC_SANDBOXED:-}" != 1 ]; then
    uid=${GAMEFLEX_PC_UID:?}
    for dir in "${GAMEFLEX_PC_PREFIX:-/opt/prefix}" "${GAMEFLEX_PC_PROFILE:-/opt/profile}" "${GAMEFLEX_PC_SHADERS:-/opt/shaders}"; do
        mkdir -p "$dir"
        [ "$(stat -c %u:%g "$dir")" = "$uid:$uid" ] && continue
        find "$dir" -mindepth 1 \( ! -uid "$uid" -o ! -gid "$uid" \) -exec chown -h "$uid:$uid" {} +
        chown "$uid:$uid" "$dir"
    done
    # Ce script, relancé dans le bac à sable, garde son environnement de départ
    # (/proc/<pid>/environ), que Wine, le même utilisateur, peut lire : seules y
    # entrent les variables de la console PC, jamais le secret de la partie.
    for name in $(compgen -e); do
        case $name in
            GAMEFLEX_PC_*|STREAMEX_RESOLUTION|STREAMEX_GAME_PATH) ;;
            GAMEFLEX_*|STREAMEX_*|DBUS_SESSION_BUS_ADDRESS) unset "$name" ;;
        esac
    done
    exec env GAMEFLEX_PC_SANDBOXED=1 GAMEFLEX_PC_INSTALLER="$installer" /opt/pc/sandbox.sh "$0" ${exe:+"$exe"} "$@"
fi
# Dans le bac à sable : les variables de la console restent lisibles par ce
# script, mais ne passent pas à Wine.
for name in $(compgen -e); do
    case $name in GAMEFLEX_*|STREAMEX_*) export -n "$name" ;; esac
done

export WINEPREFIX=${GAMEFLEX_PC_PREFIX:-/opt/prefix}
export WINEARCH=win64

# PROTON ET SON ÉTAT : le script `proton` veut un dossier de « données de
# compatibilité » qui contient le préfixe sous pfx/. C'est .gameflex-proton, dans
# le préfixe même, dont pfx/ est un lien vers le préfixe : sa version, ce qu'il a
# posé (tracked_files), son verrou. Sans Steam : UMU_ID dit à Proton et à
# protonfixes qu'il lance un jeu hors de Steam (umu-0 : aucun jeu de leur base,
# leurs correctifs généraux seulement), le dossier de Steam est vide. WoW64 : le
# code 32 bits passe par le Wine 64 bits, comme notre Wine — l'image n'a aucune
# bibliothèque 32 bits.
#
# Ses commandes d'appoint (winecfg, reg, winepath, l'installateur) passent par
# `proton runinprefix`, son environnement sans ses correctifs ; le jeu par
# `proton waitforexitandrun`, ses correctifs compris (launch, plus bas).
if [ "$runner" = proton ]; then
    compat="$WINEPREFIX/.gameflex-proton"
    mkdir -p "$compat" "$HOME/steam"
    [ -L "$compat/pfx" ] || ln -s .. "$compat/pfx"
    export STEAM_COMPAT_DATA_PATH="$compat" STEAM_COMPAT_CLIENT_INSTALL_PATH="$HOME/steam" UMU_ID=umu-0 PROTON_USE_WOW64=1
    wine() {
        PROTONFIXES_DISABLE=1 python3 "$proton" runinprefix "$@"
    }
fi
# Rien du journal de Wine, sauf sa trace « fps » : la cadence du jeu, que
# streamex lit dans sa sortie pour le panneau de la partie (adapter.json,
# emulator_fps). Une ligne toutes les secondes et demie, tant que le jeu présente
# des images (Vulkan, donc Direct3D par DXVK et VKD3D-Proton).
export WINEDEBUG=${WINEDEBUG:--all,trace+fps}
mkdir -p "$WINEPREFIX"

# LE VERROU DU PRÉFIXE, partagé par les parties de tous les comptes : une seule
# le prépare (sa création, ses DLL), et une seule installe le jeu. Les autres
# attendent, puis renoncent en le disant. Wine ne doit pas en hériter (9>&-) :
# son serveur, qui reste derrière le jeu, le garderait toute la partie.
exec 9>"$WINEPREFIX/.gameflex-lock"
if ! flock -w 120 9; then
    echo "[pc] ERROR: another game session is preparing or installing this game" >&2
    exit 1
fi

# LE PASSAGE D'UN ÉMULATEUR À L'AUTRE, sur le même préfixe : Proton y pose des
# liens vers ses propres bibliothèques, qui ne mènent nulle part dans l'image de
# Wine. Ils partent ; Wine remet les siennes de lui-même (il met le préfixe à
# jour quand son wine.inf n'est pas celui qui l'a préparé), et ses DXVK et
# VKD3D-Proton se recopient. Dans l'autre sens, Proton refait ses liens.
if [ "$(cat "$WINEPREFIX/.gameflex-runner" 2>/dev/null || echo wine)" != "$runner" ]; then
    if [ -d "$WINEPREFIX/drive_c/windows" ]; then
        find "$WINEPREFIX/drive_c/windows" -xtype l -delete 2>/dev/null
        rm -f "$WINEPREFIX/.gameflex-dlls" "$WINEPREFIX/.gameflex-proton/config_info"
        echo "[pc] the prefix passes to $runner"
    fi
    echo "$runner" > "$WINEPREFIX/.gameflex-runner"
fi

if [ "$runner" = proton ]; then
    # Proton prépare le préfixe lui-même — un neuf depuis le sien (default_pfx,
    # plus rapide que wineboot), un existant complété, une autre version mise à
    # jour —, mais seulement au lancement d'un programme : il en lance un vide,
    # pour que le profil et les disques se posent après lui.
    wanted=$(sed -n 's/^CURRENT_PREFIX_VERSION="\(.*\)"$/\1/p' "$proton")
    if [ ! -f "$WINEPREFIX/system.reg" ] || [ "$(cat "$compat/version" 2>/dev/null)" != "$wanted" ]; then
        echo "[pc] Proton prepares the prefix in $WINEPREFIX"
        started=$(date +%s)
        PROTONFIXES_DISABLE=1 python3 "$proton" run cmd /c exit 9>&-
        wineserver --wait 9>&-
        echo "[pc] prefix ready in $(( $(date +%s) - started )) s"
    fi
elif [ ! -f "$WINEPREFIX/system.reg" ]; then
    # Ni Mono ni Gecko : Wine les téléchargerait à la création du préfixe, et
    # un jeu n'en a pas besoin (il apporte son propre .NET s'il en veut un).
    echo "[pc] new Wine prefix in $WINEPREFIX"
    started=$(date +%s)
    WINEDLLOVERRIDES="mscoree,mshtml=" wineboot --init 9>&-
    wineserver --wait 9>&-
    echo "[pc] prefix ready in $(( $(date +%s) - started )) s"
fi

# LE PROFIL DE CE COMPTE : le dossier de l'utilisateur de Wine devient un lien
# vers lui. Son contenu neuf, celui que Wine vient de créer, est gardé pour les
# comptes qui arrivent. Public et Default (le modèle des nouveaux utilisateurs de
# Windows, que le préfixe de Proton apporte) ne sont pas des utilisateurs.
profile=${GAMEFLEX_PC_PROFILE:-/opt/profile}
mkdir -p "$profile"
for home in "$WINEPREFIX"/drive_c/users/*; do
    [ -d "$home" ] && [ ! -L "$home" ] || continue
    case "$(basename "$home")" in Public|Default) continue ;; esac
    rm -rf "$WINEPREFIX/.gameflex-profile"
    mv "$home" "$WINEPREFIX/.gameflex-profile"
    ln -s "$profile" "$home"
done
if [ -z "$(ls -A "$profile")" ] && [ -d "$WINEPREFIX/.gameflex-profile" ]; then
    cp -a "$WINEPREFIX/.gameflex-profile/." "$profile/"
    echo "[pc] new profile for this account"
fi

# Z:, LA RACINE DU CONTENEUR : Wine y voit les chemins Unix (le dossier du jeu,
# les caches de shaders). Retiré le temps d'une installation (install_game),
# remis ici si une installation interrompue l'a laissé retiré.
[ -L "$WINEPREFIX/dosdevices/z:" ] || ln -s / "$WINEPREFIX/dosdevices/z:"

# E:, UN SECOND DISQUE OÙ INSTALLER (le porteur, 2026-12-06 : « débloquer ce que
# tu as bloqué », sur un installateur qui ne s'installe pas sur C:) : certains
# installateurs refusent le disque système, d'autres l'exigent. E: est un dossier
# du préfixe, donc de l'installation partagée du jeu (installs/pc/<jeu>) :
# ce qui s'y installe reste, pour tous les comptes, comme C:. D: est pris par le
# disque d'une ISO.
mkdir -p "$WINEPREFIX/drive_e"
[ -L "$WINEPREFIX/dosdevices/e:" ] || ln -s ../drive_e "$WINEPREFIX/dosdevices/e:"

# DXVK ET VKD3D-PROTON DANS LE PRÉFIXE : leurs DLL à la place de celles de
# Wine, recopiées quand leurs versions changent (le marqueur dit lesquelles y
# sont). Les surcharges « n,b » font charger la DLL posée avant celle de Wine.
# Proton pose les siens à chaque lancement, avec leurs surcharges.
if [ "$runner" = wine ]; then
    system32="$WINEPREFIX/drive_c/windows/system32"
    syswow64="$WINEPREFIX/drive_c/windows/syswow64"
    marker="$WINEPREFIX/.gameflex-dlls"
    wanted="$(cat /opt/dxvk/.gameflex-archive 2>/dev/null) $(cat /opt/vkd3d/.gameflex-archive 2>/dev/null)"
    if [ "$(cat "$marker" 2>/dev/null)" != "$wanted" ]; then
        cp -f /opt/dxvk/x64/*.dll "$system32/"
        cp -f /opt/dxvk/x32/*.dll "$syswow64/"
        cp -f /opt/vkd3d/x64/*.dll "$system32/"
        cp -f /opt/vkd3d/x86/*.dll "$syswow64/"
        echo "$wanted" > "$marker"
        echo "[pc] DLLs in the prefix: $wanted"
    fi
    export WINEDLLOVERRIDES="d3d8,d3d9,d3d10core,d3d11,dxgi,d3d12,d3d12core=n,b;mscoree,mshtml=${WINEDLLOVERRIDES:+;$WINEDLLOVERRIDES}"
fi

# LA VERSION DE WINDOWS QUE VOIT LE JEU (chantier 99, le préréglage du jeu :
# GAMEFLEX_PC_WINDOWS) : écrite dans le registre du préfixe quand elle change, par
# winecfg ; le marqueur dit laquelle y est. Une valeur inconnue vaut Windows 10.
#
# LE REGISTRE NE S'ÉCRIT SUR LE DISQUE QU'À L'ARRÊT DU SERVEUR DE WINE (ou à son
# enregistrement périodique) : sans l'attendre ici, le jeu le reprendrait tel
# quel, et une partie courte s'arrêterait avant qu'il l'écrive — le marqueur
# dirait la nouvelle version, le registre l'ancienne (épreuve du 2026-12-06).
windows=${GAMEFLEX_PC_WINDOWS:-win10}
case "$windows" in win11|win10|win81|win8|win7|vista|winxp) ;; *) windows=win10 ;; esac
if [ "$(cat "$WINEPREFIX/.gameflex-windows" 2>/dev/null)" != "$windows" ]; then
    if wine winecfg /v "$windows" >/dev/null 2>&1 9>&- && wineserver --wait 9>&-; then
        echo "$windows" > "$WINEPREFIX/.gameflex-windows"
        echo "[pc] Windows version: $windows"
    else
        echo "[pc] WARNING: the Windows version stays as it was ($windows refused)" >&2
    fi
fi

# L'ISO EST AUSSI LE LECTEUR D: du jeu, un lecteur de CD : le lien se refait à
# chaque partie, le type de lecteur s'écrit une fois dans le registre du préfixe.
if [ -n "${GAMEFLEX_PC_GAME_ROOT:-}" ]; then
    ln -sfn "$GAMEFLEX_PC_GAME_ROOT" "$WINEPREFIX/dosdevices/d:"
    if [ ! -f "$WINEPREFIX/.gameflex-cdrom" ]; then
        wine reg add 'HKLM\Software\Wine\Drives' /v 'd:' /t REG_SZ /d cdrom /f >/dev/null 2>&1 9>&- \
            && wineserver --wait 9>&- && touch "$WINEPREFIX/.gameflex-cdrom"
        echo "[pc] D: is the disc drive"
    fi
fi

shaders=${GAMEFLEX_PC_SHADERS:-/opt/shaders}
mkdir -p "$shaders/dxvk" "$shaders/vkd3d" "$shaders/mesa"
export DXVK_STATE_CACHE_PATH="$shaders/dxvk" VKD3D_SHADER_CACHE_PATH="$shaders/vkd3d"
export MESA_SHADER_CACHE_DIR="$shaders/mesa" MESA_SHADER_CACHE_MAX_SIZE=${MESA_SHADER_CACHE_MAX_SIZE:-10G}
# Le dossier du jeu est en lecture seule : DXVK n'y écrit pas son journal.
export DXVK_LOG_PATH=none

case "${GAMEFLEX_PC_FRAME_RATE:-0}" in
    ''|0) ;;
    *) export DXVK_FRAME_RATE="$GAMEFLEX_PC_FRAME_RATE" VKD3D_FRAME_RATE="$GAMEFLEX_PC_FRAME_RATE"
       echo "[pc] frame rate limit: $GAMEFLEX_PC_FRAME_RATE" ;;
esac
if [ "${GAMEFLEX_PC_HUD:-0}" = 1 ]; then
    export MANGOHUD=1 MANGOHUD_CONFIG=${MANGOHUD_CONFIG:-fps,frametime,gpu_stats,cpu_stats,vram,ram,position=top-left}
fi

# UN BUREAU WINE AUX DIMENSIONS DE LA PARTIE : la fenêtre porte toujours le même
# nom (« GameFlex - Wine desktop »), que la capture de streamex reconnaît quel
# que soit le titre du jeu, et un jeu qui passe en plein écran ou change de
# résolution le fait dans ce bureau, sans toucher à l'écran X.
resolution=${STREAMEX_RESOLUTION:-1280x720}

# L'INSTALLATION : l'installateur dans le bureau de la partie, puis le raccourci
# qu'il a créé — le bureau d'abord, puis le menu Démarrer ; jamais une
# désinstallation, un manuel ou un site. Ce qu'il lance est gardé dans le
# préfixe : la cible, son dossier de travail, ses arguments, une ligne chacun.
# Sans raccourci, le jeu installé reste introuvable : NYI.
#
# C: ET E: SONT LES DISQUES OÙ INSTALLER (le porteur, 2026-12-05, sur un
# installateur qui proposait Z:\Games : « Pourquoi ça me dit ça ? Il n'y a pas
# assez d'espace ? »). Z: est la racine du conteneur : le disque système du
# serveur, et rien de ce qui s'y écrit ne survit à la partie. Il est retiré le
# temps de l'installation, et l'installateur s'exécute depuis C:\GameFlex-Setup,
# un dossier temporaire avec une copie de l'exécutable et des liens vers ses
# fichiers voisins. Un installateur qui propose le disque d'où il est lancé,
# ou le plus grand, propose C:. E: est le second disque, pour un
# installateur qui ne veut pas du disque système.
game_file="$WINEPREFIX/.gameflex-game"
# Posé tant qu'une installation n'a pas donné de jeu : sa date dit quels raccourcis elle a créés (installer_shortcut).
installing="$WINEPREFIX/.gameflex-installing"
# Celui que l'installateur du jeu a créé, noté dès qu'il a fini, pour une installation interrompue après lui.
game_shortcut="$WINEPREFIX/.gameflex-shortcut"
# Le début du programme d'installation en cours, un de plus à chaque étape.
step_started="$WINEPREFIX/.gameflex-step"
# Posé par streamex quand le joueur passe à l'étape suivante (adapter.json, l'outil install_steps).
next_step="$WINEPREFIX/.gameflex-next"

# launch <arguments de wine…> — le jeu : par Wine, ou par Proton avec ses
# correctifs du jeu — protonfixes ne s'applique qu'au verbe de Steam pour un jeu,
# waitforexitandrun.
launch() {
    if [ "$runner" = proton ]; then
        exec python3 "$proton" waitforexitandrun "$@"
    fi
    exec wine "$@"
}

# installer_shortcut <marqueur> — le raccourci que l'installateur a créé depuis `marqueur` (le début de
# l'installation) : le premier des bureaux, puis des menus Démarrer, hors désinstallation, aide et licence. Rend 1
# sans lui. Le kernel suit la même règle (docker.ConfirmPCInstall) quand un administrateur dit qu'une installation
# interrompue a réussi.
installer_shortcut() {
    local place shortcut
    for place in "$WINEPREFIX"/drive_c/users/*/Desktop \
        "$WINEPREFIX"/drive_c/ProgramData/Microsoft/Windows/"Start Menu" \
        "$WINEPREFIX"/drive_c/users/*/AppData/Roaming/Microsoft/Windows/"Start Menu"; do
        shortcut=$(find -L "$place" -type f -iname '*.lnk' -newer "$1" 2>/dev/null \
            | grep -viE 'unins|uninstall|désinstall|readme|manual|manuel|website|help|support|licen|eula' | sort | head -n 1)
        if [ -n "$shortcut" ]; then
            printf '%s\n' "$shortcut"
            return 0
        fi
    done
    return 1
}

# windows_running <chemin Windows> — un programme Windows de ce chemin tourne-t-il ? Wine donne à chacun de ses
# processus la ligne de commande Windows (« C:\Games\Jeu\jeu.exe -arg »), que ps lit.
windows_running() {
    # Le chemin passe par l'environnement : `awk -v` lirait ses barres obliques inverses comme des échappements.
    ps -eo args= 2>/dev/null | WANTED=$1 awk '
        BEGIN { wanted = tolower(ENVIRON["WANTED"]) }
        { line = tolower($0); sub(/^"/, "", line); if (index(line, wanted) == 1) found = 1 }
        END { exit !found }'
}

# watch_text_fields — LE CLAVIER DU JOUEUR S'OUVRE QUAND UN CHAMP DE TEXTE A LE CURSEUR (`#1101` ; le porteur, 2026-12-31) :
# cmd/textfield, un programme Windows posé dans le préfixe, le dit dans la sortie du jeu, et la page ouvre un clavier. Il entre dans le
# bureau du jeu une fois celui-ci ouvert : `proton waitforexitandrun` attend d'abord que tout programme Windows soit fini, lui compris.
# Wine le tient pour un des siens : il n'empêche ni le jeu ni une installation de finir, et part avec le dernier programme.
watch_text_fields() {
    cp -f /opt/pc/textfield.exe "$WINEPREFIX/drive_c/windows/gameflex-textfield.exe" || return 0
    (
        for _ in $(seq 120); do
            if windows_running 'C:\windows\system32\explorer.exe /desktop=GameFlex'; then
                wine 'C:\windows\gameflex-textfield.exe' GameFlex
                break
            fi
            sleep 0.5
        done
    ) 9>&- &
}

# setup_running <programme> — le programme d'installation tourne-t-il encore ? Sa ligne de commande, ou celle de ce qui
# le mène (cmd pour un .bat, msiexec pour un .msi, un installateur qui se continue ailleurs), nomme son chemin ; celle
# du bureau aussi, qui ne compte pas.
setup_running() {
    ps -eo args= 2>/dev/null | WANTED="C:\\GameFlex-Setup\\$1" awk '
        BEGIN { wanted = tolower(ENVIRON["WANTED"]) }
        { line = tolower($0); if (index(line, wanted) && !index(line, "/desktop=gameflex")) found = 1 }
        END { exit !found }'
}

# installer_started_the_game <programme> — L'INSTALLATEUR A LANCÉ LE JEU (la case « Lancer le jeu » de sa dernière
# page) : il s'est fermé, et ce que lance son raccourci tourne, ou le jeu déjà installé (une mise à jour, une étape
# après l'installateur du jeu). Il est fini ; sans cela, on attendrait la fin du jeu, et une partie fermée avant
# laisserait l'installation inachevée (le porteur, 2026-12-09 : « le jeu est lancé après l'installation mais il n'est
# pas dans la liste »).
installer_started_the_game() {
    local made target
    ! setup_running "$1" || return 1
    target=$(head -n 1 "$game_file" 2>/dev/null)
    [ -z "$target" ] || ! windows_running "$target" || return 0
    for made in "$(installer_shortcut "$step_started")" "$(installer_shortcut "$installing")"; do
        [ -n "$made" ] || continue
        target=$(python3 /opt/pc/lnk-target.py "$made" 2>/dev/null | head -n 1)
        [ -z "$target" ] || ! windows_running "$target" || return 0
    done
    return 1
}

# run_installer <programme> [arguments…] — UN PROGRAMME D'INSTALLATION, dans le bureau de la partie, jusqu'à sa fin :
# tout ce qu'il a lancé s'est fermé, il a lancé le jeu, ou le joueur passe à la suite (`next_step`). Rend une erreur
# quand sa source n'a pas pu se préparer.
run_installer() {
    local path=$1 source="$WINEPREFIX/drive_c/GameFlex-Setup"
    shift
    rm -f "$source" "$next_step"
    (
        installer_folder=$(dirname -- "$path")
        program=$(basename -- "$path")
        staging=""
        trap 'rm -f -- "$source"; if [ -n "$staging" ]; then rm -rf -- "$staging"; fi' EXIT
        if [[ "$installer_folder" != "$iso_root" && "$installer_folder" != "$iso_root/"* ]]; then
            # Certains installateurs échouent lorsqu'ils sont lancés depuis le
            # montage de la bibliothèque. Les archives restent sur leur disque,
            # accessibles par les liens voisins.
            staging=$(mktemp -d "${TMPDIR:-/tmp}/gameflex-setup.XXXXXXXX") || exit 1
            cp --reflink=auto -- "$path" "$staging/$program" || exit 1
            chmod u+rw -- "$staging/$program" || exit 1
            shopt -s dotglob nullglob
            for entry in "$installer_folder"/*; do
                [ "$entry" = "$installer_folder/$program" ] && continue
                ln -s -- "$entry" "$staging/${entry##*/}" || exit 1
            done
            installer_folder=$staging
        fi
        ln -s -- "$installer_folder" "$source" || exit 1
        cd "$source" || exit 1
        # Un paquet .msi s'ouvre par le programme de Windows fait pour lui ; un script (.bat, .cmd), Wine le confie à cmd,
        # dans une fenêtre du bureau et dans ce dossier.
        run=("C:\\GameFlex-Setup\\$program")
        case "$program" in *.[mM][sS][iI]) run=(msiexec /i "${run[0]}") ;; esac
        # La fin de l'installation : tout ce qu'elle a lancé s'est fermé, ou l'installateur a lancé le jeu — arrêté
        # alors, pour que GameFlex le relance lui-même, avec son émulateur et ses réglages (plus bas).
        watch_text_fields
        wine explorer /desktop=GameFlex,"$resolution" "${run[@]}" "$@" 9>&- &
        desktop=$!
        while kill -0 "$desktop" 2>/dev/null; do
            sleep 2
            if [ -e "$next_step" ]; then
                echo "[pc] the player goes on without waiting for $program"
            elif installer_started_the_game "$program"; then
                echo "[pc] the installer started the game: the installation is over"
            else
                continue
            fi
            wineserver -k 9>&- || :
            break
        done
        wait "$desktop" 2>/dev/null || :
        wineserver --wait 9>&- || :
        rm -f "$next_step"
    )
}

# not_installed <pourquoi> — l'installation n'a pas donné de jeu : la partie finit, et la page le dit (adapter.json,
# install_steps).
not_installed() {
    echo "[pc] ERROR: $1" >&2
    echo "[pc] not installed"
    exit 1
}

# install_game [arguments…] — L'INSTALLATION : l'installateur du jeu, une mise à jour, ou plusieurs programmes l'un après
# l'autre (GAMEFLEX_PC_STEPS, `#1103`), chacun dans la même installation. Chaque étape se dit dans la sortie, que
# streamex lit pour la page (adapter.json, install_steps). Les arguments vont à l'installateur du jeu seul.
#
# LE JEU EST CE QUE LANCE LE RACCOURCI DE SON INSTALLATEUR ($exe) : un composant posé avant lui, une extension posée
# après, créent parfois le leur. S'il n'en crée pas (annulé), il n'y a pas de jeu, quoi que les autres aient posé. Sans
# lui parmi les étapes, le premier raccourci de l'installation. L'installation se date du début de cet installateur (sauf
# reprise) : le kernel (docker.ConfirmPCInstall) ne prend pas non plus le raccourci d'un composant posé avant lui.
#
# UNE INSTALLATION SANS JEU (interrompue, annulée) SE REPREND : ce qu'elle a posé reste, et l'on peut ne relancer que
# les étapes qui manquent.
install_game() {
    local doing=installing number=0 shortcut="" own="" fresh="" failed="" step arguments=()
    local steps=("$exe")
    [ -z "${GAMEFLEX_PC_UPDATE:-}" ] || doing=updating
    [ -z "${GAMEFLEX_PC_STEPS:-}" ] || mapfile -t steps <<< "$GAMEFLEX_PC_STEPS"
    if [ ! -f "$installing" ] || [ -f "$game_file" ]; then
        fresh=1
        touch "$installing"
        rm -f "$game_shortcut"
    fi
    rm -f "$WINEPREFIX/dosdevices/z:"
    for step in "${steps[@]}"; do
        number=$((number + 1)) arguments=()
        [ "${#steps[@]}" -eq 1 ] || echo "[pc] step $number/${#steps[@]}: $(basename -- "$step")"
        # Le nom qu'une ISO donne à un fichier dépend de son montage.
        [[ "$step" != "$iso_root/"* ]] || step=$(in_image "$iso_root" "${step#"$iso_root/"}")
        echo "[pc] $doing the game: $step"
        if [ "$step" = "$exe" ]; then
            own=1 arguments=("$@")
            [ -z "$fresh" ] || touch "$installing"
        fi
        touch "$step_started"
        if [ ! -f "$step" ] || ! run_installer "$step" "${arguments[@]}"; then
            failed=1
            break
        fi
        if [ "$step" = "$exe" ]; then
            shortcut=$(installer_shortcut "$step_started")
            [ -z "$shortcut" ] || printf '%s\n' "$shortcut" > "$game_shortcut"
        fi
    done
    rm -f "$step_started"
    [ "${#steps[@]}" -eq 1 ] || echo "[pc] steps over"
    ln -s / "$WINEPREFIX/dosdevices/z:"
    [ -z "$failed" ] || not_installed "cannot prepare the installer source"

    shortcut=$(cat "$game_shortcut" 2>/dev/null)
    # Une étape suivante a pu refaire autrement le raccourci du jeu.
    if [ ! -f "$shortcut" ] && { [ -n "$shortcut" ] || [ -z "$own" ]; }; then
        shortcut=$(installer_shortcut "$installing")
    fi
    if [ -z "$shortcut" ] && [ ! -f "$game_file" ]; then
        not_installed "the installer made no shortcut, the installed game cannot be found (not supported yet)"
    fi
    if [ -z "$shortcut" ]; then
        echo "[pc] the installer made no new shortcut: the installed game stays $(head -n 1 "$game_file")"
    elif python3 /opt/pc/lnk-target.py "$shortcut" > "$game_file.new"; then
        mv -f "$game_file.new" "$game_file"
        echo "[pc] installed: $(head -n 1 "$game_file"), from $(basename "$shortcut")"
    else
        rm -f "$game_file.new"
        not_installed "$(basename "$shortcut") names no program to launch"
    fi
    rm -f "$installing" "$game_shortcut"
}

if [ "$installer" = 1 ]; then
    if [ -n "${GAMEFLEX_PC_UPDATE:-}" ]; then
        # UNE MISE À JOUR : dans le jeu installé seulement (le kernel l'a vérifié,
        # manager.pcUpdate) ; elle passe par le même chemin que l'installateur.
        if [ ! -f "$game_file" ] || [ ! -f "$GAMEFLEX_PC_UPDATE" ]; then
            echo "[pc] ERROR: no installed game, or no $GAMEFLEX_PC_UPDATE: the update cannot run" >&2
            exit 1
        fi
        exe=$GAMEFLEX_PC_UPDATE
        install_game
    elif [ ! -f "$game_file" ] || [ "${GAMEFLEX_PC_INSTALL:-0}" = 1 ]; then
        if [ -z "$exe" ]; then
            echo "[pc] ERROR: neither an installed game nor its source" >&2
            exit 1
        fi
        install_game "$@"
    fi
    exec 9>&-
    mapfile -t game < "$game_file"
    target=${game[0]} workdir=${game[1]:-}
    # Sans dossier de travail, celui de la cible. winepath trouve la casse du disque.
    [ -n "$workdir" ] || workdir=${target%\\*}
    cd "$(wine winepath -u "$workdir" 2>/dev/null)" || exit 1
    echo "[pc] $emulator_version: $target, installed${exe:+ by $(basename "$exe")}, in a ${resolution} desktop"
    watch_text_fields
    launch explorer /desktop=GameFlex,"$resolution" "$target" "${game[@]:2}"
fi

exec 9>&-
cd "$(dirname "$exe")" || exit 1
echo "[pc] $emulator_version: $exe in a ${resolution} desktop"
watch_text_fields
launch explorer /desktop=GameFlex,"$resolution" "$exe" "$@"
