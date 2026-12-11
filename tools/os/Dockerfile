# L'ATELIER DE GAMEFLEX OS (chantier 93) : mkosi et ce qu'il appelle pour construire une image disque (systemd-repart,
# ukify, mkfs), et QEMU avec OVMF pour la démarrer dans une machine virtuelle UEFI (test.sh) — sa carte graphique
# accélérée (virgl) passe par Mesa et le GPU de l'hôte. Rien de tout cela ne s'installe sur l'hôte. build.sh et
# test.sh le construisent et le lancent.
FROM debian:trixie
RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
        mkosi systemd-repart systemd-ukify systemd-boot-efi python3-pefile \
        apt dpkg debian-archive-keyring ca-certificates \
        dosfstools mtools e2fsprogs cpio zstd xz-utils kmod \
        qemu-system-x86 qemu-system-modules-opengl qemu-utils ovmf python3 \
        libegl1 libgl1 libopengl0 libegl-mesa0 libgl1-mesa-dri libgbm1 \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /os
