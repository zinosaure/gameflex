# libSceAgcFallback.prx : la libSceAgc d'AnyPS5, reliée sous un autre nom, que la remplaçante libSceAgc.prx charge APRÈS
# kyty_gpu.so. Le chargeur cherche un symbole dans l'ordre des dépendances : une fonction de libSceAgc que Kyty réalise
# reste à Kyty, une que Kyty ne réalise pas va à AnyPS5. Ce sont des constructeurs de paquets de commandes (sceAgcAcb…,
# sceAgcCb…, sceAgcDcb… et leurs …GetSize) et des lectures d'état : ils écrivent les paquets de la console dans la
# mémoire que le jeu leur donne, sans le moteur graphique d'AnyPS5. Les modules du moteur Unreal en ont besoin
# (libSceJobManager, libSceFontGsm : 22 de ces fonctions pour FF VII Rebirth), et Kyty seul les remplace par 0.
# Leur seul lien avec le pilote d'AnyPS5 (AgcDriverPrepareCommandWrite) ne fait rien en mode Kyty : la remplaçante
# libSceAgcDriver.prx le fournit vide (gen-linux-exports.py).
#
# Usage : link-agc-fallback.py <construction d'AnyPS5>   → <construction>/core/libs/libs/libSceAgcFallback.prx
import pathlib
import re
import shlex
import shutil
import subprocess
import sys

build = pathlib.Path(sys.argv[1])
ninja = (build / "build.ninja").read_text()
target = "core/libs/libs/unpatched/libSceAgc.prx"
edge = re.search(r"^build " + re.escape(target) + r": (\S+) (.*?)\n((?:  .*\n)*)", ninja, re.M)
if not edge:
    sys.exit(f"build.ninja : pas de cible {target}")
variables = dict(re.findall(r"^  (\w+) = (.*)$", edge.group(3), re.M))
inputs = [i for i in edge.group(2).split("|")[0].split() if i.endswith(".o")]
# La ligne de liaison de CMake (CXX_SHARED_LIBRARY_LINKER) : les objets, les options, les bibliothèques ; seul le nom change.
unpatched = build / "core/libs/libs/unpatched/libSceAgcFallback.prx"
# (la règle CXX_SHARED_LIBRARY_LINKER : g++ -fPIC $LANGUAGE_COMPILE_FLAGS $LINK_FLAGS -shared -soname -o $in $LINK_LIBRARIES ;
# « \$$ORIGIN » y est l'échappement de ninja et du shell pour $ORIGIN.)
libraries = variables.get("LINK_LIBRARIES", "").replace('"\\$$ORIGIN"', "$ORIGIN")
link = ["g++", "-fPIC", *shlex.split(variables.get("LANGUAGE_COMPILE_FLAGS", "")),
        *[f for f in shlex.split(variables.get("LINK_FLAGS", "")) if not f.startswith("-Wl,--dependency-file=")],
        "-shared", "-Wl,-soname,libSceAgcFallback.prx", "-o", str(unpatched), *inputs, *shlex.split(libraries)]
if subprocess.run(link, cwd=build).returncode:
    sys.exit("liaison de libSceAgcFallback.prx : échec")
# Les exportations en NID, comme la construction d'AnyPS5 le fait pour libSceAgc (son nid_patcher).
patched = build / "core/libs/libs/libSceAgcFallback.prx"
shutil.copyfile(unpatched, patched)
patcher = [str(build / "core/libs/nid_patcher"), "libSceAgc", "--preserve-export-list",
           str(build / "core/libs/libc.exports"), str(patched)]
if subprocess.run(patcher, cwd=build / "core/libs").returncode:
    sys.exit("libSceAgcFallback.prx : nid_patcher a échoué")
patched.chmod(0o755)
print(f"libSceAgcFallback.prx : {len(inputs)} objets de libSceAgc d'AnyPS5")
