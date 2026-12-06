#!/bin/bash
# ════════════════════════════════════════════════════════════════
#  Container entrypoint (PC, chantier 97):
#   PulseAudio (null sink) → X server :2 → openbox → Wine (game) → streamex
# ════════════════════════════════════════════════════════════════
set -euo pipefail

# ── L'émulateur, depuis la bibliothèque ──
# L'image ne le porte pas (chantier 29) : le kernel monte cores/ en lecture
# seule, et unpack-emulator le déballe là où l'adaptateur le lance.
unpack-emulator /opt/wine
# DXVK et VKD3D-Proton, rangés à côté de Wine dans cores/pc/ : le fichier que
# nomme l'image s'il est là, sinon le plus récent. run-pc.sh les pose dans le
# préfixe du jeu.
unpack_beside() {
  local dest=$1 wanted=$2 pattern=$3 file
  file=$wanted
  [ -f "$GAMEFLEX_EMULATOR_DIR/$file" ] || file=$(cd "$GAMEFLEX_EMULATOR_DIR" && ls -t -- $pattern 2>/dev/null | head -n 1) || true
  if [ -z "$file" ]; then
    echo "[entry] ERROR: no $pattern in ${GAMEFLEX_EMULATOR_DIR#/gameflex/} — download $wanted from Settings › Emulators" >&2
    exit 1
  fi
  mkdir -p "$dest"
  tar xf "$GAMEFLEX_EMULATOR_DIR/$file" -C "$dest" --strip-components=1
  echo "$file" > "$dest/.gameflex-archive"
  echo "[entry] $file unpacked"
}
# Proton, le second émulateur (chantier 99, l'image streamex-pc-proton), porte
# les siens.
if [ "${GAMEFLEX_PC_RUNNER:-wine}" = wine ]; then
  unpack_beside /opt/dxvk "$GAMEFLEX_DXVK_FILE" 'dxvk-*.tar.gz'
  unpack_beside /opt/vkd3d "$GAMEFLEX_VKD3D_FILE" 'vkd3d-proton-*.tar.zst'
fi

export DISPLAY="${DISPLAY:-:2}"
export HOME="${HOME:-/root}"

export XDG_RUNTIME_DIR="${XDG_RUNTIME_DIR:-/tmp/xdg-runtime}"
mkdir -p "$XDG_RUNTIME_DIR" && chmod 700 "$XDG_RUNTIME_DIR"

export XDG_CONFIG_HOME="${XDG_CONFIG_HOME:-$HOME/.config}"
export XDG_DATA_HOME="${XDG_DATA_HOME:-$HOME/.local/share}"
export XDG_CACHE_HOME="${XDG_CACHE_HOME:-$HOME/.cache}"
mkdir -p "$XDG_CONFIG_HOME" "$XDG_DATA_HOME" "$XDG_CACHE_HOME"

# ── D-Bus session bus ──
if command -v dbus-daemon >/dev/null 2>&1 && [ -z "${DBUS_SESSION_BUS_ADDRESS:-}" ]; then
  DBUS_SESSION_BUS_ADDRESS="$(dbus-daemon --session --fork --print-address 2>/dev/null)"
  export DBUS_SESSION_BUS_ADDRESS
fi

# ── D-Bus system bus (required by PulseAudio --system) ──
# A STALE socket survives `docker compose start` (container reuse) — remove
# it: its daemon is long gone.
if [ -S /run/dbus/system_bus_socket ] && ! dbus-send --system --print-reply --dest=org.freedesktop.DBus /org/freedesktop/DBus org.freedesktop.DBus.ListNames >/dev/null 2>&1; then
  rm -f /run/dbus/system_bus_socket /run/dbus/pid
fi
if [ ! -S /run/dbus/system_bus_socket ]; then
  mkdir -p /run/dbus
  chown messagebus:messagebus /run/dbus 2>/dev/null || true
  [ -f /var/lib/dbus/machine-id ] || dbus-uuidgen --ensure=/var/lib/dbus/machine-id 2>/dev/null || true
  dbus-daemon --system --fork 2>/dev/null || true
  for _ in $(seq 1 5); do
    [ -S /run/dbus/system_bus_socket ] && break
    sleep 1
  done
  if [ ! -S /run/dbus/system_bus_socket ]; then
    rm -f /run/dbus/pid
    dbus-daemon --system --fork 2>/dev/null || true
    for _ in $(seq 1 5); do
      [ -S /run/dbus/system_bus_socket ] && break
      sleep 1
    done
  fi
fi

# ── PulseAudio in system mode (we run as root) ──
# The null sink receives the game's audio (Wine); streamex captures its monitor.
export PULSE_SERVER="${PULSE_SERVER:-unix:/run/pulse/native}"
if ! pactl info >/dev/null 2>&1; then
  pkill pulseaudio 2>/dev/null || true
  sleep 1
  rm -f /run/pulse/pid
  env -u XDG_CONFIG_HOME -u XDG_DATA_HOME -u XDG_CACHE_HOME \
    pulseaudio --system --disallow-exit --exit-idle-time=-1 -n -F /opt/pulse/system.pa >/tmp/pulse.log 2>&1 &
  PULSE_PID=$!
  for _ in $(seq 1 15); do
    [ -S /run/pulse/native ] && break
    sleep 1
  done
  if [ ! -S /run/pulse/native ]; then
    echo "[entry] WARNING: pulseaudio socket missing after 15s (pid=$PULSE_PID)"
  fi
fi
echo "[entry] pulse default sink: $(pactl get-default-sink 2>/dev/null || echo 'N/A')"

# ── Virtual X server ──
# Weston headless + Xwayland (DRI3/glamor, required for DXVK and VKD3D-Proton's Vulkan).
# Stale X sockets/locks survive `docker compose start` (container reuse).
rm -f "/tmp/.X11-unix/X${DISPLAY#:}" "/tmp/.X${DISPLAY#:}-lock"
RES="${STREAMEX_RESOLUTION:-1280x720}"
RES_W="${RES%x*}"
RES_H="${RES#*x}"
cat > /tmp/weston.ini <<EOF
[core]
backend=headless-backend.so
renderer=gl
EOF
# --debug : ouvre le protocole de capture d'écran de Weston, refusé sinon
# (« Output capture error: unauthorized »). C'est la SEULE façon de voir ce
# que le COMPOSITEUR affiche, sans passer par X — et donc de distinguer un
# émulateur qui ne dessine rien d'une capture qui lit au mauvais endroit.
# Gardé délibérément : le 2026-09-09 c'est ce cliché qui a tranché la
# question de l'écran noir (le compositeur voyait déjà du noir), après une
# journée passée à soupçonner la capture. Le conteneur est éphémère et son
# seul client Wayland est l'émulateur — le protocole privilégié n'y expose
# personne. Pour l'ouvrir sur une autre console, ajouter le même drapeau.
#
# --refresh-rate=120000 (#649) : à son défaut de 60 Hz, Weston sans écran fait
# attendre chaque présentation FIFO une fois et demie sa période, et un jeu à
# synchronisation d'écran (le réglage par défaut de presque tous les jeux PC)
# plafonne à 40 images/s. Godot en Direct3D 12 : 39,7 images/s, la carte à 56 %
# (banc du chantier 97, 2026-12-05).
weston --debug --config=/tmp/weston.ini --socket=wayland-0 --idle-time=0 --refresh-rate=120000 \
  >/tmp/weston.log 2>&1 &
WESTON_PID=$!
sleep 2
# LA TAILLE DE L'ÉCRAN X SE DONNE À XWAYLAND LUI-MÊME (-geometry, #344). Elle
# se réglait après coup par xrandr, qui ne connaît que la liste de modes de
# Xwayland 24.1 : ni 960x540 ni 640x360 n'y sont. En 540p — le réglage par
# défaut — l'écran restait donc en 640x480, et le flux partait en 4/3, après
# dix essais d'une seconde. -geometry prend n'importe quelle taille, et openbox
# ne la touche pas (vérifié le 2026-10-12).
WAYLAND_DISPLAY=wayland-0 Xwayland "${DISPLAY}" -geometry "${RES_W}x${RES_H}" -ac +extension GLX +extension RANDR \
  >/tmp/xwayland.log 2>&1 &
XSERVER_PID=$!
trap 'kill "$XSERVER_PID" "$WESTON_PID" 2>/dev/null || true' EXIT TERM INT
for _ in $(seq 1 15); do
  [ -S "/tmp/.X11-unix/X${DISPLAY#:}" ] && break
  sleep 1
done
echo "[entry] X server ready: $(ls /tmp/.X11-unix/ 2>/dev/null | tr '\n' ' ')"

# ── Window manager ──
openbox --sm-disable &
sleep 1

# ── Les versions, pour qu'un journal dise contre quoi on jouait ──
# Le préfixe Wine se prépare au lancement du jeu (run-pc.sh), pas ici : il
# dépend du jeu, et streamex lance le jeu.
if [ "${GAMEFLEX_PC_RUNNER:-wine}" = wine ]; then
  echo "[entry] $(/opt/pc/run-pc.sh --version 2>/dev/null || echo 'wine ?'), $(cat /opt/dxvk/.gameflex-archive), $(cat /opt/vkd3d/.gameflex-archive)"
else
  echo "[entry] $(/opt/pc/run-pc.sh --version 2>/dev/null || echo 'proton ?'), with its own DXVK and VKD3D-Proton"
fi

# ── streamex: generic WebRTC streaming server (Go) ──
# Le son du jeu passe par le moniteur du puits nul.
export SDL_AUDIODRIVER="${SDL_AUDIODRIVER:-pulseaudio}"
export SDL_VIDEODRIVER="${SDL_VIDEODRIVER:-x11}"
export PULSE_SINK="${PULSE_SINK:-pc_sink}"
export PULSE_SOURCE="${PULSE_SOURCE:-pc_sink.monitor}"
echo "[entry] starting streamex (session=${STREAMEX_SESSION_ID:-standalone}, display=$DISPLAY)"
exec /usr/local/bin/streamex
