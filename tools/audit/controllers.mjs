// L'AUDIT DES MANETTES (chantier 112, `#1032`, `#1033`) : chaque bouton, dessiné ou physique, fait ce qu'il dit, sur chaque console.
//
//   docker run --rm --network none -v "$PWD:/repo:ro" node:22-alpine node /repo/tools/audit/controllers.mjs
//
//   1. chaque bouton d'une manette dessinée arrive au cœur, sous le nom que la console lui donne (cores-buttons/names.json, ce
//      que déclarent les cœurs) ;
//   2. une manette Xbox et une manette Nintendo : A fait A, B fait B, X fait X, Y fait Y, partout où la console a ces lettres, au
//      rétro, sur les consoles récentes, sur PC et sur Steam ; une PlayStation garde ses places ;
//   3. chaque bouton standard d'une manette mène à un bouton du profil des consoles récentes, et la page connaît d'un jeu PC ou Steam le
//      profil que le serveur donne à la même manette ;
//   4. ce qui a été enregistré avant la 1.0.0 : la table « Auto » s'oublie, une touche réglée à la main reste ;
//   5. une touche réglée quitte son ancien rôle ;
//   6. une manette que le navigateur ne connaît pas se lit dans l'ordre standard.
//
// Sortie 1 au premier défaut. Rien ne tourne : les vraies tables du code, lues.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const APP = path.join(REPO, "src/microservices/edge/src/app/engine");
const read = (file) => import(path.join(APP, file));
globalThis.window = { localStorage: { getItem: (key) => globalThis.window[key] ?? null } };
globalThis.navigator ??= {};

const { CONTROLLER_PRESETS } = await read("controllers/presets.js");
const { defaultKeyboardMapping, defaultMapping, effectiveMapping } = await read("controllers/default-mapping.js");
const { currentLayout, currentMapping } = await read("controllers/former-mapping.js");
const { RETRO_BUTTON_INDEX, RETRO_CONTROLLER_PRESET_MAP, retroBits } = await read("controllers/wires.js");
const { drawnButtons, heldProfileIds } = await read("stream/streamex/controllers/profile-buttons.js");
const { standardPad } = await read("libs/standard-pad.js");
const cores = JSON.parse(fs.readFileSync(path.join(REPO, "tools/audit/cores-buttons/names.json"), "utf8"));

let failures = 0;
const check = (ok, label, detail = "") => {
    failures += ok ? 0 : 1;
    console.log(`${ok ? "OK  " : "FAIL"} ${label}${detail ? ` : ${detail}` : ""}`);
};
const XBOX = ["A", "B", "X", "Y"], NINTENDO = ["B", "A", "Y", "X"];
const BITS = Object.fromEntries(["B", "Y", "SELECT", "START", "A", "X", "L", "R", "L2", "R2", "L3", "R3"].map((name) => [RETRO_BUTTON_INDEX[name], name]));
// Le nom d'un bouton, tel que le cœur l'écrit, sous le nôtre.
const ours = (text) => ({ "+": "PLUS", "-": "MINUS", "Shake Wiimote": "SHAKE" }[text] || text.replace(/ (Button|Trigger|Shoulder)$/, "").toUpperCase());

// 1 et 2, au rétro.
for (const [consoleId, core] of Object.entries(cores).filter(([id]) => id !== "_")) {
    const name = RETRO_CONTROLLER_PRESET_MAP[consoleId];
    const said = Object.fromEntries(Object.entries(core.buttons).map(([wire, text]) => [wire, ours(text)]));
    const does = (button) => retroBits(name, button).map((bit) => said[BITS[bit]] || BITS[bit]).join("+") || "rien";
    const drawn = [...new Set(CONTROLLER_PRESETS[name].buttons.map((button) => button.name))].filter((button) => !/^(DPAD_|C_|LEFT_STICK|RIGHT_STICK)/.test(button));
    // Le Z de la N64 est dessiné sous le nom L2, avec sa lettre ; les gâchettes d'une DualShock, sous leurs propres noms.
    const label = (button) => (name === "n64" && button === "L2" ? "Z" : button);
    // Une console qui emprunte la manette d'une autre peut en avoir moins de boutons (la Lynx n'a que A et B).
    const wrong = drawn.filter((button) => Object.values(said).includes(label(button)) ? does(button) !== label(button) : !retroBits(name, button).length);
    const missing = Object.values(said).filter((button) => !drawn.some((one) => label(one) === button) && !/^(III|IV|V|VI|MODE)$/.test(button));
    check(!wrong.length && !missing.length, `${consoleId} : la manette dessinée (${core.core})`,
        [wrong.map((button) => `${label(button)} fait ${does(button)}`).join(", "), missing.length && `sans ${missing.join(", ")}`].filter(Boolean).join(" ; "));

    for (const [family, letters] of [["Xbox", XBOX], ["Nintendo", NINTENDO]]) {
        const table = defaultMapping(name, letters);
        const lettered = letters.map((letter, index) => [letter, does(table[index])]).filter(([letter]) => Object.values(said).includes(letter) && !/genesis/.test(name));
        check(lettered.every(([letter, done]) => letter === done), `${consoleId} : une manette ${family}`, lettered.map(([letter, done]) => `${letter} fait ${done}`).join(", ") || "par place");
    }
}
check(["KeyZ", "KeyX", "KeyA", "KeyS"].map((code) => defaultKeyboardMapping("dreamcast")[code]).join("") === "ABXY"
    && retroBits("dreamcast", defaultKeyboardMapping("dreamcast").KeyZ)[0] === RETRO_BUTTON_INDEX.B, "le clavier : Z fait A, X fait B, sur la Dreamcast aussi");

// 2 et 3, sur les consoles récentes : les profils du serveur, les noms de chaque dessin.
const PROFILES = path.join(REPO, "src/microservices/runtimes/streamex/profiles");
const profile = (file) => JSON.parse(fs.readFileSync(path.join(PROFILES, `${file}.json`), "utf8")).buttons;
const names = (drawing) => {
    const text = fs.readFileSync(path.join(APP, `stream/streamex/controllers/${drawing}.jsx`), "utf8");

    return Function(`return ${text.match(/export const BUTTON_TO_PROFILE_ID = (\{[\s\S]*?\n\});/)[1].replace(/\/\/.*$/gm, "")};`)();
};
const RECENT = [
    ["switch", "NintendoSwitch", "switch", false], ["switch2", "NintendoSwitch", "switch2", false], ["wiiu", "NintendoSwitch", "wiiu", false],
    ["xbox", "Xbox", "xbox", false], ["xbox360", "Xbox", "xbox360", false], ["ps3", "PlayStation3", "ps3", false], ["ps4", "PlayStation4", "ps4", false], ["ps5", "PlayStation4", "ps5", false],
    ["un jeu PC ou Steam, dessin PlayStation", "PlayStation4", "ps5", true], ["un jeu PC ou Steam, dessin Switch", "NintendoSwitch", "switch2", true],
    ["un jeu PC ou Steam, dessin Xbox", "Xbox", "xbox360", true],
];
const CODES = { A: "gp:A", B: "gp:B", X: "gp:X", Y: "gp:Y" };
for (const [label, drawing, file, pc] of RECENT) {
    const preset = { PlayStation3: "dualshock3", PlayStation4: "dualsense", NintendoSwitch: "joycon", Xbox: "xbox" }[drawing];
    const buttons = pc ? drawnButtons(file) : profile(file);
    const sends = (letters, index) => [...heldProfileIds(new Set([String(index)]), defaultMapping(preset, letters, { pc }), names(drawing), buttons)]
        .map((id) => buttons.find((button) => button.id === id)?.key);
    const mute = Array.from({ length: 16 }, (_, index) => index).filter((index) => sends(null, index).length !== 1);
    check(!mute.length, `${label} : les seize boutons`, mute.length ? `rien pour ${mute.join(", ")}` : "");
    const lettered = pc || !/^PlayStation/.test(drawing);
    for (const [family, letters] of [["Xbox", XBOX], ["Nintendo", NINTENDO]]) {
        const sent = letters.map((letter, index) => [letter, sends(letters, index)[0]]);
        const expected = (letter, index) => (lettered ? CODES[letter] : sends(null, index)[0]);
        check(sent.every(([letter, code], index) => code === expected(letter, index)), `${label} : une manette ${family}`, sent.map(([letter, code]) => `${letter} envoie ${code}`).join(", "));
    }
}

const codes = (buttons) => buttons.filter(({ key }) => key !== "gp:PS").map(({ id, key }) => `${id} ${key}`).sort().join();
const drifted = RECENT.filter(([, , file, pc]) => pc && codes(drawnButtons(file)) !== codes(profile(file))).map(([label]) => label);
check(!drifted.length, "un jeu PC ou Steam : le profil de la page est celui du serveur", drifted.join(", "));

// 4. LES TOUCHES D'AVANT.
const DPAD = { "12": "DPAD_UP", "13": "DPAD_DOWN", "14": "DPAD_LEFT", "15": "DPAD_RIGHT", "12+14": "DPAD_UP_LEFT", "12+15": "DPAD_UP_RIGHT", "13+14": "DPAD_DOWN_LEFT", "13+15": "DPAD_DOWN_RIGHT" };
const auto = {
    snes: { "0": "B", "1": "A", "2": "Y", "3": "X", "4": "L", "5": "R", "8": "SELECT", "9": "START", ...DPAD },
    dualsense: { "0": "CROSS", "1": "CIRCLE", "2": "SQUARE", "3": "TRIANGLE", "4": "L1", "5": "R1", "6": "L2", "7": "R2", "8": "SHARE", "9": "OPTIONS", "10": "L3", "11": "R3", "16": "PS", "17": "TOUCHPAD", ...DPAD },
    joycon: { "0": "A", "1": "B", "2": "X", "3": "Y", "4": "L", "5": "R", "7": "ZR", "8": "SELECT", "9": "START", "11": "R3", ...DPAD },
};
const same = (left, right) => JSON.stringify(Object.entries(left).sort()) === JSON.stringify(Object.entries(right).sort());
check(Object.entries(auto).every(([name, stored]) => same(currentMapping(stored, name, "manette"), {})), "« Auto » enregistré avant la 1.0.0 s'oublie");
check(same(currentMapping({ ...auto.snes, "0": "A", "1": "B" }, "snes", "manette"), { "0": "A", "1": "B" }), "une touche réglée à la main reste");
check(same(currentMapping({ "0": "Y", "5": "B" }, "genesis", "manette"), { "0": "A", "5": "B" }), "celles de la Mega Drive prennent leur nom d'aujourd'hui");
globalThis.window.gameflex_pads_swapped = JSON.stringify(["échangée"]);
check(same(currentMapping({ "0": "R", "4+1": "HOME" }, "snes", "échangée"), { "1": "R", "4+0": "HOME" }), "celles d'une manette échangée reviennent à leur bouton");
check(same(currentMapping({ "0": "A", v: "2" }, "snes", "échangée"), { "0": "A" }), "ce qui s'enregistre maintenant se lit tel quel");
check(currentLayout([{ name: "L", x: 1 }, { name: "Y", x: 2 }], "genesis").map((button) => button.name).join() === "X,A", "une disposition de la Mega Drive garde ses places");

// 5. CE QUI EST RÉGLÉ À LA MAIN.
const own = effectiveMapping({ "5": "A" }, defaultMapping("snes", XBOX));
check(own["5"] === "A" && !("0" in own) && own["1"] === "B" && !Object.values(own).includes("R"), "A réglé sur R1 : le bouton du bas ne fait plus rien, R1 ne fait plus R");

// 6. LES MANETTES INCONNUES.
const pad = (buttons, axes, held = [], moved = {}) => ({ id: "GameSir", index: 0, mapping: "", connected: true, timestamp: 1,
    buttons: Array.from({ length: buttons }, (_, index) => ({ pressed: held.includes(index), touched: held.includes(index), value: held.includes(index) ? 1 : 0 })),
    axes: axes.map((value, axis) => moved[axis] ?? value) });
const pressed = (one) => standardPad(one).buttons.flatMap((button, index) => (button.pressed ? [index] : [])).join();
const xpad = [0, 0, -1, 0, 0, -1, 0, 0], hid = [0, 0, 0, 0, -1, -1, 0, 0], windows = [0, 0, 0, 0, 0, 0, 0, 0, 0, 1.2857];
pressed(pad(11, xpad));
check([[pad(11, xpad, [0, 6, 8]), "0,8,16"], [pad(11, xpad, [7, 9, 10]), "9,10,11"], [pad(11, xpad, [], { 2: 1, 7: -1 }), "6,12"], [pad(11, xpad, [], { 5: 1, 6: 1 }), "7,15"]]
    .every(([one, want]) => pressed(one) === want), "en USB : A, Select, Home, Start, les sticks, les gâchettes, la croix");
check(standardPad(pad(11, xpad, [], { 3: 0.5, 4: -0.5 })).axes.join() === "0,0,0.5,-0.5", "en USB : le stick droit");
// Chrome donne 0 à une gâchette qu'on n'a pas encore tirée (Firefox, -1) : ni reconnue, ni à moitié tirée, elle bloquait tout.
const hidden = [0, 0, 0, 0, 0, 0, 0, 0];
check([[{ ...pad(11, hidden), index: 1 }, ""], [{ ...pad(11, hidden, [6]), index: 1 }, "8"], [{ ...pad(11, hidden, [], { 7: 1 }), index: 1 }, "13"], [{ ...pad(11, hidden, [], { 2: 0.6 }), index: 1 }, "6"], [{ ...pad(11, hidden, [], { 2: -1 }), index: 1 }, ""]]
    .every(([one, want]) => pressed(one) === want), "en USB dans Chrome, les gâchettes jamais tirées : Select, la croix, la gâchette, son repos");
check([[pad(15, hid, [0, 3, 4, 10, 12]), "0,2,3,8,16"], [pad(15, hid, [6, 7, 8, 9, 11]), "4,5,6,7,9"], [pad(15, hid, [], { 6: -1, 7: 1 }), "13,14"]]
    .every(([one, want]) => pressed(one) === want), "en Bluetooth : les faces, Select, Home, les gâchettes, la croix");
check([[pad(15, windows, [10]), "8"], [pad(15, windows, [], { 9: -1 }), "12"], [pad(15, windows, [], { 9: 0.14 }), "13"], [pad(15, windows, [], { 9: -0.7143 }), "12,15"], [pad(15, windows, [], { 9: 0 }), ""]]
    .every(([one, want]) => pressed(one) === want), "sous Windows : la croix sur un axe, ses diagonales, son repos");
const android = pad(17, [0, 0, 0, 0], [0]);
check(standardPad(android) === android, "Android, qui les range déjà : telles quelles");

console.log(failures ? `✗ ${failures} défaut(s)` : "✓ tout passe");
process.exit(failures ? 1 : 0);
