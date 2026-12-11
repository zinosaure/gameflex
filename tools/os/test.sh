#!/usr/bin/env bash
# GAMEFLEX OS (chantier 93) : démarrer l'image dans une machine virtuelle UEFI (KVM), et la regarder.
#
#   tools/os/test.sh <étape>...        par exemple : tools/os/test.sh wait:60 shot:accueil
#
# Démarre une copie de dist/os/gameflex-os-x86_64.raw agrandie à 16 Gio (l'image reste neuve ; la copie éprouve
# les partitions du premier démarrage), joue les étapes (vm.py : wait, shot, click, key, type, pad, unplug, plug), puis
# arrête la machine. Les captures et le journal série (serie.log) vont dans dist/os/test/. Le serveur GameFlex de la
# machine répond sur 127.0.0.1:13300 tant qu'elle tourne, et sa console (l'appairage d'un téléphone) sur
# 127.0.0.1:13299.
#   KEEP=1            redémarrer sur la copie de l'essai précédent (un deuxième démarrage) ;
#   SHARE=<dossier>   ce dossier de l'hôte, lu seulement, sur /media/essai dans la machine (des jeux d'essai) ;
#   USB=<image>       cette image disque branchée comme une clé USB (une copie : la machine peut y écrire) ;
#   GPU=1             une carte graphique accélérée (virgl, par le GPU de l'hôte) : jamais pendant la partie d'un
#                     joueur, le GPU n'est pas isolé.
set -euo pipefail
cd "$(git -C "$(dirname "$0")" rev-parse --show-toplevel)"
image=dist/os/gameflex-os-x86_64.raw
[ -f "$image" ] || { echo "✗ l'image manque : tools/os/build.sh" >&2; exit 1; }
[ $# -gt 0 ] || set -- wait:60 shot:accueil

test=dist/os/test
mkdir -p "$test"
if [ "${KEEP:-}" != 1 ] || [ ! -f "$test/disque.raw" ]; then
    cp --sparse=always "$image" "$test/disque.raw"
    truncate -s 16G "$test/disque.raw"
fi
share=()
if [ -n "${SHARE:-}" ]; then
    share=(-e GAMEFLEX_SHARE=/share -v "$(realpath "$SHARE"):/share:ro")
fi

# La manette virtuelle (une étape pad:) : uinput pour la créer, ses nœuds d'entrée (majeur 13) pour que QEMU l'ouvre.
pad=()
case " $* " in
    *" pad:"*) pad=(--device /dev/uinput -v /dev/input:/dev/input --device-cgroup-rule "c 13:* rmw") ;;
esac
usb=()
if [ -n "${USB:-}" ]; then
    cp --sparse=always "$USB" "$test/cle.img"
    usb=(-e GAMEFLEX_USB=/test/cle.img)
fi
gpu=()
if [ "${GPU:-}" = 1 ]; then
    gpu=(-e GAMEFLEX_GPU=1 --device /dev/dri/renderD128)
fi
docker build -q -t gameflex-os:latest tools/os >/dev/null
docker run --rm --device /dev/kvm "${pad[@]}" "${share[@]}" "${usb[@]}" "${gpu[@]}" --network host -v "$PWD/tools/os:/os:ro" -v "$PWD/$test:/test" \
    gameflex-os:latest sh -c "python3 -I /os/vm.py /test/disque.raw /test $* ; chown -R $(id -u):$(id -g) /test"
ls "$test"
