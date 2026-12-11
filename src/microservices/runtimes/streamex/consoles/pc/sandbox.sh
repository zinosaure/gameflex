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
# INTERNET, QUAND UN ADMINISTRATEUR L'OUVRE À CE JEU (#933 ; le porteur, 2026-12-10 : « l'option d'activer l'internet ou
# pas dans l'installation et dans prereglage ? Par défaut, c'est false », puis « Internet seul ») : l'interrupteur
# Internet de la fiche PC (GAMEFLEX_PC_INTERNET=1). Le réseau du jeu reste à lui ; slirp4netns, lancé dehors, lui donne
# une seule sortie, internet, par le réseau du conteneur. Dedans, le pare-feu refuse les adresses privées et réservées
# (la maison, la box, le serveur, les ponts de Docker, la passerelle de slirp) et l'IPv6 ; seul le DNS de slirp passe
# (10.0.2.3), que le jeu voit dans son propre /etc/resolv.conf (un espace de noms de montage à lui : celui du
# conteneur, 127.0.0.53, ne mène qu'au localhost du jeu). Le kernel donne à une telle partie /dev/net/tun et lève
# AppArmor, comme pour une ISO (docker.go, pcRights). Si internet ne peut pas se faire, le jeu ne se lance pas.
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
    # Internet : de quoi parler avec slirp4netns (deux tubes nommés au jeu) et le DNS qu'il verra. slirp4netns attend
    # que le jeu ait son réseau (son numéro de processus, par « inside »), s'y branche, puis le dit (« ready »).
    mount_option=()
    if [ "${GAMEFLEX_PC_INTERNET:-0}" = 1 ]; then
        net=$(mktemp -d /tmp/pc-net.XXXXXX)
        chmod 711 "$net"
        mkfifo -m 600 "$net/inside" "$net/ready"
        chown "$uid:$uid" "$net/inside" "$net/ready"
        echo "nameserver 10.0.2.3" > "$net/resolv.conf"
        chmod 644 "$net/resolv.conf"
        setsid -f bash -c 'read -r pid < "$1/inside" && exec slirp4netns --configure --mtu=65520 --disable-host-loopback \
            --enable-seccomp --ready-fd=3 "$pid" tap0 3> "$1/ready" > /tmp/pc-net.log 2>&1' slirp "$net"
        export GAMEFLEX_PC_NET="$net"
        mount_option=(--mount)
    fi
    exec setpriv "${group_option[@]}" -- env GAMEFLEX_PC_SANDBOX=inside \
        unshare --map-users=0:"$uid":1 --map-groups=0:"$uid":1 --keep-caps --net "${mount_option[@]}" -- "$0" "$@"
fi

# Dedans : root de son espace de noms, encore avec ses capacités (--keep-caps) — le temps d'allumer localhost.
python3 -I -c '
import fcntl, socket, struct
IFF_UP, IFF_LOOPBACK, IFF_RUNNING, SIOCSIFFLAGS = 0x1, 0x8, 0x40, 0x8914
fcntl.ioctl(socket.socket(socket.AF_INET, socket.SOCK_DGRAM), SIOCSIFFLAGS,
            struct.pack("16sH14x", b"lo", IFF_UP | IFF_LOOPBACK | IFF_RUNNING))'

# Internet : son DNS, son pare-feu, puis slirp4netns branché — avant que les capacités tombent, et que le jeu ne puisse
# plus rien y changer. Les tubes s'ouvrent en lecture-écriture : leur ouverture n'attend personne, et une sortie qui ne
# vient pas fait renoncer au bout de 30 s.
if [ -n "${GAMEFLEX_PC_NET:-}" ]; then
    python3 -I -c '
import ctypes, sys
MS_BIND = 4096
libc = ctypes.CDLL(None, use_errno=True)
if libc.mount(sys.argv[1].encode(), b"/etc/resolv.conf", None, MS_BIND, None) != 0:
    sys.exit("[pc] ERROR: the game'"'"'s DNS cannot be set (errno %d)" % ctypes.get_errno())' "$GAMEFLEX_PC_NET/resolv.conf"
    nft -f - <<'RULES'
table inet gameflex {
    chain output {
        type filter hook output priority 0; policy accept;
        oif "lo" accept
        ip daddr 10.0.2.3 meta l4proto { tcp, udp } th dport 53 accept
        ip daddr { 0.0.0.0/8, 10.0.0.0/8, 100.64.0.0/10, 127.0.0.0/8, 169.254.0.0/16, 172.16.0.0/12, 192.0.0.0/24,
                   192.168.0.0/16, 198.18.0.0/15, 224.0.0.0/3 } reject
        meta nfproto ipv6 reject
    }
}
RULES
    exec 4<> "$GAMEFLEX_PC_NET/inside" 5<> "$GAMEFLEX_PC_NET/ready"
    echo $$ >&4
    ready=
    read -r -N 1 -t 30 -u 5 ready || true
    exec 4>&- 5>&-
    if [ "$ready" != 1 ]; then
        echo "[pc] ERROR: the game's internet cannot be made (slirp4netns: $(grep -vm1 WARNING /tmp/pc-net.log 2>/dev/null))" >&2
        exit 1
    fi
    echo "[pc] internet: open to the game, closed to the local network"
fi

# Un dossier personnel à lui : celui de root ne lui est pas ouvert.
export HOME=/tmp/pc-home XDG_RUNTIME_DIR=/tmp/pc-home/runtime
unset GAMEFLEX_PC_SANDBOX GAMEFLEX_PC_NET XDG_CONFIG_HOME XDG_DATA_HOME XDG_CACHE_HOME
exec setpriv --reuid=0 --regid=0 --keep-groups --inh-caps=-all --bounding-set=-all --no-new-privs -- \
    sh -c 'mkdir -p "$XDG_RUNTIME_DIR" && chmod 700 "$XDG_RUNTIME_DIR" && exec "$@"' sandbox "$@"
