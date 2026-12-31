# ============================================================
#  streamex-pc : les jeux Windows (PC) sous Wine, diffusés en WebRTC par
#  streamex (chantier 97).
#
#  UN JEU PC EST UN DOSSIER DÉJÀ INSTALLÉ (roms/pc/<Jeu>/), tel que son
#  magasin ou son installateur l'a laissé, OU UNE ISO qui se lance telle quelle
#  (run-pc.sh la monte, sans la déballer). L'image n'installe rien et ne touche
#  pas aux protections d'un jeu.
#
#  CE QUI FAIT TOURNER LE JEU : trois pièces prises chacune à sa source
#  (le porteur, 2026-12-05 : « Wine + DXVK + VKD3D » plutôt que GE-Proton ou
#  le Proton de Valve), rangées dans cores/pc/ et déballées au lancement,
#  comme l'émulateur de toute console (chantier 29) :
#    - Wine : la construction `wine-proton` de Kron4ek (github.com/Kron4ek/
#      Wine-Builds), le Wine de Valve avec ses correctifs pour les jeux, en
#      WoW64 — un Wine 64 bits qui fait aussi tourner le code 32 bits, sans
#      aucune bibliothèque 32 bits dans l'image ;
#    - DXVK : Direct3D 9, 10 et 11 traduits en Vulkan ;
#    - VKD3D-Proton : Direct3D 12 traduit en Vulkan.
#
#  Le reste est le squelette de la PS5 : Weston headless + Xwayland pour un
#  DRI3 présentable, PulseAudio en puits nul, le binaire streamex. Et le même
#  RADV corrigé : les jeux Unreal récents passent par les mesh shaders, comme
#  Kyty.
# ============================================================
ARG STREAMEX_BIN=streamex-bin
FROM ${STREAMEX_BIN} AS skeleton

# MESA ET RADV : les deux étapes de l'image PS5, à l'identique (même texte,
# mêmes fichiers) pour que Docker reprenne ses couches au lieu de reconstruire
# RADV. Le pourquoi de chacune est dans consoles/ps5/Dockerfile.
FROM debian:trixie-slim AS mesa
ENV DEBIAN_FRONTEND=noninteractive
RUN echo "deb http://deb.debian.org/debian trixie-backports main" \
        > /etc/apt/sources.list.d/backports.list \
    && apt-get update \
    && apt-get install -y --no-install-recommends -t trixie-backports \
        libgl1-mesa-dri mesa-vulkan-drivers libegl-mesa0 libgbm1 libglx-mesa0 mesa-va-drivers \
    && rm -rf /var/lib/apt/lists/*

FROM mesa AS radv
COPY src/microservices/runtimes/streamex/consoles/mesa/ /radv/
COPY src/microservices/runtimes/streamex/consoles/ps5/mesa/ /radv/
RUN bash /radv/build-radv.sh /radv/out /radv/radv-mesh-stale-drawid.patch /radv/radv-gang-preambles.patch

FROM mesa
LABEL gameflex.prune=keep

# Le squelette de la PS5, plus ce que Wine charge à l'exécution :
#   - libvulkan1 : DXVK et VKD3D-Proton passent par le chargeur Vulkan ;
#   - libsdl2 : la manette, que winebus présente au jeu en XInput ;
#   - libgnutls30, libfontconfig1, libxrandr2, libxinerama1, libxcursor1,
#     libxi6, libxcomposite1, libxfixes3, libxrender1 : le pilote X11 de Wine,
#     ses polices et ses connexions chiffrées ;
#   - gstreamer et ses greffons : les vidéos des jeux (Media Foundation passe
#     par winegstreamer) ;
#   - xz-utils, zstd : le déballage de Wine (.tar.xz) et de VKD3D-Proton (.tar.zst) ;
#   - mangohud : la cadence et le temps par image, en surimpression ou dans un
#     journal, pour DXVK comme pour VKD3D-Proton (une couche Vulkan) ;
#   - python3-minimal : lnk-target.py, qui lit le raccourci créé par
#     l'installateur d'un jeu ;
#   - slirp4netns, nftables : internet pour un jeu à qui l'administrateur l'a
#     ouvert (#933, sandbox.sh), et seulement internet.
RUN apt-get update \
    && apt-get install -y --no-install-recommends \
        openbox pulseaudio pulseaudio-utils dbus dbus-x11 \
        weston xwayland \
        fontconfig fonts-dejavu-core \
        x11-xserver-utils xauth xdotool procps \
        libpulse0 libopenh264-8 libopus0 libva2 libva-drm2 \
        libxcb-cursor0 libxcb-icccm4 libxcb-image0 libxcb-keysyms1 \
        libxcb-randr0 libxcb-render-util0 libxcb-shape0 libxcb-xinerama0 \
        libxcb-xkb1 libxkbcommon-x11-0 libxkbcommon0 \
        libx11-xcb1 libsm6 libice6 libglib2.0-0 libfreetype6 \
        libudev1 libcap2 \
        ca-certificates curl \
        libvulkan1 libsdl2-2.0-0 libgnutls30 libfontconfig1 \
        libxrandr2 libxinerama1 libxcursor1 libxi6 libxcomposite1 libxfixes3 libxrender1 \
        libgstreamer1.0-0 gstreamer1.0-plugins-base gstreamer1.0-plugins-good gstreamer1.0-libav \
        xz-utils zstd mangohud python3-minimal \
        slirp4netns nftables \
    && rm -rf /var/lib/apt/lists/*

COPY --from=radv /radv/out/libvulkan_radeon.so /usr/lib/x86_64-linux-gnu/libvulkan_radeon.so
COPY --from=radv /radv/out/mesa-version /radv/out/libvulkan_radeon.so.sha256 /radv/out/*.patch /usr/share/doc/gameflex/radv/
RUN installed=$(dpkg-query -W -f='${Version}' mesa-vulkan-drivers) \
    && built=$(cat /usr/share/doc/gameflex/radv/mesa-version) \
    && if [ "$installed" != "$built" ]; then \
        echo "mesa-vulkan-drivers installé en $installed, RADV construit depuis $built : l'apt de l'étape finale a monté Mesa. Reconstruire sans cache" >&2; \
        exit 1; \
    fi \
    && sha256sum --check --quiet /usr/share/doc/gameflex/radv/libvulkan_radeon.so.sha256 \
    && if ldd -r /usr/lib/x86_64-linux-gnu/libvulkan_radeon.so 2>&1 | grep -E 'not found|undefined symbol'; then \
        exit 1; \
    fi

RUN id pulse >/dev/null 2>&1 || useradd -r -d /var/run/pulse -s /usr/sbin/nologin pulse
RUN groupadd -f pulse-access && usermod -aG pulse-access root && usermod -aG pulse-access pulse

# WINE EST « L'ÉMULATEUR » DE LA CONSOLE : le fichier que l'étiquette nomme,
# que le kernel exige dans cores/pc/ et que unpack-emulator déballe. DXVK et
# VKD3D-Proton l'accompagnent dans le même dossier ; l'entrypoint les déballe
# à leur tour (le plus récent de chacun, ou ceux que nomment leurs ARG).
ARG WINE_FILE=wine-proton-11.0-3-amd64-wow64.tar.xz
ARG WINE_TESTED="${WINE_FILE}"
ARG DXVK_FILE=dxvk-3.2.1.tar.gz
ARG VKD3D_FILE=vkd3d-proton-3.2.tar.zst
ENV GAMEFLEX_EMULATOR_FILE=${WINE_FILE} GAMEFLEX_EMULATOR_DIR=/gameflex/cores/pc \
    GAMEFLEX_EMULATOR_PATTERN="wine-*-amd64-wow64.tar.xz" GAMEFLEX_EMULATOR_NAME="Wine" \
    GAMEFLEX_EMULATOR_TESTED="${WINE_TESTED}" \
    GAMEFLEX_DXVK_FILE=${DXVK_FILE} GAMEFLEX_VKD3D_FILE=${VKD3D_FILE}
LABEL gameflex.emulator.file=${WINE_FILE} \
    gameflex.emulator.pattern="wine-*-amd64-wow64.tar.xz" \
    gameflex.emulator.tested="${WINE_TESTED}"
COPY src/microservices/runtimes/streamex/consoles/unpack-emulator.sh /usr/local/bin/unpack-emulator

COPY --from=skeleton /streamex /usr/local/bin/streamex
COPY --from=skeleton /openbox.xml /etc/xdg/openbox/rc.xml
COPY --from=skeleton /ffmpeg/lib/ /usr/local/lib/
COPY --from=skeleton /ffmpeg/*.tar.xz /usr/share/doc/gameflex/sources/
RUN ldconfig
COPY --from=skeleton /sdiag-guid /usr/local/bin/sdiag-guid
COPY --from=skeleton /textfield.exe /opt/pc/textfield.exe
COPY src/microservices/runtimes/streamex/consoles/pc/entrypoint.sh /entrypoint.sh
COPY src/microservices/runtimes/streamex/consoles/pc/run-pc.sh src/microservices/runtimes/streamex/consoles/pc/sandbox.sh \
    src/microservices/runtimes/streamex/consoles/pc/lnk-target.py /opt/pc/
COPY src/microservices/runtimes/streamex/consoles/pc/system.pa /opt/pulse/system.pa
COPY src/microservices/runtimes/streamex/consoles/pc/adapter.json /opt/adapter.json

# LA MANETTE : une manette Xbox 360 (045e:028e), celle que Windows et ses jeux
# connaissent le mieux. SDL la reconnaît à son identifiant ; winebus la
# présente au jeu en XInput. Les boutons suivent la disposition de la manette
# virtuelle de streamex, la même que l'image Xbox 360 (x en b3, y en b2).
# Le jeu la voit toujours : le joueur ne choisit que la manette dessinée
# (edge, pc-games.js). Une DualSense faite par Wine depuis un nœud `event`
# n'atteint pas le jeu (journal 965).
ENV STREAMEX_PAD_VENDOR=0x045e \
    STREAMEX_PAD_PRODUCT=0x028e
ENV SDL_GAMECONTROLLERCONFIG="030000005e0400008e02000011010000,Xbox 360 Controller,a:b0,b:b1,x:b3,y:b2,back:b6,guide:b8,start:b7,leftstick:b9,rightstick:b10,leftshoulder:b4,rightshoulder:b5,dpup:h0.1,dpdown:h0.4,dpleft:h0.8,dpright:h0.2,leftx:a0,lefty:a1,rightx:a3,righty:a4,lefttrigger:a2,righttrigger:a5,platform:Linux,"

# Les caches et le préfixe Wine : montés par le kernel, par compte et par jeu
# (voir run-pc.sh). Sans montage, ils restent dans le conteneur et partent avec
# lui.
ENV GAMEFLEX_PC_PREFIX=/opt/prefix GAMEFLEX_PC_SHADERS=/opt/shaders
# LES NOMS DE FICHIER HORS ASCII (le porteur, 2026-12-06 : « J'ai un probleme
# de character encode ») : Wine écrit le nom d'un fichier Windows sur le disque
# Linux dans le jeu de caractères de la locale. Sans locale (C, de l'ASCII),
# aucun fichier dont le nom a un accent, un caractère japonais ou un deux-points
# pleine largeur ne peut être créé ni ouvert. C.UTF-8 ne change que le jeu de
# caractères : la langue de Windows reste l'anglais.
ENV LANG=C.UTF-8
# LE BAC À SABLE DE WINE (sandbox.sh) : l'utilisateur sans droits sous lequel il
# tourne, et le groupe par lequel streamex lui ouvre les nœuds de ses manettes
# (le même numéro : son groupe principal). Les fichiers du jeu sur le serveur
# (installation, profil, caches) sont à lui.
ENV GAMEFLEX_PC_UID=1000 STREAMEX_PAD_GID=1000
ENV STREAMEX_ADAPTER_CONFIG=/opt/adapter.json
RUN chmod +x /entrypoint.sh /opt/pc/run-pc.sh /opt/pc/sandbox.sh /usr/local/bin/streamex /usr/local/bin/unpack-emulator
EXPOSE 8080
ENV VK_LOADER_DRIVERS_DISABLE="*lvp*"
ENTRYPOINT ["/entrypoint.sh"]
