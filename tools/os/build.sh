#!/usr/bin/env bash
# GAMEFLEX OS (chantier 93) : l'image à écrire sur une clé USB ou une carte SD, qui démarre sur GameFlex en plein écran.
#
#   tools/os/build.sh [pc|rpi]
#
# `pc` (par défaut) rend `dist/os/gameflex-os-x86_64.raw`, la clé USB d'un PC (UEFI) ; `rpi` rend
# `dist/os/gameflex-os-arm64.raw`, la carte SD d'un Raspberry Pi 4 ou 5 (le profil mkosi.profiles/rpi). L'AppImage
# qu'elle porte est celle de `dist/appimage/` pour son architecture (tools/appimage/build.sh), construite d'abord si
# elle n'y est pas ; `APPIMAGE=none` construit le système seul, sans GameFlex (pour éprouver le démarrage). La recette
# est dans tools/os/ (mkosi.conf, mkosi.profiles/, mkosi.extra/) ; mkosi tourne dans l'atelier (Dockerfile), un
# conteneur privilégié et jetable : il monte des systèmes de fichiers pour assembler l'image. L'image arm64 se construit
# sur un PC x86_64 par l'émulateur qemu-user, enregistré dans le noyau de la machine (binfmt_misc, qemu-aarch64) : le
# script le vérifie. Rien ne s'installe sur l'hôte.
set -euo pipefail
cd "$(git -C "$(dirname "$0")" rev-parse --show-toplevel)"

fail() {
    echo "✗ $*" >&2
    exit 1
}

machine=${1:-pc}
case "$machine" in
    pc) arch=x86_64 output=gameflex-os-x86_64 ;;
    rpi) arch=aarch64 output=gameflex-os-arm64
        [ -e /proc/sys/fs/binfmt_misc/qemu-aarch64 ] \
            || fail "l'émulateur arm64 (qemu-user) n'est pas enregistré dans le noyau : voir tools/os/README.md" ;;
    *) fail "machine inconnue : $machine (pc ou rpi)" ;;
esac

out=dist/os
staging=$out/staging
rm -rf "${staging:?}"
mkdir -p "$staging/usr/lib/gameflex"
# SES LICENCES ET LES NOTICES DES TIERS (`#913`), comme dans chaque image Docker et dans l'AppImage :
# /usr/share/doc/gameflex/, à côté des fichiers copyright des paquets Debian. public/ ici, la racine du dépôt public.
docs=public
[ -f "$docs/LICENSE-BINARIES.md" ] || docs=.
[ -f "$docs/THIRD-PARTY-NOTICES.md" ] || fail "THIRD-PARTY-NOTICES.md manque"
mkdir -p "$staging/usr/share/doc/gameflex"
cp "$docs/LICENSE" "$docs/LICENSE-BINARIES.md" "$docs/THIRD-PARTY-NOTICES.md" "$docs/THIRD-PARTY-LICENSES.txt" \
    "$staging/usr/share/doc/gameflex/"
if [ "${APPIMAGE:-}" != none ]; then
    appimage=dist/appimage/GameFlex-$arch.AppImage
    if [ ! -f "$appimage" ]; then
        echo "→ l'AppImage (tools/appimage/build.sh)"
        tools/appimage/build.sh
    fi
    [ -f "$appimage" ] || fail "l'AppImage manque ($appimage)"
    # SA FICHE AVEC ELLE (`#941`) : la session compare sa date à celle de l'AppImage installée, et met la plus récente.
    fiche=dist/appimage/gameflex-desktop.json
    [ "$arch" = x86_64 ] || fiche=dist/appimage/gameflex-desktop-$arch.json
    [ "$fiche" -nt "$appimage" ] || fail "la fiche de l'AppImage manque ou est plus ancienne qu'elle ($fiche)"
    cp "$appimage" "$staging/usr/lib/gameflex/GameFlex-$arch.AppImage"
    chmod 755 "$staging/usr/lib/gameflex/GameFlex-$arch.AppImage"
    cp "$fiche" "$staging/usr/lib/gameflex/GameFlex-$arch.AppImage.json"
fi

echo "→ l'atelier (mkosi, QEMU)"
docker build -q -t gameflex-os:latest tools/os >/dev/null

echo "→ l'image (mkosi)"
docker run --rm --privileged -v "$PWD/tools/os:/os:ro" -v "$PWD/$out:/out" -v gameflex-os-cache:/cache \
    gameflex-os:latest sh -c "mkosi --directory /os --profile $machine --output-directory /out --cache-directory /cache \
        --workspace-directory /var/tmp --extra-tree /out/staging:/ --force build \
        && chown $(id -u):$(id -g) /out/$output*"
rm -rf "${staging:?}"
# CE QUE L'IMAGE NE PEUT PAS PERDRE SANS QUE PERSONNE NE LE VOIE (`#1003`) : des paquets que Debian ne fait que
# recommander. Sans wpa_supplicant, la page Réseau montrait la carte Wi-Fi et jamais un réseau (les images de la 0.24.1) ;
# sans tzdata, l'image x86_64 restait en UTC (`#984`) ; sans fdisk (sfdisk), une nouvelle image écrite sur la clé en
# effacerait les données (`#1004`).
for package in wpasupplicant wireless-regdb tzdata fdisk; do
    python3 -I -c 'import json, sys; sys.exit(sys.argv[2] not in {p.get("name") for p in json.load(open(sys.argv[1])).get("packages", [])})' \
        "$out/$output.manifest" "$package" || fail "l'image n'a pas $package ($out/$output.manifest)"
done
ls -l "$out/$output.raw"
