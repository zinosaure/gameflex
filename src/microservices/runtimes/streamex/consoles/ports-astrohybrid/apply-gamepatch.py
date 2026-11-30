# LE CORRECTIF DE CODE D'UN JEU, APPLIQUÉ AU JEU RELIÉ (chantier 89, moteur 0.2.0).
#
# Le correctif est celui de la fiche du jeu (`gamePatch` de patches/ps5/<titleId>/settings.json, au format GoldHEN),
# que le kernel passe dans KYTY_GAME_PATCH comme à une partie PS5. Lancé seul, Kyty l'applique en chargeant le jeu ; ici
# c'est AnyPS5 qui le charge, alors il s'applique au programme relié, avant le lancement. Ses adresses sont celles de
# l'image du jeu (eboot.bin), que le relieur place au début de son premier segment chargé.
#
# Chaque mod écrit ses octets « on » s'il est actif, « off » sinon (les inactifs d'abord : un actif l'emporte sur une
# adresse partagée). Des octets qui ne sont ni l'un ni l'autre ne sont pas touchés : le correctif d'une autre version.
# Comme Kyty, un correctif qui nomme un autre jeu, une autre version ou un autre module est ignoré.
#
#   apply-gamepatch.py <programme relié> <titleId> <version>     le correctif sur l'entrée standard
import json, struct, sys

path, title, version = sys.argv[1], sys.argv[2], sys.argv[3]
text = sys.stdin.read().strip()
if not text.startswith("{"):
    sys.exit(0)  # « none » : pas de correctif
patch = json.loads(text)
if patch.get("id") != title or patch.get("version", version) != version or patch.get("process", "eboot.bin") != "eboot.bin":
    print(f"[astrohybrid] game patch for {patch.get('id')} {patch.get('version')} ({patch.get('process')}) ignored: "
          f"this is {title} {version}", file=sys.stderr)
    sys.exit(0)

data = bytearray(open(path, "rb").read())
phoff = struct.unpack_from("<Q", data, 0x20)[0]
phentsize, phnum = struct.unpack_from("<HH", data, 0x36)
loads = []
for index in range(phnum):
    p_type, _, p_offset, p_vaddr, _, p_filesz, _, _ = struct.unpack_from("<IIQQQQQQ", data, phoff + index * phentsize)
    if p_type == 1 and p_filesz:
        loads.append((p_vaddr, p_offset, p_filesz))
base = min(vaddr for vaddr, _, _ in loads)


def position(offset, size):
    vaddr = base + offset
    for start, file_offset, file_size in loads:
        if start <= vaddr and vaddr + size <= start + file_size:
            return file_offset + vaddr - start
    return None


written = kept = refused = 0
for mod in sorted(patch.get("mods", []), key=lambda m: bool(m.get("enabled"))):
    for entry in mod.get("memory", []):
        want = bytes.fromhex(entry["on" if mod.get("enabled") else "off"])
        other = bytes.fromhex(entry["off" if mod.get("enabled") else "on"])
        at = position(int(entry["offset"], 16), len(want))
        current = bytes(data[at:at + len(want)]) if at is not None else None
        if current == want:
            kept += 1
        elif current == other:
            data[at:at + len(want)] = want
            written += 1
        else:
            refused += 1
            print(f"[astrohybrid] game patch: {entry['offset']} ({mod.get('name')}) not applied, the code there is not the one it expects",
                  file=sys.stderr)
if written:
    open(path, "wb").write(data)
print(f"[astrohybrid] game patch {title} {version}: {written} written, {kept} already in place, {refused} refused")
