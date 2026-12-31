import { useEffect, useRef } from "react";
import { defaultMapping, effectiveMapping } from "../../../controllers/default-mapping.js";
import { getCachedKeyMapping, loadKeyMapping, subscribeKeyMapping, gamepadDeviceId } from "../../../libs/key-mapping.js";
import { padButtons, padLetters } from "../../../libs/gamepad-preferences.js";
import { devicePads } from "../../../libs/gamepad-presence.js";
import { isGameInputSuspended } from "../../../libs/game-input.js";
import { RETRO_BUTTON_INDEX, RETRO_CONTROLLER_PRESET_MAP, retroBits } from "../../../controllers/wires.js";

// Physical-gamepad polling for retro-gaming, used by the Streaming page.
//
// It lives in its own module for a concrete reason, not tidiness — and la
// raison vaut toujours, même si le second appelant (le mode console) a
// disparu le 2026-09-08. Ce hook était importé DEPUIS Streaming.jsx par une
// autre page. Les deux passaient par le contexte d'import dynamique de
// Skeleton (chaque .jsx sous app/ devenait son propre morceau asynchrone) :
// le morceau de l'appelant s'exécutait avant que celui de Streaming ne soit
// initialisé, l'espace de noms revenait `undefined`, et la page mourait sur la
// première chose qu'elle y touchait. Un module de PAGE n'est pas une
// bibliothèque : ce que deux pages partagent appartient à un endroit qui
// n'est ni l'une ni l'autre.

// Polls the first connected physical gamepad every animation frame and
// relays it over the same sendButton/sendAnalog path the on-screen virtual
// controller uses — server-side emulation has no built-in gamepad polling
// pipeline (unlike the old client-side EmulatorJS/WASM version), so without
// this a physical controller does nothing at all once connected.

// LE STICK EN CROIX — un stick là où la manette montée n'en a pas : une NES, la PS1 avec sa manette d'origine
// (`#910`). Le stick dessiné (use-retrogaming-input.js) et celui d'une vraie manette (ci-dessous) passent par là.
//
// LA ZONE MORTE SE MESURE SUR L'AMPLITUDE, PAS SUR CHAQUE AXE.
//
// Le stick borne sa course en cercle (Controllers.jsx : `mag > 1` divise
// x et y), mais le seuil était appliqué aux deux axes séparément — un
// test carré sur une entrée ronde. Une diagonale répartit la poussée :
// à 45° il fallait 0,566 d'amplitude (0,4 ÷ cos 45°) pour franchir 0,4
// sur les DEUX axes, contre 0,4 pour un haut ou un droite. Et dans la
// bande intermédiaire, RIEN ne partait — le pouce poussé plus loin que
// le seuil d'une direction franche, et la croix qui lisait le neutre.
// C'était ça, « les diagonales ne prennent pas » (2026-09-17).
//
// L'amplitude décide donc SI la croix bouge, l'angle décide ensuite de
// quelles directions : huit secteurs de 45°, ce qui met une diagonale à
// la même poussée qu'une direction franche.
const STICK_DPAD_DEADZONE = 0.4;
export const STICK_DIRECTIONS = ["up", "down", "left", "right"];
export function stickToDpad(x, y) {
    if (Math.hypot(x, y) < STICK_DPAD_DEADZONE) {
        return { up: false, down: false, left: false, right: false };
    }
    // Secteur de 45° : 0 = droite, puis dans le sens des aiguilles (y
    // croît vers le bas, comme à l'écran). Un secteur pair est une
    // direction franche, un impair les deux qui l'encadrent.
    const octant = (Math.round((Math.atan2(y, x) * 4) / Math.PI) + 8) % 8;
    return {
        up: octant >= 5 && octant <= 7,
        down: octant >= 1 && octant <= 3,
        left: octant >= 3 && octant <= 5,
        right: octant === 0 || octant === 1 || octant === 7,
    };
}

// LES BITS LIBRETRO QUE TIENNENT DES ENTRÉES ENFONCÉES (`held` : le rang d'un bouton, le `code` d'une touche, en chaînes),
// par la correspondance d'une manette virtuelle : pour une manette comme pour le clavier. Un accord (« 12+15 ») vaut quand
// toutes ses entrées sont tenues, et elles ne valent plus seules. HOME n'est le nom d'aucun bouton du jeu : rien ne part.
export function heldBits(held, mapping, controllerName) {
    const bits = new Set();
    const covered = new Set();
    for (const [input, name] of Object.entries(mapping)) {
        const codes = input.split("+");
        if (codes.length > 1 && codes.every((code) => held.has(code))) {
            retroBits(controllerName, name).forEach((bit) => bits.add(bit));
            codes.forEach((code) => covered.add(code));
        }
    }
    for (const code of held) {
        if (!covered.has(code) && mapping[code]) {
            retroBits(controllerName, mapping[code]).forEach((bit) => bits.add(bit));
        }
    }
    return bits;
}

// CHAQUE MANETTE DE L'APPAREIL À PART (chantier 84) : les manettes activées (gamepad-presence.js, devicePads), chacune
// avec sa correspondance de touches (son identifiant), ses boutons tenus et ses sticks, et son numéro sur chaque appui
// (`sendButton(bit, valeur, numéro)`). Chaque appui se signale (`onPadPress(numéro)`) : au premier d'une manette sans
// siège, la page lui en demande un.
// `sticksRef.current` : où va le stick gauche, « analog » (sa déflexion) ou « dpad » (la croix, avec celle de la
// manette) — la règle est celle du stick dessiné (use-retrogaming-input.js, `#910`), lue à chaque image : la DualShock
// de la PS1 se choisit en pleine partie.
export function useRetroPhysicalGamepadInput(enabled, sendButton, sendAnalog, consoleId, token, onPadPress = null, sticksRef = null) {
    const onPadPressRef = useRef(onPadPress);
    onPadPressRef.current = onPadPress;
    const controllerName = RETRO_CONTROLLER_PRESET_MAP[consoleId] || "default";

    useEffect(() => {
        if (!enabled) {
            return;
        }
        let raf;
        // Par manette (son numéro) : ses bits tenus, ses sticks.
        const states = new Map();
        // Par appareil (son identifiant) : sa correspondance de touches, suivie en direct (éditée dans un autre onglet).
        const keyMappings = new Map();
        const unsubscribers = [];
        const keyMappingOf = (deviceId) => {
            if (!keyMappings.has(deviceId)) {
                keyMappings.set(deviceId, getCachedKeyMapping(deviceId, controllerName));
                loadKeyMapping(deviceId, controllerName).then((m) => { keyMappings.set(deviceId, m); });
                unsubscribers.push(subscribeKeyMapping(deviceId, controllerName, (m) => { keyMappings.set(deviceId, m); }));
            }

            return keyMappings.get(deviceId) || {};
        };

        const tick = () => {
            // LE MENU OUVERT, LA MANETTE EST LUE COMME LÂCHÉE (#408) : la
            // différence avec ce qui était envoyé relâche alors tout, puis
            // plus rien ne part, jusqu'à la fermeture du menu. Le Home du
            // raccourci du menu (L2 tenu) n'est pas au jeu non plus.
            const suspended = isGameInputSuspended();
            for (const { gamepad: pad, number } of devicePads()) {
                if (!number) {
                    continue;
                }
                const state = states.get(number) || { pressed: {}, stick: [0, 0], right: [0, 0] };
                states.set(number, state);
                const held = new Set();
                padButtons(pad).forEach((button, index) => {
                    if (button.pressed && !suspended) {
                        held.add(String(index));
                    }
                });
                // Ce que cette manette fait sur cette console : ses touches réglées, sinon la table, qui suit ses lettres.
                const mapping = effectiveMapping(keyMappingOf(gamepadDeviceId(pad)), defaultMapping(controllerName, padLetters(pad)));
                const desired = heldBits(held, mapping, controllerName);
                // LE STICK GAUCHE EN CROIX, là où la manette montée n'a pas de stick (`#910`) : ses directions
                // s'ajoutent à celles de la croix, et l'une ne relâche jamais ce que l'autre tient.
                const toDpad = sticksRef?.current === "dpad";
                if (toDpad && !suspended) {
                    const dpad = stickToDpad(pad.axes[0] || 0, pad.axes[1] || 0);
                    for (const direction of STICK_DIRECTIONS) {
                        if (dpad[direction]) {
                            desired.add(RETRO_BUTTON_INDEX[`DPAD_${direction.toUpperCase()}`]);
                        }
                    }
                }
                for (const bit of desired) {
                    if (!state.pressed[bit]) {
                        state.pressed[bit] = true;
                        sendButton(bit, 1, number);
                        onPadPressRef.current?.(number);
                    }
                }
                for (const bit of Object.keys(state.pressed)) {
                    const index = Number(bit);
                    if (!desired.has(index)) {
                        delete state.pressed[index];
                        sendButton(index, 0, number);
                    }
                }
                // Left stick (axes[0]/[1] in the standard mapping) — axis 0
                // = RETRO_DEVICE_INDEX_ANALOG_LEFT, same as VirtualJoystick:
                // a single physical analog input (PSP's nub, N64's stick, ...)
                // maps to LEFT by libretro convention. Not remapped by
                // KeyMapping — stays on this fixed axis convention. En croix, il reste au neutre (un zéro part au
                // passage, s'il était poussé).
                const x = suspended || toDpad ? 0 : pad.axes[0] || 0, y = suspended || toDpad ? 0 : pad.axes[1] || 0;
                if (Math.abs(x - state.stick[0]) > 0.02 || Math.abs(y - state.stick[1]) > 0.02) {
                    state.stick = [x, y];
                    sendAnalog(0, x, y, number);
                }
                // LE STICK DROIT AUSSI (axes[2]/[3] → RETRO_DEVICE_INDEX_ANALOG_RIGHT) : sur N64, les boutons C n'ont
                // aucun bit numérique, les cores les lisent comme une déviation du stick droit (signalé le 2026-09-03) ;
                // une DualShock sur PS1/PS2 a aussi son second stick.
                const rx = suspended ? 0 : pad.axes[2] || 0, ry = suspended ? 0 : pad.axes[3] || 0;
                if (Math.abs(rx - state.right[0]) > 0.02 || Math.abs(ry - state.right[1]) > 0.02) {
                    state.right = [rx, ry];
                    sendAnalog(1, rx, ry, number);
                }
            }
            raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
        return () => {
            cancelAnimationFrame(raf);
            unsubscribers.forEach((unsubscribe) => unsubscribe?.());
        };
    }, [enabled, sendButton, sendAnalog, controllerName, token, sticksRef]);
}
