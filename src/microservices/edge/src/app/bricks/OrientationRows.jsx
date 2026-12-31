import React from "react";
import { useTranslation } from "react-i18next";
import { usePhysicalGamepad } from "../engine/libs/gamepad-presence.js";
import { canLockOrientation, chooseOrientation } from "../libs/orientation.js";
import { getHalfScreenHeight, HALF_SCREEN_MAX, HALF_SCREEN_MIN, SCREEN_ORIENTATIONS, setHalfScreenHeight } from "../libs/screen-orientation.js";
import { RangeRow } from "./RangeRow.jsx";
import { SelectRow } from "./SelectRow.jsx";

// L'ORIENTATION DE L'ÉCRAN (#406, #410 ; #758) : celle de Réglages › Application, gardée par l'application Android, le temps de l'onglet
// dans un navigateur (libs/screen-orientation.js, `#1090`). Le menu d'une partie ne passe plus par ces lignes : ses interrupteurs de
// rotation ne valent que pour la partie (`#906`). Dans l'application Android
// (`turnsTheApp`), l'activité pivote tout ; dans un navigateur, choisir un paysage allume le plein écran et verrouille
// l'écran (libs/orientation.js) — un navigateur qui ne sait pas, ou qui refuse, le dit (`onFailed`) : seule l'image d'une
// partie tourne alors (use-screen-rotation.js). Choisi pendant une partie, il s'applique tout de suite, sans la couper.
// « Portrait, demi-écran » range l'interface dans le haut de l'écran dès qu'une manette est branchée, à la hauteur réglée
// sous lui. SANS MANETTE, LE DEMI-ÉCRAN NE SE CHOISIT PAS (le porteur, 2026-11-16) : son option est grisée, et la note dit
// d'en brancher une ; déjà choisi, il reste choisi (la manette peut revenir).
// UN SÉLECTEUR, DE NOUVEAU (le porteur, 2026-12-22 : « remettre "Orientation" en selectbox au lieu de button group » ; il
// avait été un groupe de boutons du 2026-12-09 au 2026-12-22). Ses libellés restent les courts du 2026-12-09 (« Oui mets
// plutôt comme label : défaut, -90°, +90°, half-mode ») — -90° est le paysage tourné dans le sens horaire, +90° l'autre.
// Sa description ne change pas avec le choix : elle dit ce que fait l'hôte (l'application, un navigateur qui tourne, un
// qui ne sait pas) ; le demi-écran et la manette absente sont une note sous le sélecteur (la règle du 2026-12-08).
export const ORIENTATION_LABELS = { auto: "auto", "landscape-reverse": "clockwise", landscape: "anticlockwise", "portrait-half": "portraitHalf" };

// Qui a une orientation à choisir : l'application, dont l'activité tourne tout ; ailleurs, un appareil qu'on tient en main
// (un pointeur grossier : le doigt).
export const offersOrientation = (turnsTheApp) => turnsTheApp || matchMedia("(pointer: coarse)").matches;

// DANS UNE SECTION QUI S'ENREGISTRE (Mon compte › Application, SaveSection, `#845`) : `value` (`{ orientation, height }`) et
// `onChange(patch)` ; les lignes ne font que changer la valeur, la section l'applique au changement (`saveOrientation`).
export function OrientationRows({ idPrefix, turnsTheApp, value: { orientation, height }, onChange }) {
    const { t } = useTranslation();
    const gamepad = usePhysicalGamepad();
    const help = turnsTheApp ? "app" : canLockOrientation() ? "browser" : "browserCannot";
    const note = orientation === "portrait-half" ? (gamepad ? "portraitHalf" : "portraitHalfWaiting") : !gamepad ? "noGamepad" : null;

    return (
        <>
            <SelectRow id={`${idPrefix}-orientation`} label={t("settings.items.orientation.label")} help={t(`settings.orientationHelp.${help}`)}
                note={note && t(`settings.orientationHelp.${note}`)} value={orientation} onChange={(mode) => onChange({ orientation: mode })}
                options={SCREEN_ORIENTATIONS.map((mode) => ({ value: mode, label: t(`settings.orientations.${ORIENTATION_LABELS[mode]}`),
                    disabled: mode === "portrait-half" && !gamepad && orientation !== mode }))} />
            {orientation === "portrait-half" && (
                <RangeRow id={`${idPrefix}-half-height`} label={t("settings.items.halfScreenHeight.label")}
                    help={t("settings.items.halfScreenHeight.help", { min: HALF_SCREEN_MIN, max: HALF_SCREEN_MAX })}
                    value={height} text={`${height}\u00a0%`} min={HALF_SCREEN_MIN} max={HALF_SCREEN_MAX} onChange={(next) => onChange({ height: next })} />
            )}
        </>
    );
}

// LA VALEUR CHOISIE, pour une section qui s'enregistre : `{ orientation, height }`.
export const savedOrientation = (orientation) => ({ orientation, height: getHalfScreenHeight() });

// APPLIQUER LE CHOIX D'UNE SECTION, au changement et dans le geste (le plein écran d'un paysage le demande) :
// `{ ok, applied }`, `applied` faux quand le navigateur n'a pas tourné l'écran.
export async function saveOrientation({ orientation, height }, turnsTheApp) {
    if (orientation === "portrait-half") {
        setHalfScreenHeight(height);
    }

    return { ok: true, applied: await chooseOrientation(orientation, turnsTheApp) };
}

