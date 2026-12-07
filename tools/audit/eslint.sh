#!/usr/bin/env bash
# L'AUDIT ESLINT D'EDGE, dans un conteneur jetable (le porteur, 2026-11-30 : un contrôle permanent, comme l'audit i18n).
#
#   tools/audit/eslint.sh            l'audit, en lecture seule ; sortie 1 s'il reste une erreur
#   tools/audit/eslint.sh --fix      corrige ce qu'eslint sait corriger seul (les accolades) ; un fichier se réécrit en
#                                    place, il garde son propriétaire
#   tools/audit/eslint.sh <chemins>  seulement ces fichiers ou dossiers, relatifs à src/microservices/edge/src/app
#   tools/audit/eslint.sh -f json    une option d'eslint passe telle quelle (ici, la sortie en JSON)
#
# Ni eslint ni ses greffons ne s'installent sur l'hôte ni dans package.json : une image node officielle, des versions
# épinglées, le cache npm dans un volume Docker (`gameflex-eslint-cache`). Les règles : tools/audit/eslint.config.mjs.
set -euo pipefail

ROOT=$(cd "$(dirname "$0")/../.." && pwd)
mode=ro
targets=()
options=()
for argument in "$@"; do
    if [ "$argument" = "--fix" ]; then
        mode=rw
        options+=(--fix)
    elif [ "${argument#-}" != "$argument" ] || [ "${previous:-}" = "-f" ]; then
        options+=("$argument")
    else
        targets+=("app/${argument#./}")
    fi
    previous=$argument
done
if [ "${#targets[@]}" -eq 0 ]; then
    targets=("app/**/*.{js,jsx}")
fi

docker run --rm -e npm_config_cache=/cache -v gameflex-eslint-cache:/cache \
    -v "$ROOT/tools/audit/eslint.config.mjs:/lint/eslint.config.mjs:ro" \
    -v "$ROOT/src/microservices/edge/src/app:/lint/app:$mode" \
    -w /lint node:20 sh -c '
        npm init -y >/dev/null 2>&1 &&
        npm install --silent --no-audit --no-fund eslint@9.17.0 @eslint/js@9.17.0 eslint-plugin-react@7.37.2 \
            eslint-plugin-react-hooks@5.2.0 globals@15.14.0 >/dev/null 2>&1 &&
        npx eslint -c /lint/eslint.config.mjs --ignore-pattern "app/skeleton/**" "$@"
    ' eslint "${options[@]}" "${targets[@]}"
