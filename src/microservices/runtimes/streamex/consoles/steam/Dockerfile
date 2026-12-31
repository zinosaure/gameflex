# ============================================================
#  streamex-steam : Steam pour Linux, en Big Picture, diffusé en WebRTC par
#  streamex (chantier 98).
#
#  LE CLIENT STEAM N'EST PAS DANS L'IMAGE : le paquet steam-installer de
#  Debian (contrib) le télécharge chez Valve au premier lancement, dans le
#  dossier de Steam sur le serveur (installs/steam, monté en /opt/steam).
#  Le client s'y met à jour lui-même, avec ses jeux, Proton (le Wine de Valve)
#  et le « runtime » où il les fait tourner. GameFlex reste une coquille vide.
#
#  Le reste est le squelette de la console PC : Weston headless + Xwayland
#  pour un DRI3 présentable, PulseAudio en puits nul, le binaire streamex, le
#  même RADV corrigé. En plus : l'architecture i386, dont le client Steam a
#  encore besoin, et les pilotes Mesa 32 bits pour les jeux 32 bits.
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

# Le squelette de la console PC, plus Steam :
#   - i386 et contrib : steam-installer et ses bibliothèques 32 bits
#     (steam-libs-i386) ;
#   - les pilotes Mesa 32 bits pris aux backports, à la version des pilotes
#     64 bits (un paquet multiarch exige la même version des deux côtés) ;
#   - la licence de Steam acceptée d'avance (debconf) : sans cela,
#     l'installation du paquet s'arrête sur la question ;
#   - pciutils : le client Steam lit la carte graphique par lspci.
RUN dpkg --add-architecture i386 \
    && sed -i 's/^Components: main$/Components: main contrib/' /etc/apt/sources.list.d/debian.sources \
    && echo "deb http://deb.debian.org/debian trixie-backports main contrib" > /etc/apt/sources.list.d/backports.list \
    && echo "steam-installer steam/question select I AGREE" | debconf-set-selections \
    && echo "steam-installer steam/license note ''" | debconf-set-selections \
    && apt-get update \
    && mesa=$(dpkg-query -W -f='${Version}' mesa-vulkan-drivers:amd64) \
    && apt-get install -y --no-install-recommends -t trixie-backports \
        libgl1-mesa-dri:i386="$mesa" mesa-vulkan-drivers:i386="$mesa" libegl-mesa0:i386="$mesa" \
        libgbm1:i386="$mesa" libglx-mesa0:i386="$mesa" \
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
        libvulkan1 libvulkan1:i386 libsdl2-2.0-0 \
        xz-utils zstd mangohud python3-minimal pciutils \
        steam-installer \
    && rm -rf /var/lib/apt/lists/*

COPY --from=radv /radv/out/libvulkan_radeon.so /usr/lib/x86_64-linux-gnu/libvulkan_radeon.so
COPY --from=radv /radv/out/mesa-version /radv/out/libvulkan_radeon.so.sha256 /radv/out/*.patch /usr/share/doc/gameflex/radv/
RUN installed=$(dpkg-query -W -f='${Version}' mesa-vulkan-drivers:amd64) \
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

COPY --from=skeleton /streamex /usr/local/bin/streamex
COPY --from=skeleton /openbox.xml /etc/xdg/openbox/rc.xml
COPY --from=skeleton /ffmpeg/lib/ /usr/local/lib/
COPY --from=skeleton /ffmpeg/*.tar.xz /usr/share/doc/gameflex/sources/
RUN ldconfig
COPY src/microservices/runtimes/streamex/consoles/steam/entrypoint.sh /entrypoint.sh
COPY src/microservices/runtimes/streamex/consoles/steam/run-steam.sh /opt/steam-run/run-steam.sh
COPY src/microservices/runtimes/streamex/consoles/steam/system.pa /opt/pulse/system.pa
COPY src/microservices/runtimes/streamex/consoles/steam/adapter.json /opt/adapter.json
# LOGIND, TENU PAR STREAMEX (`#839`) : « Éteindre » dans Steam appelle logind, absent du conteneur ; streamex répond à
# sa place (adapter.json, `answer_power`), et le bus système doit le lui permettre.
COPY src/microservices/runtimes/streamex/consoles/steam/dbus-login1.conf /usr/share/dbus-1/system.d/org.freedesktop.login1.conf

# LA MANETTE : la même que la console PC, une manette Xbox 360 (045e:028e).
# Steam Input la reconnaît, et son remappage reste possible dans Steam.
ENV STREAMEX_PAD_VENDOR=0x045e \
    STREAMEX_PAD_PRODUCT=0x028e
ENV SDL_GAMECONTROLLERCONFIG="030000005e0400008e02000011010000,Xbox 360 Controller,a:b0,b:b1,x:b3,y:b2,back:b6,guide:b8,start:b7,leftstick:b9,rightstick:b10,leftshoulder:b4,rightshoulder:b5,dpup:h0.1,dpdown:h0.4,dpleft:h0.8,dpright:h0.2,leftx:a0,lefty:a1,rightx:a3,righty:a4,lefttrigger:a2,righttrigger:a5,platform:Linux,"

# LE DOSSIER DE STEAM (le client, la bibliothèque, le jeton de connexion) :
# monté par le kernel, un pour le serveur. Sans montage, il reste dans le
# conteneur et part avec lui.
ENV GAMEFLEX_STEAM_HOME=/opt/steam
# L'UTILISATEUR SANS DROITS sous lequel tourne Steam (Steam refuse root), et
# le groupe par lequel streamex lui ouvre les nœuds de ses manettes.
# Il a un nom : D-Bus et Steam refusent un utilisateur que /etc/passwd ignore.
ENV GAMEFLEX_STEAM_UID=1000 STREAMEX_PAD_GID=1000
RUN useradd --uid 1000 --user-group --home-dir /opt/steam --no-create-home --shell /bin/bash steam
ENV LANG=C.UTF-8
# L'ÉCRAN ENTIER : un jeu lancé par Steam ouvre sa propre fenêtre, par-dessus
# Big Picture. La capture prend tout l'écran X, quelle que soit la fenêtre.
ENV STREAMEX_CAPTURE_MODE=desktop
ENV STREAMEX_ADAPTER_CONFIG=/opt/adapter.json
RUN chmod +x /entrypoint.sh /opt/steam-run/run-steam.sh /usr/local/bin/streamex
EXPOSE 8080
ENV VK_LOADER_DRIVERS_DISABLE="*lvp*"
ENTRYPOINT ["/entrypoint.sh"]
