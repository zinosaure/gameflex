#!/bin/sh
# LANCER UN JEU PAR LE MOTEUR D'ASTROHYBRID (chantier 72 ; chantier 89 pour les autres jeux, à l'essai sur la dev).
#
#   run-astrohybrid.sh [options] <jeu>     (l'adaptateur passe le dossier du jeu, ou son eboot.bin, en dernier)
#
# GameFlex ne fournit pas le jeu : il le CONSTRUIT chez le joueur, depuis sa copie. À la première partie (ou quand le
# moteur change), les SELF de la copie sont déballés (tools/unwrap_self.py : ils ne sont pas chiffrés) et reliés en
# programme Linux (tools/relinker) dans le dossier du joueur, APP_FOLDER_PATH, que le kernel monte par compte. Ensuite :
# le dossier de lancement (l'exe, libs/ du moteur, app0/ en liens vers la copie, plus ses modules reliés), et le jeu,
# rendu par la couche graphique de notre Kyty (APS5_GPU_ENGINE=kyty), avec les réglages de KytyPS5 et la fiche du jeu
# que le kernel passe, comme à une partie PS5 (moteur 0.2.0).
set -eu

# Le jeu est le dernier argument : streamex met avant lui la langue qu'il donne à Kyty (`--console-language`, celle
# des réglages de KytyPS5), que le lanceur prend autrement, par GAMEFLEX_LANGUAGE (plus bas).
[ $# -ge 1 ] || { echo "usage: run-astrohybrid.sh [options] <jeu>" >&2; exit 1; }
for game; do :; done
[ -f "$game" ] && game=$(dirname "$game")
app=${APP_FOLDER_PATH:?set by the entrypoint}
engine=$(ls -d /opt/astrohybrid/*/ 2>/dev/null | head -n 1)
engine=${engine%/}
[ -x "$engine/tools/relinker" ] || { echo "[astrohybrid] ERROR: engine not unpacked in /opt/astrohybrid" >&2; exit 1; }

# LES JEUX QUE LE PORT CONNAÎT, chacun à une version précise (le kernel ne propose que celles-là, shared/consoles/ports.go ;
# on le redit ici) : l'exécutable construit, et son dossier de lancement dans le dossier du joueur, que le kernel monte
# par compte et par port. Astro Bot garde le dossier d'avant (`run`, où sont ses sauvegardes) ; chaque autre jeu a le sien.
param="$game/sce_sys/param.json"
title=$(python3 -I -c 'import json,sys; d=json.load(open(sys.argv[1])); print(d.get("titleId",""), d.get("contentVersion",""))' "$param")
id=${title%% *}
case "$title" in
    "PPSA21567 01.019.000") exe=AstroBot.elf; run="$app/run" ;;
    # FF XVI, à l'essai sur la dev (chantier 89) : sur notre Kyty, au banc, ses menus et son ouverture (journal 898).
    "PPSA10665 01.003.004") exe=FF16.elf; run="$app/run-$id" ;;
    # FF VII Rebirth (Unreal), au banc (2026-11-30) : il demande au pont les 27 fonctions graphiques qui rendent 0.
    "PPSA08668 01.080.000") exe=FF7R.elf; run="$app/run-$id" ;;
    # Clair Obscur et Wukong (Unreal 5), au banc de même.
    "PPSA17599 01.500.300") exe=ClairObscur.elf; run="$app/run-$id" ;;
    "PPSA23226 01.000.021") exe=Wukong.elf; run="$app/run-$id" ;;
    *)
        echo "[astrohybrid] ERROR: $(basename "$game") is not a game this port knows ($title)" >&2
        exit 1
        ;;
esac

# Les dossiers de modules du jeu : sce_module/, et prx/ quand il en a un.
module_dirs=sce_module
[ -d "$game/prx" ] && module_dirs="$module_dirs prx"

# ── La construction, une fois par version du moteur ──
stamp=$(sha1sum "$engine/tools/relinker" "$engine/VERSION.txt" | sha1sum | cut -c1-12)
mkdir -p "$run"
if [ ! -f "$run/.built-$stamp" ] || [ ! -x "$run/$exe" ]; then
    echo "[astrohybrid] building $exe from the player's copy (first launch: a minute or two)"
    work="$app/build"
    rm -rf "$work" "$run"/.built-* "$run/$exe" "$run/$exe.gamepatch.json" "$run/app0"
    python3 -I "$engine/tools/unwrap_self.py" "$game/eboot.bin" "$work/eboot.elf"
    # Les dossiers de modules que le relieur traite (sce_module/, et prx/ : Wukong y range ceux de son moteur audio).
    for dir in $module_dirs; do
        mkdir -p "$work/$dir"
        for module in "$game/$dir"/*.prx; do
            python3 -I "$engine/tools/unwrap_self.py" "$module" "$work/$dir/$(basename "$module")"
        done
    done
    ( cd "$work" && "$engine/tools/relinker" eboot.elf "$run/$exe" )
    rm -rf "$work"
    touch "$run/.built-$stamp"
    echo "[astrohybrid] built"
fi

# ── Le correctif « SoftAssert » d'AstroHybrid (son issue #25, Tools/hybrid/make_run_hybrid.py) ──
# Quand la mémoire des commandes de dessin d'une image déborde (« There are too many objects/batches in this scene »,
# command_buffer_writer.ppr.cpp:31), le moteur du jeu ouvre une boîte d'assertion puis s'arrête par int 0x41/0x42 : Astro
# Bot s'arrêtait en arrivant au premier niveau. Le correctif saute la boîte et les deux pièges ; le jeu suit sa propre voie
# d'échec (le bloc est marqué raté, l'image continue). Cherché par contenu, pas par adresse : le relieur Linux ne place pas
# le code au même endroit que l'exe Windows. Une fois par exe, sans effet ensuite. Astro Bot seulement.
[ "$id" = PPSA21567 ] && python3 -I - "$run/$exe" <<'PY'
import sys
path = sys.argv[1]
before = bytes.fromhex("554889e5488d3ded6fbb07488d0dc47fc2074c8d052299e407be1f000000ba0100000031c0e8660eb6ff85c07402cd42488d3d3c54d20731c0e88235fbffcd4131c05dc3")
after = bytes.fromhex("554889e5eb2a3ded6fbb07488d0dc47fc2074c8d052299e407be1f000000ba0100000031c0e8660eb6ff85c07402cd42488d3d3c54d20731c0e88235fbff909031c05dc3")
data = open(path, "rb").read()
if data.count(after) == 1:
    sys.exit(0)
if data.count(before) != 1:
    print("[astrohybrid] WARNING: soft-assert patch not applied (code not found once)", file=sys.stderr)
    sys.exit(0)
open(path, "wb").write(data.replace(before, after))
print("[astrohybrid] soft-assert patch applied")
PY

# ── Le correctif de code de la fiche du jeu (KYTY_GAME_PATCH, que le kernel passe comme à une partie PS5) ──
# Lancé seul, Kyty l'applique en chargeant le jeu ; ici, au programme relié. Sans lui, Astro Bot s'arrête au bout de deux
# minutes (« unsupported texture mip view »), comme lancé par Kyty seul. Chaque mod est remis à son état à chaque partie,
# et une partie sans correctif retire celui de la fois d'avant (noté à côté du programme).
printf '%s' "${KYTY_GAME_PATCH:-}" | python3 -I /opt/apply-gamepatch.py "$run/$exe" "$id" "${title#* }"

# ── Le dossier de lancement ──
# app0/ : un lien par entrée de la copie, sauf les dossiers de modules, réels, qui portent les modules reliés à côté des
# originaux.
for dir in $module_dirs; do mkdir -p "$run/app0/$dir"; done
for entry in "$game"/*; do
    name=$(basename "$entry")
    case " $module_dirs " in *" $name "*) continue ;; esac
    ln -sfn "$entry" "$run/app0/$name"
done
for dir in $module_dirs; do
    for module in "$game/$dir"/*; do
        ln -sfn "$module" "$run/app0/$dir/$(basename "$module")"
    done
done
ln -sfn "$engine/libs" "$run/libs"

# ── Les réglages d'Unreal (KYTY_UE_*, la sortie de la console) ──
# Kyty les écrit dans les fichiers d'un jeu Unreal quand le jeu lit sa ligne de commande ; ici, c'est AnyPS5 qui sert les
# fichiers : le lanceur les écrit avant (la configuration sauvegardée de download0, une copie de la ligne de commande).
# Sans eux, Clair Obscur rendait en 4K et en pleine qualité, jusqu'à épuiser la mémoire de la carte.
for line in "$run"/app0/ue4commandline.txt "$run"/app0/uecommandline.txt; do
    if [ -e "$line" ]; then python3 -I /opt/apply-unreal.py "$run" "$(basename "$line")"; fi
done

# ── Les shaders de Kyty, partagés avec la console du jeu ──
# Le kernel monte en /opt/shaders le dossier `shaders` de la PS5 du compte, celui qu'une partie par l'émulateur monte
# en `_PipelineCache` (portMounts). Seul le magasin de shaders de Kyty se partage (<jeu>.shaders) : il ne dépend
# que du recompilateur, et Kyty l'écrit en place, par ajouts, ce qui suit un lien. Le cache Vulkan (<jeu>.bin) dépend
# du pilote, et l'image PS5 a son RADV corrigé : il reste dans le dossier du port. Partagé lui aussi (première façon),
# chaque partie rejetait celui de l'autre, recompilait tout (82 s d'écran noir) puis l'écrasait.
# Le magasin qu'une partie d'avant avait laissé ici y passe une fois ; à fichier égal, le plus gros reste.
if [ -d /opt/shaders ]; then
    cache="$run/_PipelineCache"
    [ -L "$cache" ] && rm -f "$cache"
    mkdir -p "$cache"
    store="$cache/$id.shaders"
    shared="/opt/shaders/$id.shaders"
    if [ -f "$store" ] && [ ! -L "$store" ]; then
        if [ -e "$shared" ] && [ "$(stat -c %s "$shared")" -ge "$(stat -c %s "$store")" ]; then
            rm -f "$store"
        else
            mv -f "$store" "$shared"
        fi
    fi
    ln -sfn "$shared" "$store"
fi

# ── Les sauvegardes de la PS5, partagées avec l'émulateur ──
# Le kernel monte en /opt/savedata le dossier `savedata` de la PS5 du compte, celui que Kyty monte en `_SaveData`
# (portMounts, chantier 91 ; le porteur, 2026-11-30 : « Ça permettra de reprendre la même sauvegarde entre émulateur et
# portage »). AnyPS5 range les sauvegardes d'un jeu dans `_sd/<dossier>` ; Kyty dans `<identifiant>/<dossier>`, les mêmes
# fichiers de jeu : `_sd` devient un lien vers `savedata/<identifiant>`. AnyPS5 ajoute ses `<dossier>.param` et
# `.blocks` à côté, que Kyty ignore ; un dossier que le port crée, Kyty ne le voit qu'une fois qu'il y a posé ses
# métadonnées (`sce_sys`). Les sauvegardes « mémoire » (sce_sdmemory, Astro Bot) n'ont pas la même forme des deux
# côtés, et ne se partagent pas.
# Celles qu'une partie d'avant avait laissées dans le dossier du port y passent une fois, la plus récente l'emportant
# fichier par fichier ; l'ancien dossier reste à côté (`_sd.avant-partage`).
if [ -d /opt/savedata ]; then
    saves="/opt/savedata/$id"
    mkdir -p "$saves"
    if [ -d "$run/_sd" ] && [ ! -L "$run/_sd" ]; then
        cp -au "$run/_sd/." "$saves/"
        rm -rf "$run/_sd.avant-partage"
        mv "$run/_sd" "$run/_sd.avant-partage"
    fi
    ln -sfn "$saves" "$run/_sd"
fi

# ── Le moteur : AnyPS5 rend par la couche graphique de notre Kyty ──
# Les réglages de Kyty (la mémoire unique, les requêtes d'occlusion, le cache de shaders, la sortie, et ceux de la fiche
# du jeu) sont dans l'environnement : streamex les tient du kernel (GAMEFLEX_EMULATOR_PARAMS, ceux de KytyPS5 de la PS5).
# La mémoire unique compte : sans elle, FF XVI attend 2 s par image un drapeau qu'un de ses shaders écrit (journal 898).
res=${STREAMEX_RESOLUTION:-1280x720}
export APS5_GPU_ENGINE=kyty \
    KYTY_GPU_HOST_MODULE="$engine/libs/libAstroHybridHost.prx" \
    APS5_PAD_TRIGGER_STATE=1 APS5_SAVEDATA_TRANSFER_FALLBACK=1 \
    KYTY_GPU_WIDTH="${res%x*}" KYTY_GPU_HEIGHT="${res#*x}"
# La fenêtre garde le titre de Kyty, comme une partie PS5 : streamex la reconnaît (« Kyty », adapter.json) et y lit la
# cadence et la taille rendue.
# LA FENÊTRE D'ADRESSES QUE LE PONT DONNE À KYTY : elle doit tenir la plage de l'AMM (le gestionnaire de mémoire du
# streaming, 288 Gio), qu'AnyPS5 réserve chez Kyty (moteur 0.1.3, chantier 89), et les réservations du jeu : à 384 Gio,
# celle d'Unreal ne tenait pas (Clair Obscur, « sceKernelReserveVirtualRange failed … 0x8002000c »). 640 Gio, le haut de
# la zone d'application de la console (elle s'arrête à 0xFC00000000) ; au-delà, l'arène d'AnyPS5 ne cède pas la plage.
export KYTY_GPU_GUEST_GIB=${KYTY_GPU_GUEST_GIB:-640}
# LE CACHE DE SHADERS DE MESA (RADV) DANS LE DOSSIER DU JOUEUR, sur disque, à côté de celui de Kyty (_PipelineCache) et
# des sauvegardes (_sd) : sous ~/.cache, il restait dans le conteneur et se perdait à chaque partie.
export MESA_SHADER_CACHE_DIR="$app/cache/mesa"
mkdir -p "$MESA_SHADER_CACHE_DIR"
# LA LANGUE DE LA CONSOLE, celle de la page qui a lancé (chantier 21) : le kernel la passe en GAMEFLEX_LANGUAGE (« fr »
# ou « en »), et la couche système d'AnyPS5 la lit en ANYPS5_LANGUAGE, un numéro de langue de la console (les mêmes que
# `--console-language` de Kyty, emuparams). Sans elle, le jeu partait toujours en anglais.
case "${GAMEFLEX_LANGUAGE:-}" in
    fr) export ANYPS5_LANGUAGE=2 ;;
    en) export ANYPS5_LANGUAGE=1 ;;
esac

cd "$run"
exec "./$exe"
