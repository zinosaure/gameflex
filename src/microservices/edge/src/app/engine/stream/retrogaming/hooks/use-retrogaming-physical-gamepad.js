import { useEffect, useRef } from "react";
import { loadGamepadMapping, subscribeGamepadMapping } from "../../../libs/gamepad-mapping.js";
import { getCachedKeyMapping, loadKeyMapping, MENU_BUTTON, subscribeKeyMapping, resolveVirtualButton, gamepadDeviceId } from "../../../libs/key-mapping.js";
import { padButtons } from "../../../libs/gamepad-preferences.js";
import { devicePads } from "../../../libs/gamepad-presence.js";
import { isGameInputSuspended } from "../../../libs/game-input.js";
import {
    RETRO_BUTTON_INDEX,
    RETRO_DIAGONAL_BUTTONS,
    RETRO_CONTROLLER_PRESET_MAP,
} from "../../../controllers/Controllers.jsx";

// Physical-gamepad polling for retro-gaming, used by the Streaming page.
//
// It lives in its own module for a concrete reason, not tidiness — and la
// raison vaut toujours, même si le second appelant (le mode console) a
// disparu le 2026-09-08. Ce hook était importé DEPUIS Streaming.jsx par une
// autre page. Les deux passent par le contexte d'import dynamique de
// skeleton.js (chaque .jsx sous app/ devient son propre morceau asynchrone) :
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
//
// libs/gamepad-mapping.js and libs/keyboard-mapping.js (both unchanged by the
// controller-visual refactor) still store/produce LOWERCASE, un-prefixed
// libretro action names ("up"/"a"/"select"/...), matching their own
// DEFAULT_MAPPING — a different case/naming convention than Controllers.
// jsx's RETRO_BUTTON_INDEX (uppercase, DPAD_-prefixed — matches
// ControllerLayout.jsx's on-screen button names instead). Kept
// local here rather than exported, since only the physical-gamepad/
// keyboard paths below consume this shape; same values as the deleted
// gameflex/shared/gamepadOverlay.js's own RETRO_BUTTON_INDEX.
export const RETRO_PHYSICAL_BUTTON_INDEX = {
    b: 0, y: 1, select: 2, start: 3,
    up: 4, down: 5, left: 6, right: 7,
    a: 8, x: 9, l: 10, r: 11, l2: 12, r2: 13,
};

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

// One virtual button name → the libretro bit(s) it drives — diagonals send
// both direction bits (same trick as the on-screen pad). Shared by the
// keyboard hook (Streaming.jsx) and the gamepad hook below, so
// chords resolve identically on both device types.
export function resolveVirtualBits(name) {
    if (name in RETRO_DIAGONAL_BUTTONS) {
        return RETRO_DIAGONAL_BUTTONS[name].map(
            (direction) => RETRO_BUTTON_INDEX[direction],
        );
    }
    const bit = RETRO_BUTTON_INDEX[name];
    return bit === undefined ? [] : [bit];
}

// Resolves one physical input (a Gamepad API button index, or a
// KeyboardEvent.code) to the libretro bit index sendButton needs — KeyMapping
// (Phase 8, per physical device + virtual controller preset, see
// engine/libs/key-mapping.js) is tried FIRST; a device with no saved
// KeyMapping entry for this input falls back to the older per-console
// gamepad-mapping.js/keyboard-mapping.js default (oldMapping, oldNameToIndex),
// so a user who's never opened profile/GamepadParameters.jsx's "Mapping
// manette" tab keeps today's zero-config behavior exactly as it was.
// Un bouton de manette arrive par l'index que la page lit (padButtons, l'échange A/B et X/Y déjà appliqué, #104) : la
// correspondance et la table de repli lisent le même.
export function resolveBitIndex(physicalInput, keyMapping, oldMapping, oldNameToIndex) {
    const virtualName = resolveVirtualButton(keyMapping, physicalInput);
    // HOME ouvre le menu, il n'atteint pas le jeu (engine/libs/key-mapping.js, MENU_BUTTON).
    if (virtualName === MENU_BUTTON) {
        return undefined;
    }
    if (virtualName !== undefined) {
        const bitIndex = RETRO_BUTTON_INDEX[virtualName];
        if (bitIndex !== undefined) {
            return bitIndex;
        }
    }
    const oldName = oldMapping[physicalInput];
    return oldName !== undefined ? oldNameToIndex[oldName] : undefined;
}

// Button INDEX -> libretro bit index comes from KeyMapping-first-then-
// libs/gamepad-mapping.js (see resolveBitIndex above) instead of a fixed
// table — read fresh into a ref on mount/change rather than on every tick,
// since this loop already runs 60x/sec and a mapping change is rare.
//
// CHAQUE MANETTE DE L'APPAREIL À PART (chantier 84) : les manettes activées (gamepad-presence.js, devicePads), chacune
// avec sa correspondance de touches (son identifiant), ses boutons tenus et ses sticks, et son numéro sur chaque appui
// (`sendButton(bit, valeur, numéro)`). Chaque appui se signale (`onPadPress(numéro)`) : au premier d'une manette sans
// siège, la page lui en demande un.
// `sticksRef.current` : où va le stick gauche, « analog » (sa déflexion) ou « dpad » (la croix, avec celle de la
// manette) — la règle est celle du stick dessiné (use-retrogaming-input.js, `#910`), lue à chaque image : la DualShock
// de la PS1 se choisit en pleine partie.
export function useRetroPhysicalGamepadInput(enabled, sendButton, sendAnalog, consoleId, token, onPadPress = null, sticksRef = null) {
    const mappingRef = useRef(loadGamepadMapping(consoleId));
    const onPadPressRef = useRef(onPadPress);
    onPadPressRef.current = onPadPress;
    const controllerName = RETRO_CONTROLLER_PRESET_MAP[consoleId] || "default";

    useEffect(() => {
        mappingRef.current = loadGamepadMapping(consoleId);
        return subscribeGamepadMapping(consoleId, (mapping) => { mappingRef.current = mapping; });
    }, [consoleId]);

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
                const keyMapping = keyMappingOf(gamepadDeviceId(pad));
                // Held indices (strings) → desired bits, with chord support:
                // a chord entry ("12+15" → DPAD_UP_RIGHT) fires only while
                // EVERY key of the chord is held and suppresses those keys'
                // individual bindings — same semantics as the keyboard hook.
                const held = new Set();
                padButtons(pad).forEach((button, index) => {
                    if (button.pressed && !suspended) {
                        held.add(String(index));
                    }
                });
                const desired = new Set();
                const chordCovered = new Set();
                for (const input of Object.keys(keyMapping)) {
                    if (!input.includes("+")) {
                        continue;
                    }
                    const codes = input.split("+");
                    if (!codes.every((code) => held.has(code))) {
                        continue;
                    }
                    for (const bit of resolveVirtualBits(keyMapping[input])) {
                        desired.add(bit);
                    }
                    for (const code of codes) {
                        chordCovered.add(code);
                    }
                }
                for (const code of held) {
                    if (chordCovered.has(code)) {
                        continue;
                    }
                    const bitIndex = resolveBitIndex(code, keyMapping, mappingRef.current, RETRO_PHYSICAL_BUTTON_INDEX);
                    if (bitIndex !== undefined) {
                        desired.add(bitIndex);
                    }
                }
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
