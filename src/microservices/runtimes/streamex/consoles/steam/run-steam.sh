#!/bin/bash
# run-steam.sh [<steamapps/appmanifest_<identifiant>.acf> | --shutdown] — Steam pour Linux en Big Picture (chantier 98). Avec un
# jeu, Steam le lance (steam://rungameid/<identifiant>) et reste derrière : la plupart des jeux exigent que le client
# tourne et soit connecté. Sans jeu, Big Picture seul : sa bibliothèque, son magasin, son écran de connexion.
#
# UN JEU STEAM, C'EST SON MANIFESTE : Steam écrit, pour chaque jeu installé, steamapps/appmanifest_<identifiant>.acf
# (son nom, son identifiant, son dossier). La liste des jeux en vient, et le lancement en tire l'identifiant.
#
# STEAM TOURNE SANS DROITS : sous l'utilisateur GAMEFLEX_STEAM_UID (Steam refuse root), sans aucune capacité, avec
# pour seuls groupes ceux de la carte graphique, pris aux nœuds de /dev/dri (leurs numéros changent d'un serveur à
# l'autre). Son dossier (GAMEFLEX_STEAM_HOME, installs/steam sur le serveur) est à lui : le client s'y
# télécharge au premier lancement, s'y met à jour, et y range les jeux, Proton et le jeton de connexion.
set -eu

uid=${GAMEFLEX_STEAM_UID:?}
home=${GAMEFLEX_STEAM_HOME:?}

# --shutdown — « ÉTEINDRE » DANS STEAM (`#839`) : streamex répond à la place de logind (adapter.json, `answer_power`) et
# demande ici au client de se fermer proprement, comme `steam -shutdown` : il synchronise, puis quitte, et sa sortie
# termine la partie. Par steam-runtime-steam-remote, que le lanceur de Debian emploie lui-même : jamais un second Steam
# lancé si le premier ne répond pas (streamex envoie alors un SIGTERM).
if [ "${1:-}" = "--shutdown" ]; then
    remote="$home/.steam/root/ubuntu12_32/steam-runtime/amd64/usr/bin/steam-runtime-steam-remote"
    [ -x "$remote" ] || { echo "[steam] ERROR: $remote absent" >&2; exit 1; }
    exec setpriv --reuid="$uid" --regid="$uid" --clear-groups --inh-caps=-all --bounding-set=-all --no-new-privs -- \
        env HOME="$home" USER=steam LOGNAME=steam "$remote" -shutdown
fi

# La bibliothèque est là où le lanceur de Debian installe Steam (~/.steam/debian-installation) : streamex y lit les
# jeux, elle doit exister avant même le premier lancement.
library="$home/.steam/debian-installation/steamapps"
mkdir -p "$library"
chown "$uid:$uid" "$home" "$home/.steam" "$home/.steam/debian-installation" "$library"

args=(-gamepadui)
if [ -n "${1:-}" ]; then
    game=$(basename "$1")
    id=${game#appmanifest_}
    id=${id%.acf}
    case "$id" in
        '' | *[!0-9]*)
            echo "[steam] ERROR: $1 is not a Steam game (steamapps/appmanifest_<id>.acf)" >&2
            exit 1
            ;;
    esac
    args+=("steam://rungameid/$id")
    echo "[steam] game $id"
fi

groups=$(find /dev/dri -type c -printf '%G\n' 2>/dev/null | grep -vx 0 | sort -un | paste -sd, || true)
group_option=(--clear-groups)
[ -z "$groups" ] || group_option=(--groups="$groups")

runtime=/tmp/steam-runtime
mkdir -p "$runtime"
chown "$uid:$uid" "$runtime"
chmod 700 "$runtime"

echo "[steam] Steam ${args[*]}, home $home"
exec setpriv --reuid="$uid" --regid="$uid" "${group_option[@]}" --inh-caps=-all --bounding-set=-all --no-new-privs -- \
    env -u XDG_CONFIG_HOME -u XDG_DATA_HOME -u XDG_CACHE_HOME -u DBUS_SESSION_BUS_ADDRESS \
    HOME="$home" XDG_RUNTIME_DIR="$runtime" USER=steam LOGNAME=steam \
    dbus-run-session -- /usr/games/steam "${args[@]}"
