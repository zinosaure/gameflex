// L'AUDIT DE LA CARTE DE L'API (docs/API-INTERFACE.md) : ce que l'interface demande au serveur y est nommé, et ce qu'elle nomme existe.
//
//   docker run --rm --network none -v "$PWD:/repo:ro" node:22-alpine node /repo/tools/audit/api-doc.mjs
//
//   1. chaque fonction de libs/api.js qui parle au serveur est dans la carte ;
//   2. chaque sujet et chaque commande du centre de messages (kernel, facade_ws.go) aussi ;
//   3. chaque fonction que la carte nomme à côté d'une route existe dans l'interface.
//
// Sortie 1 au premier défaut. Rien ne tourne : le code et le document, lus.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const APP = path.join(REPO, "src/microservices/edge/src/app");
const read = (file) => fs.readFileSync(path.join(REPO, file), "utf8");

// Le dépôt public reçoit ce script avec les autres audits, pas la carte (écrite en français, pour ce dépôt).
if (!fs.existsSync(path.join(REPO, "docs/API-INTERFACE.md"))) {
    console.log("docs/API-INTERFACE.md n'est pas dans ce dépôt : rien à comparer.");
    process.exit(0);
}
const doc = read("docs/API-INTERFACE.md");
const named = (name) => doc.includes(`\`${name}\``) || doc.includes(`\`${name}/`);

let failures = 0;
const tell = (label, missing) => {
    failures += missing.length ? 1 : 0;
    console.log(`${missing.length ? "FAIL" : "OK  "} ${label}${missing.length ? ` : ${missing.join(", ")}` : ""}`);
};

// CE QUI FAIT PARTIR UN APPEL, et n'est l'action d'aucun écran : la carte le dit en mots (partie 1), pas par son nom.
const LAYER = new Set(["credential", "kernel", "gameKernel", "targetOf", "fetchBytes", "stateThumbnailPath", "handToBrowser"]);
const api = read("src/microservices/edge/src/app/libs/api.js");
const starts = [...api.matchAll(/^(export )?(?:async )?(?:const|function)\s+(\w+)/gm)];
const speaks = starts.map((found, index) => ({ name: found[2], exported: Boolean(found[1]), body: api.slice(found.index, starts[index + 1]?.index) }))
    .filter(({ name, exported, body }) => exported && !LAYER.has(name) && /\b(credential|kernel|gameKernel|kernelAt|fetchBytes|fetch|openSocket)\(|[`"]\/api\/v1/.test(body));
tell(`les ${speaks.length} fonctions de libs/api.js qui parlent au serveur sont dans la carte`, speaks.map(({ name }) => name).filter((name) => !named(name)));

const center = read("src/microservices/kernel/src/internal/api/facade_ws.go");
const topics = [...center.matchAll(/wanted\.Topic == "([\w-]+)"|HasPrefix\(wanted\.Topic, "([\w-]+)\/"\)/g)].map(([, whole, prefix]) => whole || prefix);
const commands = [...(/Commands: map\[[^{]*\{([\s\S]*?)\n\t\t\}/.exec(center)?.[1] || "").matchAll(/^\s+"([\w.]+)":/gm)].map(([, name]) => name);
tell(`les ${topics.length} sujets et les ${commands.length} commandes du centre de messages aussi`, [...topics, ...commands].filter((name) => !named(name)));

const code = [];
const walk = (folder) => fs.readdirSync(folder, { withFileTypes: true }).forEach((entry) => {
    const file = path.join(folder, entry.name);
    entry.isDirectory() ? !["locales", "skeleton"].includes(entry.name) && walk(file) : /\.jsx?$/.test(entry.name) && code.push(fs.readFileSync(file, "utf8"));
});
walk(APP);
const source = code.join("\n");
const cited = new Set(doc.split("\n").flatMap((line) => {
    const cell = /^\|[^|]*\|\s*((?:`\w+`(?:<br>|, )?)+)\s*\|/.exec(line)?.[1];

    return cell ? [...cell.matchAll(/`(\w+)`/g)].map(([, name]) => name) : [];
}));
tell(`les ${cited.size} fonctions que la carte nomme existent dans l'interface`, [...cited].filter((name) => !new RegExp(`(?:const|function)\\s+${name}\\b|\\b${name}:\\s*(?:async\\s*)?\\(`).test(source)));

console.log(failures ? `✗ ${failures} défaut(s)` : "✓ la carte dit tout");
process.exitCode = failures ? 1 : 0;
