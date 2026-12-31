import { deleteKeyMapping, saveKeyMapping } from "./api.js";
import { MAPPING_VERSION } from "../engine/controllers/former-mapping.js";
import { CONTROLLER_PRESETS } from "../engine/controllers/presets.js";
import { padButtons } from "../engine/libs/gamepad-preferences.js";
import { connectedGamepads } from "../engine/libs/key-mapping.js";

// CE QU'UN JOUEUR RÈGLE LUI-MÊME DES BOUTONS D'UNE MANETTE PHYSIQUE, OU DU CLAVIER : pour un appareil (`gamepad.id`) et une
// manette virtuelle, `{ "<bouton ou accord>": "<nom du bouton virtuel>" }`, gardé sur le compte (`/key-mapping`, le service
// des comptes). Seulement ce qui diffère : le reste suit la table par défaut, qui s'adapte à la console et à la manette
// (engine/controllers/default-mapping.js, chantier 112).

// L'IDENTIFIANT DU CLAVIER, celui d'une manette, les manettes branchées : ceux du moteur (engine/libs/key-mapping.js),
// une seule définition — les Réglages et une partie reconnaissent un appareil de la même façon, sinon une correspondance
// enregistrée ici ne serait jamais relue là. Les retours tactiles, les vibrations et les sticks : une seule source,
// engine/libs/gamepad-preferences.js (#758).
// LA LECTURE AUSSI, une seule (chantier 85) : celle du moteur, qui garde la correspondance lue pour la partie.
export { connectedGamepads, gamepadDeviceId, getKeyboardDeviceId as keyboardDeviceId, loadKeyMapping } from "../engine/libs/key-mapping.js";
export { deleteKeyMapping };

// Lier un bouton virtuel à une entrée : celle qu'on lui avait réglée part, l'entrée prend ce seul bouton. `v` : la version de ce
// qui s'enregistre (former-mapping.js convertit les autres).
export function remapKey(mapping, deviceId, deviceType, controllerName, buttonName, input) {
    const next = Object.fromEntries(Object.entries(mapping).filter(([, name]) => name !== buttonName));
    next[input] = buttonName;

    return { mapping: next, saved: saveKeyMapping(deviceId, deviceType, controllerName, { ...next, v: MAPPING_VERSION }) };
}

// « Auto » : la table par défaut, pour toutes les manettes virtuelles — ce qu'on avait réglé s'oublie. Faux si une n'a pas pu.
export async function applyAutoMapping(deviceId) {
    const answers = await Promise.all(Object.keys(CONTROLLER_PRESETS).map((controllerName) => deleteKeyMapping(deviceId, controllerName)));

    return answers.every((answer) => answer.ok);
}

// ÉCOUTER UN ACCORD AU CLAVIER : les touches enfoncées ensemble (« ControlLeft+KeyA »), finies au
// relâchement de la dernière ; rien pendant `idleMs` : `onDone("")`. Les touches ne vont pas à la
// navigation pendant l'écoute (écoutées avant elle, et arrêtées). Rend de quoi l'arrêter.
export function captureKeyboardChord({ onChange, onDone, idleMs = 8000 }) {
    const chord = new Set();
    const held = new Set();
    const text = () => [...chord].sort().join("+");
    const timer = setTimeout(() => {
        if (!chord.size) {
            stop();
            onDone("");
        }
    }, idleMs);
    const down = (event) => {
        event.preventDefault();
        event.stopPropagation();

        if (!event.repeat && !chord.has(event.code)) {
            chord.add(event.code);
            onChange(text());
        }
        held.add(event.code);
    };
    const up = (event) => {
        event.preventDefault();
        event.stopPropagation();
        held.delete(event.code);

        if (chord.size && !held.size) {
            stop();
            onDone(text());
        }
    };
    function stop() {
        clearTimeout(timer);
        window.removeEventListener("keydown", down, true);
        window.removeEventListener("keyup", up, true);
    }
    window.addEventListener("keydown", down, true);
    window.addEventListener("keyup", up, true);

    return stop;
}

// ÉCOUTER UN BOUTON sur une manette, tel qu'elle l'envoie, sans les rôles (#105 : le bouton qui joue Home, M1 ou M2) : le
// premier appuyé, rendu à son relâchement (`onDone(rang)`) ; rien pendant `idleMs` : `onDone(null)`. Rend de quoi l'arrêter.
export function captureGamepadButton(gamepadIndex, { onDone, idleMs = 8000 }) {
    const started = performance.now();
    let raf = 0;
    let previous = null;
    let chosen = null;
    const pressed = (button) => Boolean(button?.pressed) || (typeof button?.value === "number" && button.value > 0.5);

    const check = () => {
        const buttons = Array.from((navigator.getGamepads?.() || [])[gamepadIndex]?.buttons || []);

        if (previous === null || previous.length !== buttons.length) {
            previous = buttons.map(pressed);
        }
        buttons.forEach((button, index) => {
            const down = pressed(button);

            if (down && !previous[index] && chosen === null) {
                chosen = index;
            }
            previous[index] = down;
        });

        if (chosen !== null && !previous[chosen]) {
            onDone(chosen);

            return;
        }

        if (chosen === null && performance.now() - started > idleMs) {
            onDone(null);

            return;
        }
        raf = requestAnimationFrame(check);
    };
    raf = requestAnimationFrame(check);

    return () => cancelAnimationFrame(raf);
}

// LES APPUIS DE TOUTES LES MANETTES (`#949`) : chaque bouton qui s'enfonce, sa manette et son heure. Réglages › Manettes ›
// Manettes connectées relie le dernier à la manette Bluetooth que la machine a lue au même appui. Ce qui est enfoncé au
// départ (le bouton qui a lancé l'écoute) ne compte pas ; une manette que le navigateur révèle par cet appui, si. Rend
// `{ presses, stop }`.
export function watchPadPresses() {
    const pressed = (button) => Boolean(button?.pressed) || (typeof button?.value === "number" && button.value > 0.5);
    const read = (pad) => Array.from(pad.buttons || []).map(pressed);
    const previous = new Map(connectedGamepads().map((pad) => [pad.index, read(pad)]));
    const presses = [];
    let raf = 0;

    const check = () => {
        for (const pad of connectedGamepads()) {
            const was = previous.get(pad.index) || [];
            const now = read(pad);

            if (now.some((down, at) => down && !was[at])) {
                presses.push({ index: pad.index, id: pad.id, at: performance.now() });
            }
            previous.set(pad.index, now);
        }
        raf = requestAnimationFrame(check);
    };
    raf = requestAnimationFrame(check);

    return { presses: () => [...presses], stop: () => cancelAnimationFrame(raf) };
}

// ÉCOUTER UN ACCORD sur une manette : chaque bouton enfoncé s'ajoute (« 4+5 ») ; l'accord est fini
// quand tous sont relâchés — à la manette, aucun clic n'est nécessaire pour le valider (la webapp
// attend un clic). `onChange` à chaque bouton ajouté, `onDone` à la fin ; rien d'enfoncé pendant
// `idleMs` : `onDone("")`, l'écoute s'abandonne (B serait un bouton de l'accord). Rend de quoi l'arrêter.
export function captureGamepadChord(gamepadIndex, { onChange, onDone, idleMs = 8000 }) {
    const started = performance.now();
    let raf = 0;
    let previous = null;
    const chord = new Set();
    const pressed = (button) => Boolean(button?.pressed) || (typeof button?.value === "number" && button.value > 0.5);
    const text = () => [...chord].map(Number).sort((a, b) => a - b).join("+");

    const check = () => {
        const pad = (navigator.getGamepads?.() || [])[gamepadIndex];

        if (pad) {
            const buttons = padButtons(pad);

            if (previous === null || previous.length !== buttons.length) {
                previous = buttons.map(pressed);
            }
            let held = false;
            buttons.forEach((button, index) => {
                const down = pressed(button);
                held = held || down;

                if (down && !previous[index]) {
                    chord.add(String(index));
                    onChange(text());
                }
                previous[index] = down;
            });

            if (chord.size && !held) {
                onDone(text());

                return;
            }
        }

        if (!chord.size && performance.now() - started > idleMs) {
            onDone("");

            return;
        }
        raf = requestAnimationFrame(check);
    };
    raf = requestAnimationFrame(check);

    return () => cancelAnimationFrame(raf);
}
