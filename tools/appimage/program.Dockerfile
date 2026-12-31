# LE PROGRAMME DU PC (cmd/desktop), une étape par architecture, construites par tools/appimage/build.sh.
#
# SUR DEBIAN 12, ET PAS PLUS RÉCENT : un programme C se charge sur les systèmes au moins aussi récents que celui qui l'a lié. Il
# demande ainsi la glibc 2.34 (Ubuntu 22.04, Debian 12). Il se compilait dans l'image du moteur rétro, qui suit maintenant Debian 13
# pour charger des émulateurs récents (`#196`) : l'AppImage aurait cessé de tourner sur un système d'avant, sans un mot.
FROM golang:1.24-bookworm AS x86_64
# EGL et GBM : les deux bibliothèques C qu'il lie (shared/libretro/gl_context).
RUN apt-get update \
    && apt-get install -y --no-install-recommends build-essential pkg-config libegl-dev libgbm-dev \
    && rm -rf /var/lib/apt/lists/*

# arm64 (chantier 93, P5 : la carte SD d'un Raspberry Pi), compilé en croisé sur un PC : le compilateur, et les deux bibliothèques
# dans leur version arm64.
FROM x86_64 AS aarch64
RUN dpkg --add-architecture arm64 && apt-get update \
    && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
        crossbuild-essential-arm64 pkg-config libegl-dev:arm64 libgbm-dev:arm64 \
    && rm -rf /var/lib/apt/lists/*
ENV CC=aarch64-linux-gnu-gcc GOARCH=arm64 PKG_CONFIG_PATH=/usr/lib/aarch64-linux-gnu/pkgconfig \
    PKG_CONFIG_LIBDIR=/usr/lib/aarch64-linux-gnu/pkgconfig
