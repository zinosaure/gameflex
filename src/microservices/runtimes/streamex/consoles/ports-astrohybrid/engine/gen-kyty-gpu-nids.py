# La table du pont kyty_gpu (src/hybrid/kytyGpuNids.inc) complétée de TOUTES les fonctions graphiques que Kyty sait
# faire : ses tables LIB_FUNC de libSceAgc, libSceAgcDriver et libSceVideoOut.
#
# AstroHybrid tire sa table des seuls imports d'Astro Bot (AstroBot.registry.json) : un autre jeu s'arrête au
# chargement sur la première fonction qu'Astro Bot n'appelle pas (FF XVI : 12, dont sceVideoOutSubmitFlip), alors que
# Kyty l'implémente. Complétée ici, la table sert à chaque jeu.
#
# Les lignes existantes restent à leur numéro. Une fonction qui prend une file d'événements du noyau
# (KernelEqueue) ou un de ses événements (KernelEvent) ne se lie pas à Kyty : ces objets sont ceux d'AnyPS5. Elle
# passe par une fonction du pont, Bridge<nom> dans kytyGpuBridge.cpp, quand il y en a une ; sinon elle n'est pas
# exportée, et le jeu qui l'importe le dit au chargement (gameflex_port.py coverage la nomme avant). Une fonction qui ne
# fait que lire un événement (const KernelEvent*) se lie à Kyty : la structure est celle de la console des deux côtés.
#
# Ce qu'un jeu porté importe et que Kyty ne réalise pas du tout se liste dans kyty-gpu-unresolved.txt : le pont le lie à
# une fonction qui rend 0, comme Kyty seul (le moteur Unreal en importe 27 que personne ne nomme).
#
# Les fonctions du noyau sont autre chose : la mémoire reste servie par le libkernel d'AnyPS5, qui en renvoie une
# partie à Kyty, par leur NID (KytyGpuExport<...>("NID") dans ses sources). Chacune de celles-là est exportée aussi :
# ajouter un renvoi dans AnyPS5 suffit à l'exporter ici.
#
# Usage : gen-kyty-gpu-nids.py <sources de Kyty (src/)> <sources d'AnyPS5>     réécrit src/hybrid/kytyGpuNids.inc
import pathlib
import re
import sys

source, anyps5 = pathlib.Path(sys.argv[1]), pathlib.Path(sys.argv[2])
table = source / "hybrid/kytyGpuNids.inc"
row_pattern = re.compile(r'KYTY_GPU_NID\((\d+), "([^"]+)", "([^"]+)", "([^"]+)", (\w+)\)')
rows = [match.groups() for match in row_pattern.finditer(table.read_text())]
known = {row[1] for row in rows}

# Le nom de bibliothèque que donne LIB_VERSION (fourche U59) ou LIB_NAME (KytyPS5 officiel) dans Kyty, et le module du
# jeu qui l'exporte sur la console.
LIBRARIES = {"Graphics5": "libSceAgc.prx", "Graphics5Driver": "libSceAgcDriver.prx", "Agc": "libSceAgc.prx",
             "AgcDriver": "libSceAgcDriver.prx", "VideoOut": "libSceVideoOut.prx"}
TABLES = ["libs/libAgcDriver.cpp", "libs/libVideoOut.cpp"]

# Les fonctions qui reçoivent un objet du noyau, d'après leurs déclarations dans les en-têtes de Kyty. Un événement que
# la fonction ne fait que LIRE (const KernelEvent*) n'en est pas un : c'est la structure de la console, la même chez
# AnyPS5 (identifiant, filtre, données), et ses lecteurs (sceAgcDriverGetEqEventType…) se lient à Kyty.
declaration = re.compile(r"\b(\w+)\s*\(([^;{}()]*(?:\([^)]*\)[^;{}()]*)*)\)\s*;")


def takes_kernel_object(parameters):
    if re.search(r"\bKernelEqueue\b", parameters):
        return True
    return any(not parameters[:event.start()].rstrip().endswith("const")
               for event in re.finditer(r"(?:\w+::)*KernelEvent\b", parameters))


kernel_objects = set()
for header in list((source / "graphics").rglob("*.h")) + list((source / "libs").rglob("*.h")):
    for name, parameters in declaration.findall(header.read_text(errors="ignore")):
        if takes_kernel_object(parameters):
            kernel_objects.add(name)

bridge_source = (source / "hybrid/kytyGpuBridge.cpp").read_text()
bridged = set(re.findall(r"KYTY_SYSV_ABI\s+Bridge(\w+)\s*\(", bridge_source))

added, skipped = [], []

# Le noyau : ce qu'AnyPS5 demande à Kyty, nommé par la table mémoire du noyau de Kyty (InitLibKernel_1_Mem), celle que
# le pont charge.
kernel = source / "libs/libKernel.cpp"
kernel_table = re.search(r"LIB_DEFINE\(InitLibKernel_1_Mem\)\s*\{(.*?)\n\}", kernel.read_text(), re.S).group(1)
kernel_functions = {nid: name.split("::")[-1]
                    for nid, name in re.findall(r'LIB_FUNC\("([^"]+)",\s*([\w:]+)\)', kernel_table)}
requested = set()
for path in anyps5.rglob("*.cpp"):
    requested |= set(re.findall(r'KytyGpuExport<[^;]*?>\("([^"]+)"\)', path.read_text(errors="ignore")))
for nid in sorted(requested - known):
    if nid not in kernel_functions:
        sys.exit(f"AnyPS5 demande {nid} à Kyty, qui ne l'a pas dans InitLibKernel_1_Mem")
    known.add(nid)
    added.append((nid, "libkernel.prx", kernel_functions[nid], "KYTY_GPU_BINDING_KYTY"))
for path in TABLES:
    library = None
    for line in (source / path).read_text().splitlines():
        version = re.search(r'LIB_(?:VERSION|NAME)\("(\w+)"', line)
        if version:
            library = LIBRARIES.get(version.group(1))
            continue
        function = re.search(r'LIB_FUNC\("([^"]+)",\s*([\w:]+)\)', line)
        if not function or library is None:
            continue
        nid, name = function.group(1), function.group(2).split("::")[-1]
        if nid in known:
            continue
        known.add(nid)
        if name in kernel_objects:
            if name in bridged:
                added.append((nid, library, "Bridge" + name, "KYTY_GPU_BINDING_BRIDGE"))
            else:
                skipped.append(f"{nid} {name}")
            continue
        added.append((nid, library, name, "KYTY_GPU_BINDING_KYTY"))

# Ce que Kyty ne réalise pas et qu'un jeu porté importe (kyty-gpu-unresolved.txt) : lié à la fonction du pont qui rend 0
# et note son premier appel, comme Kyty seul le fait pour un import qu'il ne connaît pas.
for line in (pathlib.Path(__file__).parent / "kyty-gpu-unresolved.txt").read_text().splitlines():
    fields = line.split("#")[0].split()
    if not fields:
        continue
    library, nid = fields[0], fields[1]
    if nid in known:
        continue
    known.add(nid)
    added.append((nid, library, "unresolved", "KYTY_GPU_BINDING_UNRESOLVED"))

lines =["// AstroBot.registry.json (tools/hybrid/gen_kyty_gpu_exports.py d'AstroHybrid), complétée par",
         "// gen-kyty-gpu-nids.py de GameFlex : toutes les fonctions graphiques de Kyty. Ne pas modifier."]
lines += [f'KYTY_GPU_NID({index}, "{nid}", "{library}", "{function}", {binding})'
          for index, nid, library, function, binding in rows]
lines += [f'KYTY_GPU_NID({len(rows) + offset}, "{nid}", "{library}", "{function}", {binding})'
          for offset, (nid, library, function, binding) in enumerate(added)]
table.write_text("\n".join(lines) + "\n")
print(f"{len(rows)} lignes d'AstroHybrid, {len(added)} ajoutées, {len(rows) + len(added)} en tout")
for entry in skipped:
    print(f"  non exportée (objet du noyau, pas de fonction du pont) : {entry}")
