// L'AUDIT DES STYLES : ce que le navigateur ignore sans un mot, et ce qui s'affiche nu.
//
//   docker run --rm --network none -v "$PWD:/repo:ro" node:22-alpine node /repo/tools/audit/styles.mjs
//
//   1. chaque variable CSS lue est posée quelque part (`--accent` avait disparu avec la refonte des couleurs, 2026-12-30 : une touche de la
//      manette à l'écran ne s'allumait plus à l'appui, un stick tiré devenait transparent) ; `var(--x, défaut)` et celles de Bootstrap à part ;
//   2. aucun `:has()` dans un `:has()` : la règle entière est invalide ;
//   3. chaque classe `gf-…` d'un composant a son style (« Tout effacer », dans la recherche des Réglages, était un bouton nu), sauf les repères
//      (MARKERS) ; et aucun `<button>` n'est sans classe, sauf ceux que leur parent dessine (`.x > button`).
//
// Sortie 1 au premier défaut. Rien ne tourne : les fichiers de l'interface, lus.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const APP = path.join(REPO, "src/microservices/edge/src/app");
// Des repères, que les épreuves cherchent et que rien ne dessine.
const MARKERS = new Set(["gf-keyboard", "gf-listing-rows"]);
// Skeleton et ses pages : un paquet tiers, tel quel.
const files = fs.readdirSync(APP, { recursive: true }).filter((name) => /\.(css|scss|jsx?)$/.test(name) && !name.startsWith("skeleton")).map((name) => ({ name, text: fs.readFileSync(path.join(APP, name), "utf8") }));

let failures = 0;
const tell = (label, faults) => {
    failures += faults.length ? 1 : 0;
    console.log(`${faults.length ? "FAIL" : "OK  "} ${label}${faults.length ? ` :\n       ${faults.join("\n       ")}` : ""}`);
};
const at = ({ name, text }, index) => `${name}:${text.slice(0, index).split("\n").length}`;
const blank = (comment) => comment.replace(/[^\n]/g, " ");
const bare = (text) => text.replace(/\/\*[\s\S]*?\*\//g, blank);
const sheets = files.filter(({ name }) => /css$/.test(name)).map((file) => ({ ...file, text: bare(file.text) }));
const components = files.filter(({ name }) => name.endsWith(".jsx")).map((file) => ({ ...file, text: bare(file.text).replace(/(^|\s)\/\/[^\n]*/g, blank) }));

// Posée : `--x:` dans une feuille, `"--x":` ou `["--x"]:` dans un style, `setProperty("--x"`.
const set = new Set(files.flatMap(({ text }) => [...bare(text).matchAll(/(--[a-z][\w-]*)["'`]?\]?\s*:|setProperty\(\s*["'`](--[a-z][\w-]*)/g)].map((found) => found[1] || found[2])));
const read = files.flatMap((file) => [...bare(file.text).matchAll(/var\(\s*(--[a-z][\w-]*)\s*\)/g)].map((found) => ({ name: found[1], where: at(file, found.index) })));
tell(`les ${new Set(read.map(({ name }) => name)).size} variables CSS lues sont posées`, [...new Map(read.filter(({ name }) => !name.startsWith("--bs-") && !set.has(name))
    .map(({ name, where }) => [name, `${name} (${where})`])).values()]);

// Le contenu d'une parenthèse, jusqu'à celle qui la ferme.
const inside = (text, open) => {
    let depth = 0;

    for (let index = open; index < text.length; index += 1) {
        depth += text[index] === "(" ? 1 : text[index] === ")" ? -1 : 0;

        if (!depth) {
            return text.slice(open + 1, index);
        }
    }

    return "";
};
tell("aucun :has() dans un :has()", sheets.flatMap((file) => [...file.text.matchAll(/:has\(/g)].filter((found) => inside(file.text, found.index + 4).includes(":has("))
    .map((found) => at(file, found.index))));

const styled = new Set(sheets.flatMap(({ text }) => [...text.matchAll(/\.(gf-[a-z][\w-]*)/g)].map((found) => found[1])));
// Un nom qui finit par un tiret se complète à l'exécution (`gf-card-${kind}`).
tell("chaque classe gf-… a son style", components.flatMap((file) => [...file.text.matchAll(/(?<=["'`\s])(gf-[a-z][\w-]*\w)(?![\w-])/g)]
    .filter((found) => !styled.has(found[1]) && !MARKERS.has(found[1])).map((found) => `${found[1]} (${at(file, found.index)})`)));

// La balise, jusqu'à son `>` : ceux d'une fonction fléchée sont dans des accolades.
const tag = (text, start) => {
    let depth = 0;

    for (let index = start; index < text.length; index += 1) {
        depth += text[index] === "{" ? 1 : text[index] === "}" ? -1 : 0;

        if (!depth && text[index] === ">") {
            return text.slice(start, index);
        }
    }

    return text.slice(start);
};
const drawnByParent = sheets.flatMap(({ text }) => [...text.matchAll(/\.([\w-]+)\s*>\s*button\b/g)].map((found) => found[1]));
tell("aucun bouton sans classe", components.flatMap((file) => [...file.text.matchAll(/<button\b/g)]
    .filter((found) => !/className=/.test(tag(file.text, found.index)) && !drawnByParent.some((name) => file.text.slice(Math.max(0, found.index - 600), found.index).includes(name)))
    .map((found) => at(file, found.index))));

process.exit(failures ? 1 : 0);
