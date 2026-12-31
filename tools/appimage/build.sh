#!/usr/bin/env bash
# L'APPIMAGE DE GAMEFLEX (chantier 70) : le programme du PC, le bundle d'edge, la fenêtre (Electron), ffmpeg — un seul
# fichier, rendu dans `dist/appimage/` avec ce qui se publie à côté de lui :
#   GameFlex-x86_64.AppImage        l'AppImage ;
#   GameFlex-x86_64.AppImage.zsync  sa mise à jour par différence (AppImageUpdate, Gear Lever) ;
#   gameflex-desktop.json           sa fiche (version, date, taille, SHA-256) : la console d'une AppImage installée la
#                                   lit pour se mettre à jour (update.go) ; sa date est celle inscrite dans le
#                                   programme, c'est elle qui dit qu'une construction est plus récente (`#941`).
#
#   tools/appimage/build.sh
#
# LE PROGRAMME DU PC : construit depuis ses sources quand elles sont là (le dépôt de GameFlex), sinon pris dans son
# archive publiée — `GAMEFLEX_DESKTOP_BUNDLE`, le chemin de `gameflex-desktop-x86_64.tar.gz` téléchargé de la Release
# de la même version (le programme et sa fenêtre, sous LICENSE-BINARIES.md). C'est ainsi qu'on construit sa propre
# AppImage depuis le dépôt public : tout le reste s'y trouve.
#
# Le bundle d'edge doit être construit pour cette version (`npm run build` dans edge : build-info.json porte la version
# de VERSION) — publish.sh le fait pour l'APK juste avant. Rien ne s'installe sur l'hôte : le programme se construit
# sur Debian 12 (program.Dockerfile), l'AppImage dans l'atelier (Dockerfile).
#
# `GAMEFLEX_DOWNLOADS_URL` (un banc d'essai, launch.sh ; comme pour son APK, src/mobileapp/docker-entrypoint.sh) :
# l'adresse où le programme cherche sa mise à jour, et l'AppImage, son .zsync et sa fiche servis sous le /downloads
# d'edge. Vide, la Release du dépôt public (tools/publish.sh la vide).
# `GAMEFLEX_UPDATE_INFORMATION` : l'adresse de mise à jour inscrite dans l'AppImage (zsync) ; par défaut, ce même
# /downloads ou la Release. Une AppImage construite ailleurs la remplace par la sienne, ou la vide (aucune).
set -euo pipefail
cd "$(git -C "$(dirname "$0")" rev-parse --show-toplevel)"
fail() {
    echo "✗ $*" >&2
    exit 1
}

# L'ARCHITECTURE (chantier 93, P5) : x86_64 (un PC, par défaut) ou aarch64 (un Raspberry Pi, `ARCH=aarch64`) — le
# programme compilé en croisé (program.Dockerfile), l'atelier construit en arm64 par l'émulateur qemu-user.
arch=${ARCH:-x86_64}
case "$arch" in
    x86_64) platform=linux/amd64 ;;
    # L'atelier arm64 tourne sous qemu-user, enregistré dans le noyau — l'enregistrement tombe à chaque redémarrage :
    # sans lui, l'atelier mourait sur « exec format error », après le programme déjà compilé.
    aarch64) platform=linux/arm64
        [ "$(uname -m)" = aarch64 ] || [ -e /proc/sys/fs/binfmt_misc/qemu-aarch64 ] \
            || fail "l'émulateur arm64 (qemu-user) n'est pas enregistré dans le noyau : voir tools/os/README.md" ;;
    *) fail "architecture inconnue : $arch (x86_64 ou aarch64)" ;;
esac
downloads=${GAMEFLEX_DOWNLOADS_URL:-}
downloads=${downloads%/}
if [ -n "$downloads" ]; then
    update_information=${GAMEFLEX_UPDATE_INFORMATION-"zsync|$downloads/GameFlex-$arch.AppImage.zsync"}
else
    update_information=${GAMEFLEX_UPDATE_INFORMATION-"gh-releases-zsync|zinosaure|gameflex|latest|GameFlex-$arch.AppImage.zsync"}
fi

# La version : celle de VERSION (le dépôt de GameFlex), sinon GAMEFLEX_VERSION — celle de l'archive du programme et du
# bundle d'edge (construit avec la même GAMEFLEX_VERSION dans l'environnement).
if [ -f VERSION ]; then
    version=$(tr -d '[:space:]' < VERSION)
else
    version=${GAMEFLEX_VERSION:?la version à construire : GAMEFLEX_VERSION=x.y.z, celle de l\'archive du programme}
fi
# Les licences de GameFlex : public/ ici, la racine du dépôt public.
docs=public
[ -f "$docs/LICENSE-BINARIES.md" ] || docs=.
[ -f "$docs/LICENSE-BINARIES.md" ] || fail "LICENSE-BINARIES.md manque"
web=src/microservices/edge/src/dist
[ -f "$web/index.html" ] || fail "le bundle d'edge manque ($web) : npm run build dans gameflex-edge"
built=$(sed -n 's/.*"version":"\([^"]*\)".*/\1/p' "$web/build-info.json" 2>/dev/null || true)
[ "$built" = "$version" ] || fail "le bundle d'edge est celui de « $built », pas de $version : le reconstruire"
# …et construit après ses sources (`#941` : une image de GameFlex OS a emporté l'interface d'avant, le bundle n'avait
# pas été refait) : un fichier d'edge plus récent que lui, il est à reconstruire.
if [ -d src/microservices/edge/src/app ]; then
    stale=$(find src/microservices/edge/src/app -type f -newer "$web/build-info.json" -print -quit)
    [ -z "$stale" ] || fail "le bundle d'edge est plus ancien que ses sources ($stale) : npm run build dans gameflex-edge"
fi

out=dist/appimage
mkdir -p "$out/program"
# LA DATE DE LA CONSTRUCTION, la même dans le programme et dans sa fiche (comme l'APK : BUILT_AT_ISO) ; le programme
# l'emporte dans son dossier (`built-at`), que l'archive publiée du programme garde avec lui.
if [ -d src/mobileapp/kernel/cmd/desktop ]; then
    built_at=$(date -u +%Y-%m-%dT%H:%M:%SZ)
    echo "→ le programme du PC ($version, $built_at), depuis ses sources"
    image=gameflex-desktop-program:$arch
    docker build -q --target "$arch" -t "$image" -f tools/appimage/program.Dockerfile tools/appimage >/dev/null
    docker run --rm --entrypoint sh -e CGO_ENABLED=1 -e GOTOOLCHAIN=auto -e GOFLAGS=-buildvcs=false \
        -v gameflex-gomod-cache:/go/pkg/mod -v "$PWD/src/mobileapp:/workspace" -v "$PWD/src/microservices/shared:/shared" \
        -v "$PWD/src/microservices/kernel/extras/credential/src:/credential" -v "$PWD/$out/program:/program" \
        -w /workspace/kernel "$image" \
        -c "export PATH=\$PATH:/usr/local/go/bin; go build -trimpath -ldflags='-s -w -checklinkname=0 -X main.version=$version -X main.builtAt=$built_at -X main.downloadsURL=$downloads' \
            -o /program/gameflex-desktop ./cmd/desktop && chown -R $(id -u):$(id -g) /program"
    # CE QU'IL DEMANDE AU SYSTÈME : plus que la glibc 2.34, il ne se lancerait plus sur Ubuntu 22.04 ni Debian 12.
    needs=$(docker run --rm --entrypoint sh -v "$PWD/$out/program:/program:ro" "$image" -c "readelf -W -V /program/gameflex-desktop" | grep -oE 'GLIBC_2\.[0-9]+' | sort -uV | tail -1)
    [ "$(printf '%s\n' GLIBC_2.34 "$needs" | sort -V | tail -1)" = GLIBC_2.34 ] || fail "le programme du PC demande $needs : le construire sur un système plus ancien (program.Dockerfile)"
    rm -rf "${out:?}/program/window"
    mkdir -p "$out/program/window"
    cp src/mobileapp/kernel/cmd/desktop/window/main.js src/mobileapp/kernel/cmd/desktop/window/guide.js src/mobileapp/kernel/cmd/desktop/window/package.json "$out/program/window/"
    echo "$built_at" > "$out/program/built-at"
else
    bundle=${GAMEFLEX_DESKTOP_BUNDLE:-}
    [ -f "$bundle" ] || fail "le programme du PC n'est pas dans ce dépôt : GAMEFLEX_DESKTOP_BUNDLE=<gameflex-desktop-x86_64.tar.gz de la Release $version>"
    echo "→ le programme du PC ($version), depuis $bundle"
    rm -rf "${out:?}/program"
    mkdir -p "$out/program"
    tar -xzf "$bundle" -C "$out/program"
    [ -x "$out/program/gameflex-desktop" ] && [ -f "$out/program/window/main.js" ] || fail "$bundle n'est pas l'archive du programme du PC"
    built_at=$(cat "$out/program/built-at" 2>/dev/null || true)
    [ -n "$built_at" ] || fail "$bundle ne dit pas la date de son programme (built-at)"
fi

echo "→ l'atelier (ffmpeg, Electron, appimagetool) — $arch"
docker build -q --platform "$platform" -t "gameflex-appimage:$arch" tools/appimage >/dev/null

echo "→ l'AppImage"
docker run --rm -e GAMEFLEX_VERSION="$version" -e OWNER="$(id -u):$(id -g)" -e GAMEFLEX_UPDATE_INFORMATION="$update_information" \
    -v "$PWD/$out/program/gameflex-desktop:/in/gameflex-desktop:ro" -v "$PWD/$web:/in/web:ro" \
    -v "$PWD/$out/program/window:/in/window:ro" -v "$PWD/$docs:/in/docs:ro" -v "$PWD/$out:/out" \
    --platform "$platform" "gameflex-appimage:$arch"

echo "→ sa fiche"
# La fiche du PC garde son nom (la Release, update.go) ; celle du Pi porte son architecture.
fiche=gameflex-desktop.json
[ "$arch" = x86_64 ] || fiche=gameflex-desktop-$arch.json
python3 - "$out/GameFlex-$arch.AppImage" "$version" "$built_at" > "$out/$fiche" <<'PY'
import hashlib, json, os, sys
path, version, built_at = sys.argv[1], sys.argv[2], sys.argv[3]
digest = hashlib.sha256()
with open(path, "rb") as image:
    for block in iter(lambda: image.read(1 << 20), b""):
        digest.update(block)
print(json.dumps({"version": version, "builtAt": built_at,
                  "size": os.path.getsize(path), "sha256": digest.hexdigest(), "file": os.path.basename(path)}, indent=2))
PY

# UN BANC D'ESSAI SERT SON AppImage là où son programme cherche sa mise à jour : sous le /downloads d'edge, la fiche en
# dernier (une console ne lit jamais une fiche dont l'AppImage n'est pas encore là).
if [ -n "$downloads" ]; then
    served=src/microservices/edge/src/public/downloads
    echo "→ servie sous $downloads"
    for file in "GameFlex-$arch.AppImage" "GameFlex-$arch.AppImage.zsync" "$fiche"; do
        [ -f "$out/$file" ] || continue
        cp -f "$out/$file" "$served/.$file.part"
        mv -f "$served/.$file.part" "$served/$file"
    done
fi
ls -l "$out"
