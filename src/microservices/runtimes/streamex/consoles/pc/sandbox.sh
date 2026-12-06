#!/bin/bash
# sandbox.sh <commande> [arguments…] — exécute une commande dans le bac à sable de Wine (chantier 97). Appelé en root,
# avec SYS_ADMIN, que le kernel donne à toute partie PC pour cela seul (docker.go, pcRights).
#
# UN JEU WINDOWS N'A AUCUN DROIT SUR LE SERVEUR (le porteur, 2026-12-05 : « corrige les problèmes de droit et limite
# wine. Pas besoin du réseau externe. Que tout reste sur le docker et pour le moment on va limiter aussi la connexion
# internet aussi »). Wine n'est pas un bac à sable : un programme Windows y fait ce que ferait un programme Linux. Il
# tournait en root, sur le réseau du serveur : il pouvait créer un clavier sur le serveur lui-même (/dev/uinput),
# écouter son trafic (cap_net_raw), joindre la box et les appareils de la maison, lire les secrets de streamex
# (/proc/<pid>/environ) et réécrire les scripts du conteneur. Ici, la commande tourne :
#   - sous un utilisateur sans droits (GAMEFLEX_PC_UID), qui ne possède que le préfixe, le profil et les caches du jeu
#     (run-pc.sh les lui donne) ; ses seuls groupes sont ceux de la carte graphique ; la manette lui est ouverte par
#     son groupe (STREAMEX_PAD_GID, le même numéro) ;
#   - sans aucune capacité ;
#   - dans un réseau à lui, vide : ni internet, ni la maison, ni les services du serveur. Seul localhost, qui ne mène
#     qu'à lui-même : un jeu qui se parle à lui-même par là.
#
# Comment : un espace de noms d'utilisateurs où l'utilisateur sans droits est root (il peut y allumer son localhost),
# avec un espace de noms réseau à lui ; puis toutes les capacités tombent avant la commande. Les groupes de la carte
# sont pris aux nœuds de /dev/dri, jamais celui de root : leurs numéros changent d'un serveur à l'autre. Si le bac à
# sable ne peut pas se faire, le jeu ne se lance pas.
set -eu

uid=${GAMEFLEX_PC_UID:?}

if [ "${GAMEFLEX_PC_SANDBOX:-}" != inside ]; then
    if ! unshare --map-users=0:"$uid":1 --map-groups=0:"$uid":1 --net true 2>/dev/null; then
        echo "[pc] ERROR: the game's sandbox cannot be made (no SYS_ADMIN for this session?)" >&2
        exit 1
    fi
    groups=$(find /dev/dri -type c -printf '%G\n' 2>/dev/null | grep -vx 0 | sort -un | paste -sd, || true)
    group_option=(--clear-groups)
    [ -z "$groups" ] || group_option=(--groups="$groups")
    exec setpriv "${group_option[@]}" -- env GAMEFLEX_PC_SANDBOX=inside \
        unshare --map-users=0:"$uid":1 --map-groups=0:"$uid":1 --keep-caps --net -- "$0" "$@"
fi

# Dedans : root de son espace de noms, encore avec ses capacités (--keep-caps) — le temps d'allumer localhost.
python3 -I -c '
import fcntl, socket, struct
IFF_UP, IFF_LOOPBACK, IFF_RUNNING, SIOCSIFFLAGS = 0x1, 0x8, 0x40, 0x8914
fcntl.ioctl(socket.socket(socket.AF_INET, socket.SOCK_DGRAM), SIOCSIFFLAGS,
            struct.pack("16sH14x", b"lo", IFF_UP | IFF_LOOPBACK | IFF_RUNNING))'

# Un dossier personnel à lui : celui de root ne lui est pas ouvert.
export HOME=/tmp/pc-home XDG_RUNTIME_DIR=/tmp/pc-home/runtime
unset GAMEFLEX_PC_SANDBOX XDG_CONFIG_HOME XDG_DATA_HOME XDG_CACHE_HOME
exec setpriv --reuid=0 --regid=0 --keep-groups --inh-caps=-all --bounding-set=-all --no-new-privs -- \
    sh -c 'mkdir -p "$XDG_RUNTIME_DIR" && chmod 700 "$XDG_RUNTIME_DIR" && exec "$@"' sandbox "$@"
