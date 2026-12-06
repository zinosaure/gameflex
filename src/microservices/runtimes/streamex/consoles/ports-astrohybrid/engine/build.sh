#!/bin/sh
# LE MOTEUR DES PORTS : AnyPS5 et la couche graphique de notre Kyty (AstroHybrid sous Linux), construits depuis leurs
# sources publiques, les correctifs d'AstroHybrid pour AnyPS5, et les nôtres. Rien d'un jeu : chaque jeu se construit
# chez le joueur, depuis sa copie (run-astrohybrid.sh).
#
#   build.sh <version>      → $OUT/AstroHybrid-Linux-X64-<version>.zip (OUT : le dossier courant par défaut)
#
# Tout se fait dans des conteneurs jetables ; les sources et les constructions dans des volumes Docker : port-src,
# port-anyps5-build monté en /build et port-kyty-build en /kb, des chemins que leurs caches CMake retiennent. Plusieurs Go,
# jamais dans un dossier en mémoire vive. Les sources d'AnyPS5 et celles de Kyty ont chacune leur marque (versions et
# correctifs) : une étape déjà faite est sautée, et changer l'une ne reconstruit pas l'autre.
set -eu

version=${1:?usage: build.sh <version>}
here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/../../../../../../.." && pwd)
out=$(cd "${OUT:-.}" && pwd)

# AnyPS5 : la version éprouvée par AstroHybrid, avec ses correctifs.
ASTROHYBRID_URL=https://github.com/jedijak14/AstroHybrid.git
ASTROHYBRID_COMMIT=b6f5171e84a1c64bc1c9f05c47ab183eaf7e60e5
ANYPS5_URL=https://github.com/boykopovar/AnyPS5.git
ANYPS5_COMMIT=319621ba2e578bd053b0baba2877fe70520e0737
# Notre Kyty : le dépôt officiel au commit de tools/kyty/build.sh, nos correctifs (tools/kyty/patches), puis ceux de la
# couche graphique (kyty-gameflex/). Un seul endroit pour avancer la base : tools/kyty/build.sh.
KYTY_URL=https://github.com/KytyPS5/KytyPS5.git
KYTY_COMMIT=$(sed -n 's/^BASE=//p' "$root/tools/kyty/build.sh")
[ -n "$KYTY_COMMIT" ] || { echo "[moteur] la base de Kyty est introuvable dans tools/kyty/build.sh" >&2; exit 1; }

docker build -q -t port-anyps5-build:trixie -f "$here/Dockerfile.anyps5" "$here" >/dev/null
docker build -q -t port-kyty-build:trixie -f "$here/Dockerfile.kyty" "$here" >/dev/null
for volume in port-src port-anyps5-build port-kyty-build; do docker volume create "$volume" >/dev/null; done

anyps5_stamp="$ASTROHYBRID_COMMIT-$ANYPS5_COMMIT-$(cat "$here"/anyps5/*.patch | sha1sum | cut -c1-12)"
kyty_stamp="$KYTY_COMMIT-$(cat "$root"/tools/kyty/patches/*.patch "$here"/kyty-gameflex/*.patch | sha1sum | cut -c1-12)"
in_volume() {
    image=$1; shift
    docker run --rm --label gameflex.prisme=probe -v port-src:/w -v port-anyps5-build:/build -v port-kyty-build:/kb \
        -v "$here:/engine:ro" -v "$root/tools/kyty/patches:/kyty-patches:ro" -v "$out:/out" "$image" sh -c "
        git config --global --add safe.directory '*'
        git config --global user.email port@localhost; git config --global user.name port; $*"
}

echo "[moteur] sources d'AnyPS5"
in_volume port-kyty-build:trixie "
    set -e
    [ -f /w/.anyps5-$anyps5_stamp ] && exit 0
    rm -rf /w/astrohybrid /w/anyps5 /w/.anyps5-*
    git clone -q $ASTROHYBRID_URL /w/astrohybrid && git -C /w/astrohybrid checkout -q $ASTROHYBRID_COMMIT
    git clone -q $ANYPS5_URL /w/anyps5 && cd /w/anyps5 && git checkout -q $ANYPS5_COMMIT
    git am -q --keep-cr /w/astrohybrid/Source/anyps5/*.patch /engine/anyps5/*.patch
    git submodule update --init --recursive -q
    touch /w/.anyps5-$anyps5_stamp"

echo "[moteur] sources de Kyty"
# Comme tools/kyty/build.sh : la base seule (clone superficiel), ses dépendances, puis les correctifs en commits d'une
# identité fixe.
in_volume port-kyty-build:trixie "
    set -e
    [ -f /w/.kyty-$kyty_stamp ] && exit 0
    rm -rf /w/kyty /w/.kyty-*
    git init -q /w/kyty && cd /w/kyty && git remote add origin $KYTY_URL
    git fetch -q --depth 1 origin $KYTY_COMMIT && git checkout -q --detach $KYTY_COMMIT
    git submodule update -q --init --recursive --depth 1
    export GIT_AUTHOR_NAME=GameFlex GIT_AUTHOR_EMAIL=gameflex@users.noreply.github.com
    export GIT_COMMITTER_NAME=GameFlex GIT_COMMITTER_EMAIL=gameflex@users.noreply.github.com
    git am -q --keep-cr --committer-date-is-author-date /kyty-patches/*.patch /engine/kyty-gameflex/*.patch
    touch /w/.kyty-$kyty_stamp"

echo "[moteur] AnyPS5 (une vingtaine de minutes la première fois)"
in_volume port-anyps5-build:trixie "
    set -e
    cd /w/anyps5
    cmake -S . -B /build -G Ninja -DCMAKE_BUILD_TYPE=Release -DCMAKE_C_COMPILER=gcc -DCMAKE_CXX_COMPILER=g++ >/dev/null
    cmake --build /build --parallel 8 >/dev/null
    cmake --build /build --target libs --parallel 8 >/dev/null
    python3 -I /engine/link-agc-fallback.py /build"

echo "[moteur] Kyty (une quinzaine de minutes la première fois)"
# Liée ensuite en bibliothèque partagée (link-kyty-gpu.py) : code indépendant de la position, TLS du modèle initial.
in_volume port-kyty-build:trixie "
    set -e
    [ -f /kb/build.ninja ] || cmake -S /w/kyty -B /kb -G Ninja -DCMAKE_BUILD_TYPE=Release -DCMAKE_C_COMPILER=clang \
        -DCMAKE_CXX_COMPILER=clang++ -DCMAKE_POSITION_INDEPENDENT_CODE=OFF \
        '-DCMAKE_C_FLAGS=-fPIC -ftls-model=initial-exec' '-DCMAKE_CXX_FLAGS=-fPIC -ftls-model=initial-exec' \
        -DKYTY_BUILD_LAUNCHER=OFF >/dev/null
    cmake --build /kb --target kyty_emulator --parallel 8 >/dev/null"

echo "[moteur] la couche graphique : la table complète, kyty_gpu.so et les trois bibliothèques de remplacement"
in_volume port-kyty-build:trixie "
    set -e
    git -C /w/kyty checkout -q -- src/hybrid/kytyGpuNids.inc
    python3 -I /engine/gen-kyty-gpu-nids.py /w/kyty/src /w/anyps5
    python3 -I /engine/gen-linux-exports.py /w/kyty/src/hybrid/kytyGpuNids.inc /kb/gen
    ln -sfn /build/core/libs/libs /anyps5libs
    python3 -I /engine/link-kyty-gpu.py /kb /w/kyty /kb/gen /kb/out"

echo "[moteur] le paquet"
in_volume port-kyty-build:trixie "
    set -e
    rm -rf /tmp/pkg && mkdir -p /tmp/pkg/AstroHybrid-Linux-X64/libs /tmp/pkg/AstroHybrid-Linux-X64/tools
    E=/tmp/pkg/AstroHybrid-Linux-X64
    cp /build/core/libs/libs/*.prx \$E/libs/
    cp /kb/out/kyty_gpu.so /kb/out/libSceAgc.prx /kb/out/libSceAgcDriver.prx /kb/out/libSceVideoOut.prx \$E/libs/
    cp /build/core/relinker/relinker /w/anyps5/tools/unwrap_self.py \$E/tools/
    chmod 755 \$E/tools/relinker \$E/tools/unwrap_self.py
    { echo 'AstroHybrid sous Linux (GameFlex) $version'
      echo \"AnyPS5 \$(git -C /w/anyps5 rev-parse --short=8 $ANYPS5_COMMIT) + \$(ls /w/astrohybrid/Source/anyps5/*.patch | wc -l) correctifs AstroHybrid + \$(ls /engine/anyps5/*.patch | wc -l) GameFlex ; KytyPS5 officiel \$(echo $KYTY_COMMIT | cut -c1-7) + \$(ls /kyty-patches/*.patch | wc -l) correctifs GameFlex + \$(ls /engine/kyty-gameflex/*.patch | wc -l) de la couche graphique.\"
      echo 'Le jeu se construit chez le joueur, depuis sa copie : rien du jeu ici.'; } > \$E/VERSION.txt
    cd /tmp/pkg && python3 -I -c \"
import os, sys, zipfile
with zipfile.ZipFile(sys.argv[1], 'w', zipfile.ZIP_DEFLATED) as z:
    for root, dirs, files in os.walk('AstroHybrid-Linux-X64'):
        dirs.sort()
        z.write(root, root + '/')
        for name in sorted(files):
            z.write(os.path.join(root, name), os.path.join(root, name))
\" /out/AstroHybrid-Linux-X64-$version.zip
    echo \"\$(ls \$E/libs | wc -l) bibliothèques ; \$(head -2 \$E/VERSION.txt | tail -1)\""
ls -la "$out/AstroHybrid-Linux-X64-$version.zip"
