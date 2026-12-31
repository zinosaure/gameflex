// LE CLAVIER D'UNE PARTIE RÉTRO : chaque touche tient la place d'un bouton (engine/controllers/default-mapping.js,
// defaultKeyboardMapping), sauf ce que le joueur a réglé pour le clavier (Réglages › Manettes). Toujours lu : rien ne dit
// qu'un clavier est branché. En capture, pour que la touche arrive ici même quand la vidéo, ou rien, a la lumière. Des
// boutons seulement : pas de stick au clavier.
import { useEffect, useRef } from "react";
import { defaultKeyboardMapping, effectiveMapping, MENU_BUTTON } from "../../../controllers/default-mapping.js";
import { getKeyboardDeviceId, getCachedKeyMapping, loadKeyMapping, subscribeKeyMapping } from "../../../libs/key-mapping.js";
import { RETRO_CONTROLLER_PRESET_MAP } from "../../../controllers/wires.js";
import { heldBits } from "./use-retrogaming-physical-gamepad.js";
import { isGameInputSuspended, onGameInputSuspension } from "../../../libs/game-input.js";

export function useRetroKeyboardInput(enabled, sendButton, consoleId, token) {
    const keyMappingRef = useRef(null);
    const controllerName = RETRO_CONTROLLER_PRESET_MAP[consoleId] || "default";
    const keyboardId = getKeyboardDeviceId();

    useEffect(() => {
        keyMappingRef.current = getCachedKeyMapping(keyboardId, controllerName);
        loadKeyMapping(keyboardId, controllerName).then((m) => {
            keyMappingRef.current = m;
        });
        return subscribeKeyMapping(keyboardId, controllerName, (mapping) => {
            keyMappingRef.current = mapping;
        });
    }, [keyboardId, controllerName, token]);

    useEffect(() => {
        if (!enabled) {
            return;
        }
        const pressed = new Set();
        const sent = new Set();

        const isEditable = (el) =>
            el &&
            (el.tagName === "INPUT" ||
                el.tagName === "TEXTAREA" ||
                el.isContentEditable);

        const mapping = () => effectiveMapping(keyMappingRef.current, defaultKeyboardMapping(controllerName));

        const codeMatters = (code) =>
            Object.entries(mapping()).some(([input, name]) => name !== MENU_BUTTON && input.split("+").includes(code));

        // Recompute the desired bit set from the held keys and diff it against
        // what is currently sent — release ordering (one chord key lifted while
        // the other is still held) then resolves itself instead of special cases.
        const refresh = () => {
            const desired = heldBits(pressed, mapping(), controllerName);
            for (const bit of desired) {
                if (!sent.has(bit)) {
                    sent.add(bit);
                    sendButton(bit, 1);
                }
            }
            for (const bit of [...sent]) {
                if (!desired.has(bit)) {
                    sent.delete(bit);
                    sendButton(bit, 0);
                }
            }
        };

        const handleKeyDown = (e) => {
            // Une touche FABRIQUÉE n'est pas un joueur : le pont manette-
            // clavier de Skeleton en émet pour naviguer dans l'interface
            // (sans `code`, sans relâchement). Et le menu ouvert, les flèches
            // et Entrée sont à lui (#407, #408).
            if (!e.isTrusted || isGameInputSuspended()) {
                return;
            }
            if (isEditable(document.activeElement)) {
                return;
            }
            if (pressed.has(e.code)) {
                return;
            }
            if (!codeMatters(e.code)) {
                return;
            }
            e.preventDefault();
            pressed.add(e.code);
            refresh();
        };
        const handleKeyUp = (e) => {
            if (!pressed.has(e.code)) {
                return;
            }
            e.preventDefault();
            pressed.delete(e.code);
            refresh();
        };
        const releaseAll = () => {
            pressed.clear();
            refresh();
        };

        document.addEventListener("keydown", handleKeyDown, true);
        document.addEventListener("keyup", handleKeyUp, true);
        window.addEventListener("blur", releaseAll);
        // Le menu qui s'ouvre relâche ce que le clavier tenait.
        const stopListening = onGameInputSuspension((suspended) => suspended && releaseAll());
        return () => {
            document.removeEventListener("keydown", handleKeyDown, true);
            document.removeEventListener("keyup", handleKeyUp, true);
            window.removeEventListener("blur", releaseAll);
            stopListening();
            releaseAll();
        };
    }, [enabled, sendButton, controllerName]);
}
