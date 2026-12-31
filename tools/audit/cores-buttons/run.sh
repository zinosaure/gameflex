#!/usr/bin/env bash
# CE QUE CHAQUE CŒUR RÉTRO DÉCLARE DE SES BOUTONS (chantier 112, `#1033`), pour tenir names.json, que controllers.mjs compare à nos
# manettes. À refaire quand un cœur change ou qu'une console s'ajoute.
#
#   CORES=<dossier des cœurs> GAMES=<dossier des jeux> tools/audit/cores-buttons/run.sh <console>/<cœur>_libretro.so [jeu]
#
# Un cœur à la fois, avec un jeu (un chemin sous GAMES) si le cœur en veut un. Rien ne s'installe : gcc et les bibliothèques des
# cœurs sont ceux de l'image du rétro. Un cœur qui attend une carte graphique ne déclare rien ici (la N64, la Dreamcast) : ses
# noms viennent de sa source, dite dans names.json.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
core=$1 game=${2:-none}
docker run --rm --network none --memory 4g -v "$here:/probe:ro" -v "${CORES:?le dossier des cœurs}:/cores:ro" -v "${GAMES:-$here}:/games:ro" \
    --entrypoint sh gameflex-retrogaming:latest -c 'gcc -w -O1 -o /tmp/probe /probe/probe.c -ldl && exec /tmp/probe "/cores/$1" "/games/$2"' sh "$core" "$game" 2>&1 | grep -aE '^  dev1 |^load|dlopen'
