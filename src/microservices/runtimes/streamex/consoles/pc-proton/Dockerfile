# ============================================================
#  streamex-pc-proton : Proton, le second émulateur du PC (chantier 99 ;
#  « Proton (streamex) » dans le préréglage d'un jeu, à côté de « Wine
#  (streamex) »).
#
#  L'IMAGE PC, GE-PROTON À LA PLACE DE NOTRE WINE : le même squelette (Weston,
#  Xwayland, PulseAudio, streamex, RADV corrigé), le même run-pc.sh et le même
#  bac à sable — uid 1000, aucune capacité, aucun réseau. GAMEFLEX_PC_RUNNER
#  fait passer run-pc.sh par le script `proton` de GE-Proton, lancé directement :
#  sans umu-launcher, qui ferait tourner Proton dans le conteneur de Valve et
#  demanderait les droits de Steam (AppArmor, seccomp levé) et du réseau.
#
#  CE QU'IL APPORTE EN PLUS DE NOTRE WINE : les correctifs par jeu (protonfixes),
#  les codecs des vidéos (beaucoup de cinématiques restent noires sous Wine
#  seul), et ses propres DXVK et VKD3D-Proton. Il joue la même installation que
#  Wine (installs/pc/<jeu>) : changer d'émulateur ne réinstalle pas le jeu.
#
#  GE-Proton n'est pas dans l'image : il se déballe au lancement depuis
#  cores/pc/, comme Wine (chantier 29).
# ============================================================
ARG STREAMEX_PC=streamex-pc
FROM ${STREAMEX_PC}

# python3 entier : le script `proton` et protonfixes (json, csv, uuid, ctypes…),
# que python3-minimal n'a pas.
RUN apt-get update \
    && apt-get install -y --no-install-recommends python3 \
    && rm -rf /var/lib/apt/lists/*

ARG PROTON_FILE=GE-Proton11-16-x86_64.tar.gz
ARG PROTON_TESTED="${PROTON_FILE}"
ENV GAMEFLEX_EMULATOR_FILE=${PROTON_FILE} GAMEFLEX_EMULATOR_DIR=/gameflex/cores/pc \
    GAMEFLEX_EMULATOR_PATTERN="GE-Proton*-x86_64.tar.gz" GAMEFLEX_EMULATOR_NAME="Proton" \
    GAMEFLEX_EMULATOR_TESTED="${PROTON_TESTED}" \
    GAMEFLEX_PC_RUNNER=proton
LABEL gameflex.emulator.file=${PROTON_FILE} \
    gameflex.emulator.pattern="GE-Proton*-x86_64.tar.gz" \
    gameflex.emulator.tested="${PROTON_TESTED}"
