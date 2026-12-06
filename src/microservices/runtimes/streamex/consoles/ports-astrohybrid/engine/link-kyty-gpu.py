# Assemble kyty_gpu.so (AstroHybrid sous Linux) depuis une construction de kyty_emulator, sans la refaire : ce que
# tools/hybrid/build_kyty_gpu.py fait sous Windows. Compile le pont et les alias de NID avec les options de
# kyty_emulator, puis lie les objets de l'émulateur (sauf main) en bibliothèque partagée qui n'exporte que l'API et
# les NID. Usage : link-kyty-gpu.py <construction Kyty> <sources Kyty> <dossier généré> <sortie>
import re, shlex, subprocess, sys, pathlib
build, src, gen, out = map(pathlib.Path, sys.argv[1:5])
out.mkdir(parents=True, exist_ok=True)
ninja = (build / "build.ninja").read_text()

def edge_vars(target_suffix, exact=False):
    # Le bloc « build <cible>: ... » et ses variables indentées (exact : la cible porte exactement ce nom).
    prefix = "" if exact else r"\S*"
    m = re.search(r"^build (" + prefix + re.escape(target_suffix) + r"): (\S+) (.*?)\n((?:  .*\n)*)", ninja, re.M)
    if not m:
        sys.exit(f"build.ninja : pas de cible {target_suffix}")
    variables = dict(re.findall(r"^  (\w+) = (.*)$", m.group(4), re.M))
    return m.group(1), m.group(3), variables

# Les options de compilation : celles d'un objet de kyty_emulator (memory.cpp, dans la même cible).
_, _, cv = edge_vars("src/kernel/memory.cpp.o")
flags = shlex.split(" ".join(cv.get(k, "") for k in ("DEFINES", "INCLUDES", "FLAGS")))
objs = []
for name, source in (("kytyGpuBridge.o", src / "src/hybrid/kytyGpuBridge.cpp"),):
    subprocess.run(["clang++", *flags, "-fPIC", "-c", str(source), "-o", str(out / name)], check=True, cwd=build)
    objs.append(out / name)
subprocess.run(["clang", "-c", str(gen / "kyty_gpu_nids.S"), "-o", str(out / "kyty_gpu_nids.o")], check=True)
objs.append(out / "kyty_gpu_nids.o")

# Les objets et les bibliothèques de l'émulateur, depuis sa ligne de liaison.
target, inputs, lv = edge_vars("kyty_emulator", exact=True)
emu = [i for i in inputs.split("|")[0].split() if i.endswith(".o") and not i.endswith("/main.cpp.o")]
libs = shlex.split(lv.get("LINK_PATH", "") + " " + lv.get("LINK_LIBRARIES", ""))
link = ["clang++", "-shared", "-fuse-ld=lld", "-Wl,-soname,kyty_gpu.so", "-Wl,-rpath,$ORIGIN",
        f"-Wl,--version-script={gen / 'kyty_gpu.map'}", "-Wl,-Bsymbolic", "-Wl,--no-undefined",
        *shlex.split(lv.get("LINK_FLAGS", "")), "-o", str(out / "kyty_gpu.so"), *map(str, objs), *emu, *libs]
link = [a for a in link if a not in ("-pie", "-fPIE")]
r = subprocess.run(link, cwd=build)
if r.returncode:
    sys.exit("liaison de kyty_gpu.so : échec")
print(f"kyty_gpu.so : {len(emu)} objets de l'émulateur, {len(libs)} bibliothèques")

# Les remplaçantes libSceAgc.prx / libSceAgcDriver.prx / libSceVideoOut.prx.
for stub in sorted(gen.glob("lib*.prx.S")):
    library = stub.name[:-2]
    obj = out / (library + ".o")
    subprocess.run(["clang", "-c", str(stub), "-o", str(obj)], check=True)
    extra = ["-L", str(out), "-l:kyty_gpu.so"]
    if "doCCHPPfxkI" in stub.read_text():
        extra += ["-L", "/anyps5libs", "-l:libAstroHybridHost.prx"]
    # La libSceAgc d'AnyPS5, après Kyty : ce que Kyty ne réalise pas de libSceAgc va à ses constructeurs de paquets
    # (link-agc-fallback.py).
    if library == "libSceAgc.prx":
        extra += ["-L", "/anyps5libs", "-l:libSceAgcFallback.prx"]
    subprocess.run(["clang", "-shared", "-fuse-ld=lld", f"-Wl,-soname,{library}", "-Wl,-rpath,$ORIGIN", "-Wl,--no-as-needed",
                    "-o", str(out / library), str(obj), *extra], check=True)
    print(f"remplaçante {library}")
