# LES PROFILS ORPHELINS D'EDEN (#836) : Eden ouvre au démarrage une fenêtre bloquante, « Orphaned Profiles Detected! »,
# pour tout dossier de profil de ses sauvegardes que sa liste de profils (`profiles.dat`) ne connaît pas. Personne ne
# peut la fermer pendant une partie, et la Switch ne joue plus. Ces dossiers viennent de Citron, qui partage les
# sauvegardes d'Eden (chantier 26) : il y range les siennes sous son propre profil, et parfois sous un nom tronqué.
# Avant chaque partie, les jeux d'un dossier inconnu rejoignent le premier profil de la liste, celui qu'Eden prend ;
# pour un jeu sauvé des deux côtés, la sauvegarde la plus récente reste, l'autre est effacée. Un jeu qui n'a pas pu
# être déplacé garde son dossier.
#
# Le même travail que mobilekernel.RepairSwitchProfiles (src/mobileapp/kernel/switch_profiles.go), pour le téléphone
# et l'AppImage.
#
#   python3 -I profiles.py <dossier nand d'Eden>        (entrypoint.sh, avant streamex)
import os, shutil, string, sys

HEADER, SIZE, MAX = 0x10, 0xC8, 8


def known_profiles(path):
    """Les dossiers des profils de la liste, dans son ordre : l'UUID en deux moitiés de 64 bits petit-boutistes, la
    haute d'abord, comme yuzu les nomme."""
    try:
        raw = open(path, "rb").read()
    except OSError:
        return []
    folders = []
    for index in range(MAX):
        uuid = raw[HEADER + index * SIZE:HEADER + index * SIZE + 16]
        if len(uuid) < 16:
            break
        if any(uuid):
            folders.append((uuid[8:16][::-1] + uuid[0:8][::-1]).hex().upper())
    return folders


def newest(root):
    """La dernière écriture d'une sauvegarde : le plus récent de ses fichiers, pas de ses dossiers."""
    times = [os.path.getmtime(os.path.join(folder, name)) for folder, _, names in os.walk(root) for name in names]
    return max(times, default=0)


def repair(nand):
    known = known_profiles(os.path.join(nand, "system/save/8000000000000010/su/avators/profiles.dat"))
    saves = os.path.join(nand, "user/save/0000000000000000")
    if not known or not os.path.isdir(saves):
        return
    current = known[0]
    orphans = moved = dropped = 0
    for name in sorted(os.listdir(saves)):
        orphan = os.path.join(saves, name)
        folder = name.upper()
        if not os.path.isdir(orphan) or folder in known or len(folder) != 32 or any(c not in string.hexdigits for c in folder):
            continue
        failed = False
        for game in sorted(os.listdir(orphan)):
            source, target = os.path.join(orphan, game), os.path.join(saves, current, game)
            if not os.path.isdir(source):
                continue
            try:
                if os.path.isdir(target):
                    dropped += 1
                    if newest(source) <= newest(target):
                        continue
                    shutil.rmtree(target)
                os.makedirs(os.path.dirname(target), exist_ok=True)
                os.rename(source, target)
                moved += 1
            except OSError as error:
                print(f"[entry] profils d'Eden : {source} → {target} : {error}")
                failed = True
        if not failed:
            shutil.rmtree(orphan, ignore_errors=True)
            orphans += 1
    if orphans:
        print(f"[entry] profils d'Eden : {orphans} profil(s) orphelin(s) rangé(s) sous {current} : "
              f"{moved} jeu(x) déplacé(s), {dropped} doublon(s) écarté(s)")


if __name__ == "__main__":
    repair(sys.argv[1])
