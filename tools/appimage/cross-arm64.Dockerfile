# LE PROGRAMME DU PC POUR ARM64 (chantier 93, P5 : la carte SD d'un Raspberry Pi), compilé sur un PC x86_64 : l'image où
# il se compile pour x86_64 (gameflex-retrogaming, Debian 12, la même glibc), plus le compilateur croisé et les deux
# bibliothèques C qu'il lie (EGL et GBM, `shared/libretro/gl_context`) dans leur version arm64. Construite par
# tools/appimage/build.sh (ARCH=aarch64).
FROM gameflex-retrogaming:latest
RUN dpkg --add-architecture arm64 && apt-get update \
    && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
        crossbuild-essential-arm64 pkg-config libegl-dev:arm64 libgbm-dev:arm64 \
    && rm -rf /var/lib/apt/lists/*
ENV CC=aarch64-linux-gnu-gcc GOARCH=arm64 PKG_CONFIG_PATH=/usr/lib/aarch64-linux-gnu/pkgconfig \
    PKG_CONFIG_LIBDIR=/usr/lib/aarch64-linux-gnu/pkgconfig
