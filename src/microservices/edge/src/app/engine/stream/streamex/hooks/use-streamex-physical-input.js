import { useEffect, useRef } from "react";
import { defaultMapping, effectiveMapping } from "../../../controllers/default-mapping.js";
import { getCachedKeyMapping, loadKeyMapping, subscribeKeyMapping, gamepadDeviceId } from "../../../libs/key-mapping.js";
import { padButtons, padLetters } from "../../../libs/gamepad-preferences.js";
import { isGameInputSuspended, onGameInputSuspension } from "../../../libs/game-input.js";
import { typing } from "../../../../libs/input.js";
import { devicePads, withPad } from "../../../libs/gamepad-presence.js";
import { heldProfileIds } from "../controllers/profile-buttons.js";

// Reading a physical controller must NOT depend on drawing one.
//
// This lived inside NintendoSwitch.jsx / PlayStation3.jsx / Xbox.jsx — three
// copies of the same two effects, mounted with the on-screen pad. And the page
// removes the on-screen pad exactly when a real controller is connected
// (Streaming.jsx: `!hasPhysicalGamepad`), so plugging a pad in unmounted the
// only code that read it. Streamex was the only platform with the bug because
// it was the only one reading from inside a visual component: retro-gaming has
// use-retrogaming-physical-gamepad.js, remote-play has gamepad.service.js, and
// neither is mounted by a pad (reported live 2026-08-25).
//
// So the rule this file exists to enforce: input is a session concern, the
// on-screen pad is a display concern. Hiding one must never silence the other.
//
// Keyboard travels with it for the same reason — it was in the same component,
// so it died with it. A hidden pad silenced the keyboard too; nobody noticed
// because hiding only happens when a gamepad is present.

const GAMEPAD_POLL_MS = 50;

// CHAQUE MANETTE À PART (chantier 84) : les manettes activées de l'appareil, chacune avec son état et son numéro, porté
// par ses appuis (`withPad`) ; chaque appui se signale (`onPadPress(numéro)`) — au premier d'une manette sans siège,
// la page lui en demande un. Le clavier est la manette 1.
// SES TOUCHES (`#922` ; le porteur, 2026-12-09 : « Le but du remap en jeu c'est pour qu'on puisse changer de manette en
// cours de jeux et remapper les boutons sans besoin d'éteindre la session […] le remapping doit être disponible pour
// toutes les plateformes ») : chaque manette est lue par sa correspondance pour la manette virtuelle de la partie
// (`controllerName`), suivie en direct comme au rétro ; à défaut, la table qui suit ses lettres (`pc` : un jeu PC ou Steam,
// qui entend une manette Xbox) ; `profileNames` mène ses noms au profil. `mouse` : le mode souris d'un jeu PC ou Steam, qui prend ses sticks, sa croix et cinq
// boutons (pc-games.js, createMouseMode).
export function useStreamexPhysicalInput({ enabled, controllerName, pc = false, profileNames, profileButtons, mouse, sendInput, onPadPress = null }) {
    const onPadPressRef = useRef(onPadPress);
    onPadPressRef.current = onPadPress;
    const pressedRef = useRef(new Set());

    // Keyboard pass-through — physical keys are relayed verbatim (kd/ku by
    // event.code): the emulator receives the same events as a local keyboard,
    // so its whole menu (Esc, arrows…) works, not just the mapped buttons.
    useEffect(() => {
        if (!enabled) {
            return undefined;
        }

        const pressed = pressedRef.current;
        const releaseAll = () => {
            for (const code of pressed) {
                sendInput(`ku,${code}`);
            }
            pressed.clear();
        };
        const handleKeyDown = (event) => {
            // Ni une touche FABRIQUÉE — le pont manette-clavier de Skeleton,
            // qui navigue dans l'interface et partait ici en « kd, » sans
            // code, jamais relâché —, ni une touche du menu ouvert (#407,
            // #408), ni ce qui s'écrit dans un champ : celui du clavier de
            // GameFlex (Typing.jsx) l'envoie lui-même.
            if (!event.isTrusted || !event.code || isGameInputSuspended() || typing(document.activeElement)) {
                return;
            }
            if (event.repeat || pressed.has(event.code)) {
                return;
            }
            pressed.add(event.code);
            sendInput(`kd,${event.code}`);
        };
        const handleKeyUp = (event) => {
            if (!pressed.has(event.code)) {
                return;
            }
            pressed.delete(event.code);
            sendInput(`ku,${event.code}`);
        };

        // EN CAPTURE, avant la navigation de la page (libs/input.js), comme au rétro et au jeu à distance : la touche qui
        // referme le menu y passe quand les entrées sont encore suspendues. Entendue après elle, Échap refermait le menu et
        // arrivait au jeu : l'installateur d'un jeu PC demandait s'il fallait l'abandonner (`#1103`).
        document.addEventListener("keydown", handleKeyDown, true);
        document.addEventListener("keyup", handleKeyUp, true);
        // Le menu qui s'ouvre relâche ce que le clavier tenait.
        const stopListening = onGameInputSuspension((suspended) => suspended && releaseAll());

        return () => {
            document.removeEventListener("keydown", handleKeyDown, true);
            document.removeEventListener("keyup", handleKeyUp, true);
            stopListening();
            // Whatever was held when this stops is released: losing the pad
            // mid-press must not leave a key stuck down on the emulator.
            releaseAll();
        };
    }, [enabled, sendInput]);

    // Physical gamepads (Gamepad API, standard layout) — button indices map
    // onto profile ids through the pad's mapping, axes 0/1 and 2/3 travel as `st`.
    useEffect(() => {
        if (!enabled || !profileNames) {
            return undefined;
        }

        // L'état de chaque manette, par son numéro : les boutons du profil qu'elle tient, où sont ses sticks.
        const padState = new Map();
        // Par appareil (son identifiant) : sa correspondance de touches, suivie en direct (éditée dans le menu, ou dans un
        // autre onglet).
        const keyMappings = new Map();
        const unsubscribers = [];
        const keyMappingOf = (deviceId) => {
            if (!keyMappings.has(deviceId)) {
                keyMappings.set(deviceId, getCachedKeyMapping(deviceId, controllerName));
                loadKeyMapping(deviceId, controllerName).then((mapping) => { keyMappings.set(deviceId, mapping); });
                unsubscribers.push(subscribeKeyMapping(deviceId, controllerName, (mapping) => { keyMappings.set(deviceId, mapping); }));
            }

            return keyMappings.get(deviceId) || {};
        };
        const stickLast = new Map();
        const sendStick = (number, which, axisX, axisY) => {
            const x = Math.round((axisX || 0) * 1000);
            const y = Math.round((axisY || 0) * 1000);
            const key = `${x},${y}`;
            if (stickLast.get(`${number}:${which}`) === key) {
                return;
            }
            stickLast.set(`${number}:${which}`, key);
            sendInput(withPad(number, `st,${which},${x},${y}`));
        };

        const timer = setInterval(() => {
            // LE MENU OUVERT, LA MANETTE EST LUE COMME LÂCHÉE (#408) : les
            // boutons tenus repartent relâchés, les sticks au centre.
            const suspended = isGameInputSuspended();
            const pads = devicePads().filter(({ number }) => number);
            mouse.keep(new Set(pads.map(({ number }) => number)));
            for (const { gamepad, number } of pads) {
                // Les touches tenues — le bouton d'un rôle (Home, M1, M2 : #105) se lit lâché, padButtons le dit.
                const held = new Set();
                padButtons(gamepad).forEach((button, index) => {
                    if (!suspended && (button.pressed || (typeof button.value === "number" && button.value > 0.5))) {
                        held.add(String(index));
                    }
                });
                if (mouse.take(number, held)) {
                    onPadPressRef.current?.(number);
                }
                const mapping = effectiveMapping(keyMappingOf(gamepadDeviceId(gamepad)), defaultMapping(controllerName, padLetters(gamepad), { pc }));
                const ids = heldProfileIds(held, mapping, profileNames, profileButtons);
                const before = padState.get(number) || new Set();
                const send = (id, down) => {
                    const buttonProfile = profileButtons.find((entry) => entry.id === id);
                    if (buttonProfile) {
                        sendInput(withPad(number, down ? `kd,${buttonProfile.key}` : `ku,${buttonProfile.key}`));
                    }
                };
                for (const id of ids) {
                    if (!before.has(id)) {
                        // Chaque appui se dit : la page sait si cette manette a déjà un siège ou l'attend.
                        onPadPressRef.current?.(number);
                        send(id, true);
                    }
                }
                for (const id of before) {
                    if (!ids.has(id)) {
                        send(id, false);
                    }
                }
                padState.set(number, ids);
                if (gamepad.axes && gamepad.axes.length >= 2) {
                    sendStick(number, "l", ...mouse.steer(number, suspended ? [0, 0] : gamepad.axes.slice(0, 2)));
                    if (gamepad.axes.length >= 4) {
                        sendStick(number, "r", ...mouse.scroll(number, suspended ? [0, 0] : gamepad.axes.slice(2, 4)));
                    }
                }
            }
        }, GAMEPAD_POLL_MS);

        return () => {
            clearInterval(timer);
            mouse.reset();
            unsubscribers.forEach((unsubscribe) => unsubscribe?.());
            // Center the sticks of every pad read, so the emulator does not
            // keep a deflection held after the pads stop being read.
            const numbers = new Set([1, ...[...stickLast.keys()].map((key) => Number(key.split(":")[0]))]);
            for (const number of numbers) {
                sendInput(withPad(number, "st,l,0,0"));
                sendInput(withPad(number, "st,r,0,0"));
            }
        };
    }, [enabled, controllerName, pc, profileNames, profileButtons, mouse, sendInput]);
}
