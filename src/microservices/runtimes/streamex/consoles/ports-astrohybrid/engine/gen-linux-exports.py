# Les exportations de kyty_gpu.so sous Linux (ce que kyty_gpu.def fait sous Windows), et les bibliothèques de
# remplacement libSceAgc.prx / libSceAgcDriver.prx / libSceVideoOut.prx (les « forwarders » de make_run_hybrid.py).
# Usage : gen-linux-exports.py <kytyGpuNids.inc> <dossier de sortie>
import re, sys, pathlib
inc, out = pathlib.Path(sys.argv[1]), pathlib.Path(sys.argv[2])
out.mkdir(parents=True, exist_ok=True)
rows = [m.groups() for m in re.finditer(r'KYTY_GPU_NID\((\d+), "([^"]+)", "([^"]+)"', inc.read_text())]
# 1. Un point d'entrée par NID, sous le nom du NID (+ et - : symboles entre guillemets) : les deux instructions des
#    thunks kyty_gpu_nid_<i> du pont — le numéro dans r11d, puis le saut par g_kyty_gpu_slots. Un alias vers un symbole
#    d'un autre objet ne serait pas une définition.
asm = ["\t.text"]
for index, nid, library in rows:
    asm += [f'\t.globl "{nid}"', f'\t.type "{nid}",@function', "\t.p2align 4", f'"{nid}":',
            f"\tmovl ${index}, %r11d", f"\tjmpq *g_kyty_gpu_slots+{index}*8(%rip)", f'\t.size "{nid}", .-"{nid}"']
asm.append('\t.section .note.GNU-stack,"",@progbits')
(out / "kyty_gpu_nids.S").write_text("\n".join(asm) + "\n")
# 2. N'exporter que l'API et les NID : les milliers de symboles internes de Kyty heurteraient ceux d'AnyPS5. L'API, ce
#    que le pont définit en KYTY_GPU_EXPORT : KytyGpuGetApi, et KytyGpuQueuePadAudio (le haut-parleur de la DualSense,
#    qu'AnyPS5 n'appelle que sous Windows) sur la fourche U59 seulement.
api = re.findall(r'extern "C" KYTY_GPU_EXPORT [^(]*?(\w+)\(', (inc.parent / "kytyGpuBridge.cpp").read_text())
names = api + [f'"{nid}"' for _, nid, _ in rows]
(out / "kyty_gpu.map").write_text("{\n  global:\n" + "".join(f"    {n};\n" for n in names) + "  local: *;\n};\n")
# 3. Les remplaçantes : vides, elles dépendent de kyty_gpu.so ; le jeu trouve les NID chez Kyty (recherche globale).
HOST_FORWARDS = {"libSceAgcDriver.prx": {"doCCHPPfxkI": "AstroHybridHostHdr_nid_no_patch",
                                         "KMphJjTcNgk": "AstroHybridNoteReportedToneMapPeak_nid_no_patch"}}
libraries = sorted({library for _, _, library in rows if library != "libkernel.prx"})
for library in libraries:
    stub = ["\t.text"]
    for nid, target in HOST_FORWARDS.get(library, {}).items():
        stub += [f'\t.globl "{nid}"', f'\t.type "{nid}",@function', f'"{nid}":', f"\tjmp {target}@PLT"]
    stub.append('\t.section .note.GNU-stack,"",@progbits')
    (out / (library + ".S")).write_text("\n".join(stub) + "\n")
counts = {lib: sum(1 for _, _, l in rows if l == lib) for lib in sorted({l for _, _, l in rows})}
print(f"{len(rows)} NID ; par bibliothèque : {counts} ; remplaçantes : {libraries}")
