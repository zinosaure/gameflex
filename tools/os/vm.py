"""LA MACHINE VIRTUELLE D'ESSAI DE GAMEFLEX OS (chantier 93), lancée par test.sh dans l'atelier : QEMU, KVM, UEFI
(OVMF), l'image sur un disque virtio, l'écran virtio, une souris et un clavier virtuels que QMP pilote.

    python3 -I vm.py <image> <dossier des captures> <étape>...

GAMEFLEX_SHARE=<dossier> : ce dossier, lu seulement, monté dans la machine sur /media/essai (des jeux d'essai), par
une unité donnée au démarrage (un identifiant de systemd par SMBIOS) : l'image n'en sait rien.
GAMEFLEX_USB=<image> : une clé USB branchée (une image disque, qemu-xhci et usb-storage), comme une vraie clé.
GAMEFLEX_WIFI=1 : deux cartes Wi-Fi simulées (mac80211_hwsim, un module du noyau de l'image), la seconde diffusant le
réseau « GameFlex Essai » (WPA2, mot de passe gameflex-essai) ; la première, celle que la page Réseau prend, le
trouve, et le journal série dit ce qu'elle voit (`#1003`). Par une unité donnée au démarrage, comme GAMEFLEX_SHARE.
GAMEFLEX_GPU=1 : une carte graphique accélérée (virtio-gpu et virgl, par le GPU de l'hôte, /dev/dri/renderD128), comme
une vraie machine ; sans elle, tout se dessine en logiciel.

Les étapes, dans l'ordre :
    wait:<s>          attendre ;
    shot:<nom>        capturer l'écran (<dossier>/<nom>.png) ;
    click:<x>:<y>     cliquer à ce point de l'écran (1280×720) ;
    scroll:<n>        faire défiler la page de n crans (négatif : vers le haut) ;
    key:<touche>      appuyer une touche (noms de QEMU : ret, esc, tab, f11, a…) ;
    type:<texte>      taper un texte (minuscules, chiffres, « . », « : », « / », « - ») ;
    pad:<bouton>      appuyer un bouton de la manette virtuelle (a, b, x, y, lb, rb, lt, rt, select, start, home, up,
                      down, left, right) ;
    unplug:<nom>      débrancher le clavier (keyboard) ou la souris (tablet), comme on retire un vrai périphérique ;
    plug:<nom>        les rebrancher ;
    link:<down|up>    débrancher ou rebrancher le câble réseau de la machine (NetworkManager le voit comme un vrai câble :
                      le VPN et le fuseau horaire suivent ses changements). En première étape, la machine démarre sans.
La machine n'a pas de clavier PS/2 (`i8042=off`) : ses seuls périphériques sont ceux que l'essai branche — GameFlex OS
montre le QR de l'appairage quand il n'y en a plus aucun (#935).
La manette virtuelle : une manette créée sur l'hôte (uinput) et donnée telle quelle à la machine (virtio-input-host) — le
système la voit comme une manette branchée ; QEMU la garde pour lui seul (l'hôte ne reçoit pas ses appuis).
GAMEFLEX_PAD dit laquelle (PADS) : xbox, une manette Xbox 360 ; usb et bluetooth, deux manettes que le navigateur ne
connaît pas, dans l'ordre des boutons de chacun de ces branchements (`#1032`). Le journal du système part sur le port
série : <dossier>/serie.log. La machine s'arrête après la dernière étape.
"""
import base64
import fcntl
import glob
import json
import os
import socket
import struct
import subprocess
import sys
import time

WIDTH, HEIGHT = 1280, 720
NAMES = {".": "dot", "/": "slash", "-": "minus", " ": "spc"}


# uinput (linux/uinput.h, linux/input-event-codes.h).
UI_SET_EVBIT, UI_SET_KEYBIT, UI_SET_ABSBIT, UI_DEV_CREATE, UI_DEV_DESTROY = 0x40045564, 0x40045565, 0x40045567, 0x5501, 0x5502
UI_GET_SYSNAME = 0x8040552C
EV_SYN, EV_KEY, EV_ABS = 0x00, 0x01, 0x03
BUTTONS = {"a": 0x130, "b": 0x131, "x": 0x133, "y": 0x134, "lb": 0x136, "rb": 0x137, "select": 0x13a, "start": 0x13b,
           "home": 0x13c}
HAT = {"left": (0x10, -1), "right": (0x10, 1), "up": (0x11, -1), "down": (0x11, 1)}
# LES MANETTES : leur nom, leurs identifiants, leurs boutons, leurs sticks (leur repos au milieu) et leurs gâchettes.
#   xbox        le pilote xpad, onze boutons ; les gâchettes sur les axes 2 et 5 ;
#   usb         le même branchement, d'une marque que Chromium n'a pas dans sa liste (GameSir) ;
#   bluetooth   le pilote générique, les quinze boutons d'une manette pour Android (8BitDo) : BTN_C, BTN_Z, TL2 et TR2 en
#               plus, le stick droit sur les axes 2 et 5, les gâchettes sur 9 et 10.
#   session     celle qu'une partie PC crée sur la machine qui l'héberge (streamex, `#605`) : la page ne doit pas la lire.
XPAD = [*BUTTONS.values(), 0x13d, 0x13e]
PADS = {
    "xbox": ("Xbox 360 Wireless Receiver (GameFlex OS test)", 0x045E, 0x028E, XPAD, (0x00, 0x01, 0x03, 0x04), (0x02, 0x05)),
    "usb": ("GameSir (GameFlex OS test)", 0x3537, 0x1010, XPAD, (0x00, 0x01, 0x03, 0x04), (0x02, 0x05)),
    "bluetooth": ("8BitDo (GameFlex OS test)", 0x2DC8, 0x6012, list(range(0x130, 0x13f)), (0x00, 0x01, 0x02, 0x05), (0x09, 0x0A)),
    "session": ("streamex pad pc", 0x045E, 0x028E, XPAD, (0x00, 0x01, 0x03, 0x04), (0x02, 0x05)),
}


class Pad:
    """Une manette sur l'hôte, par uinput : ses boutons, deux sticks, deux gâchettes, une croix."""

    def __init__(self, model):
        name, vendor, product, buttons, sticks, triggers = PADS[model]
        self.fd = os.open("/dev/uinput", os.O_WRONLY | os.O_NONBLOCK)
        self.triggers = dict(zip(("lt", "rt"), zip(triggers, (0x138, 0x139) if 0x138 in buttons else (None, None))))
        for kind in (EV_KEY, EV_ABS, EV_SYN):
            fcntl.ioctl(self.fd, UI_SET_EVBIT, kind)
        for code in buttons:
            fcntl.ioctl(self.fd, UI_SET_KEYBIT, code)
        absmax, absmin = [0] * 64, [0] * 64
        for axis in sticks:
            fcntl.ioctl(self.fd, UI_SET_ABSBIT, axis)
            absmin[axis], absmax[axis] = -32768, 32767
        for axis in triggers:
            fcntl.ioctl(self.fd, UI_SET_ABSBIT, axis)
            absmax[axis] = 255
        for axis in (0x10, 0x11):
            fcntl.ioctl(self.fd, UI_SET_ABSBIT, axis)
            absmin[axis], absmax[axis] = -1, 1
        device = struct.pack("80sHHHHi", name.encode(), 0x03, vendor, product, 0x0114, 0)
        device += struct.pack("64i", *absmax) + struct.pack("64i", *absmin) + struct.pack("128i", *([0] * 128))
        os.write(self.fd, device)
        fcntl.ioctl(self.fd, UI_DEV_CREATE)
        sysname = bytearray(64)
        fcntl.ioctl(self.fd, UI_GET_SYSNAME, sysname)
        found = []
        for _ in range(50):
            found = glob.glob(f"/sys/devices/virtual/input/{sysname.rstrip(bytes(1)).decode()}/event*")
            if found and os.path.exists("/dev/input/" + os.path.basename(found[0])):
                break
            time.sleep(0.1)
        self.path = "/dev/input/" + os.path.basename(found[0])

    def emit(self, kind, code, value):
        os.write(self.fd, struct.pack("llHHi", 0, 0, kind, code, value))
        os.write(self.fd, struct.pack("llHHi", 0, 0, EV_SYN, 0, 0))

    def press(self, button):
        if button in HAT:
            axis, value = HAT[button]
            self.emit(EV_ABS, axis, value)
            time.sleep(0.15)
            self.emit(EV_ABS, axis, 0)
        elif button in self.triggers:
            # Une gâchette se tire : son axe monte et redescend, en trois dixièmes de seconde, et son bouton avec, quand elle en a un.
            axis, code = self.triggers[button]
            for down, values in ((1, range(0, 256, 15)), (0, range(240, -1, -15))):
                for value in values:
                    self.emit(EV_ABS, axis, value)
                    if code and value == 120:
                        self.emit(EV_KEY, code, down)
                    time.sleep(0.01)
        else:
            self.emit(EV_KEY, BUTTONS[button], 1)
            time.sleep(0.15)
            self.emit(EV_KEY, BUTTONS[button], 0)

    def close(self):
        fcntl.ioctl(self.fd, UI_DEV_DESTROY)
        os.close(self.fd)


def qcodes(char):
    """Les touches d'un caractère (clavier QWERTY de la machine virtuelle)."""
    if char == ":":
        return ["shift", "semicolon"]

    return [NAMES.get(char, char)]


# Le clavier et la souris de la machine, que l'essai peut débrancher.
PLUGGABLE = {"keyboard": "virtio-keyboard-pci", "tablet": "virtio-tablet-pci"}


class Monitor:
    def __init__(self, path):
        for _ in range(100):
            try:
                self.socket = socket.socket(socket.AF_UNIX)
                self.socket.connect(path)
                break
            except OSError:
                time.sleep(0.1)
        self.stream = self.socket.makefile("rw")
        self.stream.readline()
        self.call("qmp_capabilities")

    def call(self, command, **arguments):
        self.stream.write(json.dumps({"execute": command, "arguments": arguments}) + "\n")
        self.stream.flush()
        while True:
            reply = json.loads(self.stream.readline())
            if "return" in reply or "error" in reply:
                return reply

    def scroll(self, notches):
        button = "wheel-down" if notches > 0 else "wheel-up"
        for _ in range(abs(notches)):
            for down in (True, False):
                self.call("input-send-event", events=[{"type": "btn", "data": {"down": down, "button": button}}])
            time.sleep(0.05)

    def keys(self, names):
        self.call("send-key", keys=[{"type": "qcode", "data": name} for name in names])

    def click(self, x, y):
        position = [{"type": "abs", "data": {"axis": "x", "value": x * 32767 // WIDTH}},
                    {"type": "abs", "data": {"axis": "y", "value": y * 32767 // HEIGHT}}]
        self.call("input-send-event", events=position)
        for down in (True, False):
            self.call("input-send-event", events=[{"type": "btn", "data": {"down": down, "button": "left"}}])
            time.sleep(0.1)


def main():
    image, shots, steps = sys.argv[1], sys.argv[2], sys.argv[3:]
    os.makedirs(shots, exist_ok=True)
    variables = os.path.join(shots, "OVMF_VARS.fd")
    subprocess.run(["cp", "/usr/share/OVMF/OVMF_VARS_4M.fd", variables], check=True)
    qmp = "/tmp/qmp.sock"
    pad = Pad(os.environ.get("GAMEFLEX_PAD") or "xbox") if any(step.startswith("pad:") for step in steps) else None
    devices = ["-device", f"virtio-input-host-pci,evdev={pad.path}"] if pad else []
    # Le journal du système sur le port série, sans toucher à l'image : la ligne de commande du noyau reçoit son
    # complément par SMBIOS (systemd-stub le lit hors Secure Boot).
    extra = "console=tty1 console=ttyS0 systemd.journald.forward_to_console=1"
    display = ["-device", f"virtio-vga,xres={WIDTH},yres={HEIGHT}", "-display", "none"]
    if os.environ.get("GAMEFLEX_GPU") == "1":
        display = ["-device", f"virtio-vga-gl,xres={WIDTH},yres={HEIGHT}",
                   "-display", "egl-headless,rendernode=/dev/dri/renderD128"]
    usb = os.environ.get("GAMEFLEX_USB", "")
    plugged = ["-device", "qemu-xhci", "-drive", f"if=none,id=stick,format=raw,file={usb}", "-device", "usb-storage,drive=stick"] if usb else []
    share = os.environ.get("GAMEFLEX_SHARE", "")
    shared = []
    if share:
        unit = ("[Mount]\nWhat=essai\nWhere=/media/essai\nType=9p\n"
                "Options=trans=virtio,version=9p2000.L,ro,access=any\n")
        encoded = base64.b64encode(unit.encode()).decode()
        extra += " systemd.wants=media-essai.mount"
        shared = ["-virtfs", f"local,path={share},mount_tag=essai,security_model=none,readonly=on",
                  "-smbios", f"type=11,value=io.systemd.credential.binary:systemd.extra-unit.media-essai.mount={encoded}"]
    if os.environ.get("GAMEFLEX_WIFI") == "1":
        # wlan0 attend que NetworkManager la dise prête (« disconnected » : sans wpa_supplicant, elle reste
        # « unavailable », et l'unité échoue en le disant). wlan1 sort de NetworkManager et diffuse par son propre
        # wpa_supplicant, comme le point d'accès d'un voisin : un profil de NetworkManager du même nom ferait passer
        # le réseau pour « enregistré ». wlan0 cherche ensuite ce qui l'entoure. Le « $$ » est le dollar d'une ligne
        # de systemd, « %d » le dossier de ses identifiants (ImportCredential).
        ready = "for i in $$(seq 60); do nmcli -t -f DEVICE,STATE device | grep -qx wlan0:disconnected && exit 0; sleep 1; done; nmcli device; exit 1"
        access_point = ('network={\n  ssid="GameFlex Essai"\n  mode=2\n  frequency=2437\n  key_mgmt=WPA-PSK\n'
                        '  proto=RSN\n  pairwise=CCMP\n  psk="gameflex-essai"\n}\n')
        unit = ("[Unit]\nAfter=NetworkManager.service\nWants=NetworkManager.service\n"
                "[Service]\nType=oneshot\nRemainAfterExit=yes\nStandardOutput=journal+console\n"
                "ImportCredential=gameflex-essai-ap.conf\n"
                f"ExecStartPre=/bin/sh -c '{ready}'\n"
                "ExecStart=/usr/bin/nmcli device set wlan1 managed no\n"
                "ExecStart=/usr/sbin/wpa_supplicant -B -s -i wlan1 -D nl80211 -c %d/gameflex-essai-ap.conf\n"
                "ExecStart=/bin/sh -c 'sleep 10; nmcli -f SSID,SECURITY,SIGNAL device wifi list ifname wlan0 --rescan yes'\n")
        extra += " modules_load=mac80211_hwsim systemd.wants=gameflex-essai-wifi.service"
        for name, text in (("systemd.extra-unit.gameflex-essai-wifi.service", unit), ("gameflex-essai-ap.conf", access_point)):
            encoded = base64.b64encode(text.encode()).decode()
            shared += ["-smbios", f"type=11,value=io.systemd.credential.binary:{name}={encoded}"]
    qemu = subprocess.Popen([
        "qemu-system-x86_64", "-enable-kvm", "-machine", "q35,i8042=off", "-cpu", "host", "-smp", "4", "-m", "4096",
        "-drive", "if=pflash,format=raw,readonly=on,file=/usr/share/OVMF/OVMF_CODE_4M.fd",
        "-drive", f"if=pflash,format=raw,file={variables}",
        "-drive", f"file={image},format=raw,if=virtio",
        *display,
        # Chacun sur son port PCIe, qui seul permet de le débrancher à chaud (unplug:, plug:).
        *[argument for name, driver in PLUGGABLE.items() for argument in
          ("-device", f"pcie-root-port,id=port-{name},chassis={list(PLUGGABLE).index(name) + 1}",
           "-device", f"{driver},id={name},bus=port-{name}")],
        # Le serveur sur 13300 ; la console de l'OS sur 13299, vue du réseau (l'appairage d'un téléphone, chantier 105).
        "-netdev", "user,id=net0,hostfwd=tcp:127.0.0.1:13300-:10200,hostfwd=tcp:127.0.0.1:13299-:10199",
        "-device", "virtio-net-pci,netdev=net0,id=cable",
        "-smbios", f"type=11,value=io.systemd.stub.kernel-cmdline-extra={extra}",
        "-serial", f"file:{os.path.join(shots, 'serie.log')}",
        "-qmp", f"unix:{qmp},server=on,wait=off", *devices, *shared, *plugged,
    ])
    try:
        monitor = Monitor(qmp)
        for step in steps:
            kind, _, value = step.partition(":")
            print(f"→ {step}", flush=True)
            if kind == "wait":
                time.sleep(float(value))
            elif kind == "shot":
                monitor.call("screendump", filename=os.path.join(shots, value + ".png"), format="png")
            elif kind == "click":
                x, y = value.split(":")
                monitor.click(int(x), int(y))
            elif kind == "scroll":
                monitor.scroll(int(value))
            elif kind == "key":
                monitor.keys(value.split("+"))
            elif kind == "pad":
                pad.press(value)
            elif kind == "unplug":
                monitor.call("device_del", id=value)
            elif kind == "plug":
                monitor.call("device_add", driver=PLUGGABLE[value], id=value, bus=f"port-{value}")
            elif kind == "link":
                monitor.call("set_link", name="cable", up=value == "up")
            elif kind == "type":
                for char in value:
                    monitor.keys(qcodes(char))
                    time.sleep(0.05)
            else:
                raise SystemExit(f"✗ étape inconnue : {step}")
        monitor.call("quit")
    finally:
        try:
            qemu.wait(timeout=20)
        except subprocess.TimeoutExpired:
            qemu.kill()
        if pad:
            pad.close()


if __name__ == "__main__":
    main()
