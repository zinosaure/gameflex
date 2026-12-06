# LES RÉGLAGES D'UNREAL D'UN JEU EN PORT (chantier 89) : ce que Kyty écrit dans les fichiers d'un jeu Unreal quand le jeu
# lit sa ligne de commande (kernel/fileSystem.cpp de notre Kyty : UnrealSavedConfig, UnrealCommandLine), écrit ici avant
# le lancement. Dans une partie Ports, c'est AnyPS5 qui sert les fichiers au jeu : sans ce script, les réglages KYTY_UE_*
# de la console et de la fiche du jeu n'arrivaient jamais, et Clair Obscur rendait en 4K, en pleine qualité, jusqu'à
# épuiser la mémoire de la carte (« Not enough memory for command submission »).
#
#   apply-unreal.py <dossier de lancement> <fichier de ligne de commande>     (app0/uecommandline.txt, ue4commandline.txt)
#
# Les mêmes règles que Kyty, depuis les mêmes variables :
# - la configuration sauvegardée, la dernière couche que lit le moteur : download0/<projet>/saved/ps5/engine.ini, section
#   [SystemSettings] : le délai du ramasse-miettes coupé (gc.EnableTimeoutOnPendingDestroyedObjectInShipping=0) ; la
#   hauteur de rendu (KYTY_UE_RENDER_HEIGHT, en pourcentage de la sortie, r.ScreenPercentage ou KYTY_UE_RENDER_VARIABLE,
#   et la résolution dynamique coupée) ; la taille des images que le jeu donne à la console, celle de sa sortie
#   (KYTY_OUTPUT_RESOLUTION : 1920x1080 sur une console 1080p, sauf si la fiche la donne) ; les réglages du moteur de la
#   fiche (KYTY_UE_ENGINE_SETTINGS, « a=1;b=2 »). Le reste du fichier est gardé ; les noms écrits la fois d'avant sont
#   notés à côté (gameflex-engine-settings.txt), pour qu'un réglage retiré de la fiche quitte le fichier ;
# - la ligne de commande : une copie qui porte la hauteur de rendu (-ini: et -dpcvars=), à la place du lien vers la copie
#   du joueur, qui n'est pas touchée.
import os
import sys

run, name = sys.argv[1], sys.argv[2]
line_path = os.path.join(run, "app0", name)
command_line = open(os.path.realpath(line_path), encoding="utf-8", errors="replace").read()

# Le projet : ../../../<projet>/<projet>.uproject, en minuscules comme les chemins du jeu.
prefix = "../../../"
start = command_line.find(prefix)
end = command_line.find("/", start + len(prefix)) if start >= 0 else -1
if end < 0:
    print(f"[astrohybrid] unreal: no project in {name}, nothing written")
    sys.exit(0)
project = command_line[start + len(prefix):end].lower()

console_height = 2160 if os.environ.get("KYTY_OUTPUT_RESOLUTION", "").strip() == "2160" else 1080
engine_settings = os.environ.get("KYTY_UE_ENGINE_SETTINGS", "")
preset_size = "PS5.DefaultBackBufferWidth=" in engine_settings
secondary = "r.SecondaryScreenPercentage.GameViewport"
variable = secondary if os.environ.get("KYTY_UE_RENDER_VARIABLE") == secondary else "r.ScreenPercentage"


def screen_percentage():
    try:
        height = int(os.environ.get("KYTY_UE_RENDER_HEIGHT", ""))
    except ValueError:
        return 0
    if height < 144 or height > 2160:
        return 0
    try:
        base = int(os.environ.get("KYTY_UE_RENDER_BASE", "0").split()[0])
    except (ValueError, IndexError):
        base = 0
    if base not in (540, 1080, 2160):
        base = console_height
    elif not preset_size:
        base = base * console_height // 1080
    return (height * 100 + base // 2) // base


percent = screen_percentage()

# La configuration sauvegardée.
directory = os.path.join(run, "download0", project, "saved", "ps5")
os.makedirs(directory, exist_ok=True)
path = os.path.join(directory, "engine.ini")
existing = open(path, encoding="utf-8", errors="replace").read() if os.path.exists(path) else ""
header = "[SystemSettings]\n"
owned = ("gc.EnableTimeoutOnPendingDestroyedObjectInShipping=", "r.ScreenPercentage=", secondary + "=",
         "r.DynamicRes.OperationMode=", "PS5.DefaultBackBufferWidth=", "PS5.DefaultBackBufferHeight=")
settings = "gc.EnableTimeoutOnPendingDestroyedObjectInShipping=0\n"
if percent:
    settings += f"{variable}={percent}\nr.DynamicRes.OperationMode=0\n"
if console_height == 1080 and not preset_size:
    settings += "PS5.DefaultBackBufferWidth=1920\nPS5.DefaultBackBufferHeight=1080\n"
names = ""
for one in engine_settings.split(";"):
    equal = one.find("=")
    if equal > 0:
        settings += one + "\n"
        names += one[:equal + 1] + "\n"
names_path = os.path.join(directory, "gameflex-engine-settings.txt")
written_before = open(names_path, encoding="utf-8").read() if os.path.exists(names_path) else ""
before = [line for line in written_before.split("\n") if line]
if names != written_before:
    open(names_path, "w", encoding="utf-8").write(names)
# Ce qu'une partie d'avant avait écrit part : le réglage a pu changer.
kept = "".join(line for line in existing.splitlines(keepends=True)
               if not line.startswith(owned) and not any(line.startswith(name) for name in before))
section = kept.find(header)
content = kept[:section + len(header)] + settings + kept[section + len(header):] if section >= 0 else header + settings + "\n" + kept
if content != existing:
    open(path, "w", encoding="utf-8").write(content)
print(f"[astrohybrid] unreal saved config: garbage collection timeout off, console output {console_height}p"
      f"{' (the preset gives its own size)' if preset_size else ''}, render size {percent} %, engine settings "
      f"{names.count(chr(10))} (download0/{project}/saved/ps5/engine.ini)")

# La ligne de commande : une copie, à la place du lien.
if percent:
    option = f"{variable}={percent}"
    copy = command_line.rstrip("\r\n\0") + f" -ini:Engine:[SystemSettings]:{option} -dpcvars={option}"
    if os.path.islink(line_path) or os.path.exists(line_path):
        os.remove(line_path)
    open(line_path, "w", encoding="utf-8").write(copy)
    print(f"[astrohybrid] unreal render size: {percent} % ({name})")
