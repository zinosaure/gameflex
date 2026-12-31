// L'AUDIT DES CLÉS i18n — en FICHIER, et dans un conteneur (#217, phase 1).
//
// Il vivait en heredoc Python dans CODE_CONVENTIONS.md : il ne se lançait qu'au
// copier-coller, et sur l'hôte, où AGENTS.md interdit de lancer python. Node est
// dans le conteneur de la page — edge depuis la bascule (chantier 56, P5), ses
// langues dans app/locales/ ; le script s'y lit par l'entrée standard :
//
//   docker exec -i -w /src/app gameflex-edge node - < tools/audit/i18n.js
//
// (ou `tools/bench/run.sh audit` ; depuis le dépôt public, sans pile qui tourne :
// docker run --rm -i -v "$PWD/src/microservices/edge/src/app:/app:ro" -w /app node:20 node - < tools/audit/i18n.js).
// Il scanne les `.js` ET les `.jsx` : neuf
// messages d'erreur de connexion vivaient dans un hook `.js` et avaient échappé
// à un premier audit limité aux `.jsx`.
//
// Sortie : une ligne MANQUANT par clé absente d'une langue, puis le bilan — qui
// sert de contrôle positif : « 0 manquante » sur 0 clé lue ne prouverait rien.
// Code de sortie 1 s'il en manque, de quoi servir de portillon. Suivent les avis des règles d'écriture (chantier 59),
// qui ne changent pas le code de sortie.
const fs = require("fs");
const path = require("path");

const LANGUAGES = ["en", "fr"];
const PLURAL_SUFFIXES = ["", "_one", "_other", "_zero", "_two", "_few", "_many"]; // i18next
const KEY_PATTERN = /\bt\(\s*["']([a-zA-Z][a-zA-Z0-9_.]*)["']/g;

const locales = LANGUAGES.map((language) => JSON.parse(fs.readFileSync(`locales/${language}.json`, "utf8")));

function resolve(tree, key) {
    let node = tree;

    for (const part of key.split(".")) {
        if (node === null || typeof node !== "object" || !(part in node)) {
            return null;
        }
        node = node[part];
    }

    return typeof node === "string" ? node : null;
}

// Une clé existe si elle-même OU l'une de ses formes plurielles existe.
function exists(tree, key) {
    const cut = key.lastIndexOf(".");
    const base = cut >= 0 ? key.slice(0, cut) : "";
    const leaf = cut >= 0 ? key.slice(cut + 1) : key;

    return PLURAL_SUFFIXES.some((suffix) => resolve(tree, base ? `${base}.${leaf}${suffix}` : `${leaf}${suffix}`) !== null);
}

function sourceFiles(directory, found = []) {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
        const full = path.join(directory, entry.name);

        if (entry.isDirectory()) {
            if (entry.name !== "node_modules") {
                sourceFiles(full, found);
            }
        } else if (/\.jsx?$/.test(entry.name)) {
            found.push(full);
        }
    }

    return found;
}

const files = sourceFiles(".").filter((file) => !file.includes(`skeleton${path.sep}examples`));
let checked = 0;
let missing = 0;

for (const file of files) {
    const keys = new Set([...fs.readFileSync(file, "utf8").matchAll(KEY_PATTERN)].map((match) => match[1]));

    for (const key of keys) {
        if (!key.includes(".")) {
            continue;
        }
        checked++;

        if (!locales.every((tree) => exists(tree, key))) {
            console.log(`MANQUANT ${key} → ${file}`);
            missing++;
        }
    }
}

// LES RÈGLES D'ÉCRITURE (chantier 59, CODE_CONVENTIONS.md § i18n) : ce qu'un script voit sur le texte seul. Des AVIS,
// qui ne font pas échouer l'audit : un texte peut avoir une raison (un nom propre, une liste), mais chaque avis se lit.
// Une ligne `AVIS <règle> <langue> <clé> : <texte>` par texte, puis le compte par règle.
const flatten = (tree, prefix = "", found = []) => {
    for (const [key, value] of Object.entries(tree)) {
        const full = prefix ? `${prefix}.${key}` : key;

        if (typeof value === "string") {
            found.push([full, value]);
        } else if (value && typeof value === "object") {
            flatten(value, full, found);
        }
    }

    return found;
};
// Une phrase finit sur . ! ? ou … suivi d'une majuscule (ou de la fin) ; « 12 h. » au milieu d'une phrase n'en est pas une.
const sentencesOf = (text) => (text.replace(/\{\{[^}]*\}\}/g, "X").match(/[.!?…](?=\s+[«“"(A-ZÀ-ÖØ-Þ]|\s*$)/g) || []).length || 1;
// L'aide d'une ligne des Réglages tient sous son libellé : 60 caractères ; une aide de page ou de réglage, 160.
const limitOf = (key) => (/^settings\.items\.[^.]+\.help$/.test(key) ? 60 : 160);
const INTERNAL = /\b(streamex|listing|kernel|compose|webrtc|libretro|turnip|adreno)\b|c(œ|oe)urs? d'émulation|emulator core|canal de commandes|command channel|sections? de stockage|storage sections?/i;
const WHO = /ici, on voit|here you see|c'est l'administrateur qui|administrateur de là-bas doit|administrator over there must/i;
// `\b` ne connaît que l'ASCII : « Requêtes » y finirait sur le mot « tes ». Les limites se disent en lettres Unicode.
const TU = /(?<!\p{L})(tu|toi|ton|ta|tes)(?!\p{L})|\p{L}+(es|is)-(en|le|la|les|moi)(?!\p{L})/iu;
// Le tiret long entre deux mots (« Mario — Nintendo 64 ») : le deux-points, une virgule ou des parenthèses le remplacent.
// Un « — » seul, qui tient la place d'une valeur absente, n'en est pas un.
const LONG_DASH = /\s—\s|^—\s|\s—$/;
const rules = { phrases: 0, longueur: 0, "qui-fait-quoi": 0, tutoiement: 0, "nom-interne": 0, renvoi: 0, "tiret-long": 0 };
const advise = (rule, language, key, text) => {
    rules[rule]++;
    console.log(`AVIS ${rule} ${language} ${key} : ${text.length > 140 ? `${text.slice(0, 137)}…` : text}`);
};

LANGUAGES.forEach((language, index) => {
    const entries = flatten(locales[index]);
    // Les libellés de l'interface : un « Réglages › … » ou un « « … » » doit en nommer un (règles 7 et 9).
    const labels = new Set(entries.map(([, value]) => value.replace(/[.…:]$/, "")));
    const settings = language === "fr" ? "Réglages" : "Settings";

    for (const [key, text] of entries) {
        if (sentencesOf(text) > 2) {
            advise("phrases", language, key, text);
        }
        if (text.length > limitOf(key)) {
            advise("longueur", language, key, text);
        }
        if (WHO.test(text)) {
            advise("qui-fait-quoi", language, key, text);
        }
        if (language === "fr" && TU.test(text)) {
            advise("tutoiement", language, key, text);
        }
        if (INTERNAL.test(text)) {
            advise("nom-interne", language, key, text);
        }
        if (LONG_DASH.test(text)) {
            advise("tiret-long", language, key, text);
        }
        for (const path of text.matchAll(new RegExp(`${settings}((?: › [^›.,;:)—]+)+)`, "g"))) {
            const unknown = path[1].split(" › ").slice(1).map((part) => part.trim()).filter((part) => !labels.has(part));

            if (unknown.length) {
                advise("renvoi", language, key, `${settings}${path[1]} — inconnu : ${unknown.join(", ")}`);
            }
        }
        for (const quoted of text.matchAll(/[«“]\s?([^»”{}]+?)\s?[»”]/g)) {
            if (!labels.has(quoted[1].replace(/[.…:]$/, "")) && !/^[a-z0-9 ._-]+$/.test(quoted[1])) {
                advise("renvoi", language, key, `« ${quoted[1]} » — aucun libellé de ce nom`);
            }
        }
    }
});

// LE MÊME TIRET, ÉCRIT DANS LE CODE : « `${titre} — ${état}` » n'est dans aucun fichier de langue (le nom d'une sauvegarde dans
// sa fenêtre de confirmation, trouvé le 2026-12-27). Les commentaires et les messages de la console ne s'affichent pas ; le
// catalogue des modèles est une page du développeur.
const CODE_DASH = /(["'`])(?:(?!\1)[^\n])*\s—\s(?:(?!\1)[^\n])*\1/;
for (const file of files.filter((name) => !name.includes(`admin${path.sep}templates`) && !name.startsWith(`skeleton${path.sep}`))) {
    const lines = fs.readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, (comment) => comment.replace(/[^\n]/g, "")).split("\n");
    lines.forEach((line, index) => {
        if (CODE_DASH.test(line.replace(/(^|\s)\/\/.*$/, "")) && !/console\.|logThrottled|new Error\(/.test(lines.slice(Math.max(0, index - 4), index + 1).join(" "))) {
            advise("tiret-long", "code", `${file}:${index + 1}`, line.trim());
        }
    });
}

console.log(`${checked} clé(s) vérifiée(s) dans ${files.length} fichier(s) — ${missing} manquante(s)`);
console.log(`Règles d'écriture : ${Object.entries(rules).map(([rule, count]) => `${rule} ${count}`).join(", ")} (avis, sans échec)`);
process.exit(missing > 0 ? 1 : 0);
