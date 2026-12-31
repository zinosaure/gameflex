import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { defaultKeyboardMapping, defaultMapping, effectiveMapping, MENU_BUTTON } from "../engine/controllers/default-mapping.js";
import { CONTROLLER_PRESETS } from "../engine/controllers/presets.js";
import { padLetters, useGamepadPreferences } from "../engine/libs/gamepad-preferences.js";
import { ARROWS, glyphsOf, padKind, PLACES } from "../libs/glyphs.js";
import { focusElement, suspendPads } from "../libs/input.js";
import { captureGamepadChord, captureKeyboardChord, loadKeyMapping, remapKey } from "../libs/key-mapping.js";
import { toast } from "../shell/Toasts.jsx";
import { Glyphs } from "./Glyphs.jsx";
import NavRow from "./NavRow.jsx";
import { Pill } from "./Pill.jsx";
import { Rows } from "./Rows.jsx";

// LA CORRESPONDANCE DES TOUCHES D'UN APPAREIL, ÉDITÉE — une définition pour Réglages › Manettes (account/Gamepads.jsx)
// et pour le panneau d'une manette dans le menu de la partie (`#893` ; le porteur, 2026-12-08 : « dans manettes
// connectée, avoir la possibilité de remapper les boutons », puis « Dans le menu »). Une ligne par bouton de la manette
// virtuelle : A dessus écoute un accord (les touches ou boutons enfoncés ensemble), enregistré au relâchement sur le
// compte (`/key-mapping`) ; la toucher de nouveau abandonne l'écoute.
//
// CE QUI EST MONTRÉ EST CE QUE LA MANETTE FAIT (chantier 112) : ce que le joueur a réglé, et la table par défaut pour le reste,
// celle qui suit les lettres de la manette et la console (effectiveMapping). Un tiret : aucun bouton n'y mène. Les boutons
// d'une manette s'écrivent sous leurs propres noms (LB, ZL), ses formes et sa croix en icônes (Glyphs), les autres par leur numéro.
//
// ENREGISTRÉE, ELLE VAUT AUSSITÔT DANS LA PARTIE : la correspondance est relue (`loadKeyMapping`), ce qui prévient la
// partie qui la suit (engine/libs/key-mapping.js, `subscribeKeyMapping`) — sans la relancer.

// Les boutons qui se règlent d'une manette virtuelle : tous, sauf ses sticks ; puis HOME, qui ouvre le menu de la partie
// (`#946`, issue #130 ; engine/libs/key-mapping.js, MENU_BUTTON).
export const mappableButtons = (controllerName) => [...new Set((CONTROLLER_PRESETS[controllerName]?.buttons || []).map((button) => button.name))]
    .filter((name) => name !== "LEFT_STICK" && name !== "RIGHT_STICK").concat(MENU_BUTTON);

// Une entrée, écrite pour son appareil : un accord de boutons (« LB + RB »), de touches (« ControlLeft + KeyA »).
const inputLabel = (input, device) => input.split("+").map((code) => {
    const place = device.keyboard ? null : PLACES.find(([, index]) => String(index) === code)?.[0];

    return place ? glyphsOf(padKind(device.pad))[place] || ARROWS[place] : code;
}).join(" + ");

// Une ligne : le bouton virtuel, et l'entrée qui le déclenche — A l'écoute, et la ligne touchée de nouveau
// l'abandonne (pas de bouton dans une ligne) ; l'écoute s'abandonne aussi seule, sans accord, au bout de 8 s.
export function CaptureRow({ name, input, device, listening, onListen, onCaptured, onCancel }) {
    const { t } = useTranslation();
    const [chord, setChord] = useState("");

    useEffect(() => {
        if (!listening) {
            return undefined;
        }
        setChord("");
        suspendPads(true);
        const capture = device.keyboard ? captureKeyboardChord : (handlers) => captureGamepadChord(device.pad.index, handlers);
        const stop = capture({
            onChange: setChord,
            onDone: (done) => {
                suspendPads(false);

                if (done) {
                    onCaptured(done);
                } else {
                    onCancel();
                }
            },
        });

        return () => {
            stop();
            suspendPads(false);
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [listening, device?.id]);

    // L'entrée en valeur colorée (ou l'accord qu'on écoute) ; aucune : un tiret.
    const heard = listening ? chord : input;
    const shown = heard ? <Glyphs text={inputLabel(heard, device)} /> : listening && t("gamepads.listening");

    return (
        <NavRow id={`gp-${name}`} label={name.replace(/_/g, " ")} help={name === MENU_BUTTON ? t("gamepads.menuKeyHelp") : null} disabled={!device}
            value={shown ? <Pill count={false}>{shown}</Pill> : "—"} opens="action" icon={listening ? "bi-x-lg" : "bi-pencil"} onOpen={listening ? onCancel : onListen} />
    );
}

// L'ÉDITION DE LA CORRESPONDANCE D'UN APPAREIL (`device` : `{ id, keyboard }` ou `{ id, pad }`, ou null) pour une
// manette virtuelle : ce que le joueur a réglé (`mapping`), ce que l'appareil fait (`effective`), le bouton qu'on écoute, et
// de quoi le changer ou le vider. `pc` : la manette d'un jeu PC ou Steam (default-mapping.js).
export function useKeyMapping(device, controllerName, { pc = false } = {}) {
    const { t } = useTranslation();
    // Où est son A change la table : elle se relit quand on le dit.
    useGamepadPreferences();
    const [mapping, setMapping] = useState({});
    const [listening, setListening] = useState(null);

    useEffect(() => {
        if (!device) {
            setMapping({});

            return undefined;
        }
        let cancelled = false;
        loadKeyMapping(device.id, controllerName).then((loaded) => !cancelled && setMapping(loaded));

        return () => {
            cancelled = true;
        };
        // L'appareil est un objet refait à chaque rendu : son identifiant suffit.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [device?.id, controllerName]);

    // L'écoute finie (un accord, ou abandonnée), la lumière revient sur la ligne.
    const stopListening = (name) => {
        setListening(null);
        requestAnimationFrame(() => focusElement(document.querySelector(`[data-key="gp-${CSS.escape(name)}"]`)));
    };

    const captured = async (name, input) => {
        stopListening(name);
        const { mapping: next, saved } = remapKey(mapping, device.id, device.keyboard ? "keyboard" : "gamepad", controllerName, name, input);
        setMapping(next);
        const answer = await saved;

        if (!answer.ok) {
            toast(answer.detail || t("gamepads.saveFailed"), "danger");

            return;
        }
        loadKeyMapping(device.id, controllerName);
    };

    // Relue (après « Auto »), ou vidée (« Réinitialiser ») : la partie suit aussi.
    const reload = async () => setMapping(await loadKeyMapping(device.id, controllerName));

    const table = device?.keyboard ? defaultKeyboardMapping(controllerName) : defaultMapping(controllerName, device ? padLetters(device.pad) : null, { pc });

    return { effective: device ? effectiveMapping(mapping, table) : {}, setMapping, listening, setListening, stopListening, captured, reload };
}

// Les lignes des boutons d'une manette virtuelle, pour un appareil.
export function KeyMappingRows({ editor, device, controllerName }) {
    return (
        <Rows>
            {mappableButtons(controllerName).map((name) => (
                <CaptureRow key={`${device?.id || "none"}:${controllerName}:${name}`} name={name} device={device} listening={editor.listening === name}
                    input={Object.entries(editor.effective).find(([, value]) => value === name)?.[0]}
                    onListen={() => editor.setListening(name)} onCancel={() => editor.stopListening(name)} onCaptured={(input) => editor.captured(name, input)} />
            ))}
        </Rows>
    );
}
