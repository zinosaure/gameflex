import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import { PAD_ROLES, padPlaceOfA, padRolesOf, roleActions, setPadPlaceOfA, setPadRoles, STANDARD_BUTTONS, useGamepadPreferences } from "../engine/libs/gamepad-preferences.js";
import { gamepadDeviceId } from "../engine/libs/key-mapping.js";
import { ARROWS, glyphsOf, padKind, PLACES } from "../libs/glyphs.js";
import { focusElement, suspendPads } from "../libs/input.js";
import { captureGamepadButton } from "../libs/key-mapping.js";
import { toast } from "../shell/Toasts.jsx";
import { Glyphs } from "./Glyphs.jsx";
import NavRow from "./NavRow.jsx";
import { Pill } from "./Pill.jsx";
import { Rows } from "./Rows.jsx";
import { SaveSection } from "./SaveSection.jsx";
import { Section } from "./Section.jsx";
import { SelectRow } from "./SelectRow.jsx";

// LES BOUTONS D'UNE MANETTE PHYSIQUE (#105 ; le porteur, 2026-12-09 : « Dans Manette > Mapping, rajoute une section en haut
// de celle des touches pour toutes les manettes physiques connectée ») — écrits UNE fois, pour Réglages › Manettes et le
// panneau d'une manette du menu de la partie, gardés dans ce navigateur (engine/libs/gamepad-preferences.js). Deux sections,
// au-dessus des touches :
//
// - « Boutons de la manette », un formulaire : ce que font Home, M1 et M2 (#105) — une action de GameFlex dans une partie, ou
//   la recopie d'un bouton de la manette (deux groupes : GameFlex, Manette). Home n'a que
//   deux actions, ouvrir le menu ou revenir à l'accueil (`#946`, `roleActions`). Tout s'enregistre au changement (`#845`,
//   SaveSection).
// - « Où sont A, Home, M1 et M2 », des lignes faites comme celles des touches (bricks/KeyMapping.jsx) : le bouton de la
//   manette qui joue chaque rôle, A dessus l'écoute (le porteur, 2026-12-09, en recette : « Comme les touches »). M1 et M2
//   sont grisés quand la manette n'a pas de bouton au-delà des boutons standard (« si une manette physique n'a pas de M1
//   ou M2, alors ils seront grisé »). LE A D'ABORD (chantier 112, `#1032`) : en jeu, A fait A sur chaque console et sur PC ;
//   GameFlex sait où il est au nom de la manette, et une manette qui se fait passer pour une autre le montre ici. Il remplace
//   l'interrupteur « Échanger A/B et X/Y ». Grisé pour une PlayStation, qui n'a pas de lettres.
//
// `pad` : la manette (un Gamepad), ou null pour le clavier, qui n'a pas de rôles ; `lead` : ce qui précède les
// lignes du formulaire (le choix de l'appareil, dans les Réglages) ; `immediate` : dans une partie, où tout agit aussitôt (SaveSection).
export function PadButtonsSection({ id, pad = null, lead = null, immediate = false }) {
    const { t } = useTranslation();
    useGamepadPreferences();
    const deviceId = pad ? gamepadDeviceId(pad) : null;
    const roles = padRolesOf(deviceId);
    const glyphs = glyphsOf(padKind(pad));
    const optionsOf = (role) => [
        { label: t("gamepads.buttons.actionsGroup"), options: roleActions(role).map((action) => ({ value: action, label: actionLabel(t, action) })) },
        ...(role === "home" ? [] : [{ label: t("gear.padTitle"),
            options: PLACES.map(([place, index]) => {
                const text = t("gear.padButton", { name: glyphs[place] || ARROWS[place] });

                return { value: `button:${index}`, label: <Glyphs text={text} />, text };
            }) }]),
    ];
    const missing = (role) => missingRole(pad, role);

    return (
        <>
            <SaveSection id={id} immediate={immediate} title={t("gamepads.buttons.title")} help={t("gamepads.buttons.help")}
                saved={Object.fromEntries(PAD_ROLES.map((role) => [role, roles[role].action]))}
                onSave={(actions) => {
                    const now = padRolesOf(deviceId);
                    setPadRoles(deviceId, Object.fromEntries(PAD_ROLES.map((role) => [role, { ...now[role], action: actions[role] }])));

                    return { ok: true };
                }}>
                {(values, set) => (
                    <>
                        {lead}
                        {pad && PAD_ROLES.map((role) => (
                            <SelectRow key={`${deviceId}:${role}`} id={`${id}-${role}`} label={t(`gamepads.buttons.${role}`)} help={t(`gamepads.buttons.${role}Help`)}
                                note={missing(role) ? t(role === "home" ? "gamepads.buttons.noHome" : "gamepads.buttons.noExtra") : null}
                                value={values[role]} options={optionsOf(role)} disabled={missing(role)} onChange={(action) => set({ [role]: action })} />
                        ))}
                    </>
                )}
            </SaveSection>
            {pad && <RoleButtons id={`${id}-where`} pad={pad} deviceId={deviceId} roles={roles} />}
        </>
    );
}

// Le nom d'une action de GameFlex : celui de sa bascule dans la partie ; la sauvegarde et le chargement rapides, par leur
// emplacement (« #auto » pour l'emplacement 0, celui de la sauvegarde à la sortie).
const ACTION_LABELS = { menu: "gamepads.buttons.menu", goHome: "gamepads.buttons.goHome", rewind: "play.timeTravel.rewind",
    fastForward: "play.timeTravel.fastForward", fullscreen: "play.fullscreen.label", pad: "play.pad.label", compact: "play.stats.compact", mic: "play.voice.mic", mouse: "play.mouseMode.label" };
function actionLabel(t, action) {
    const [name, slot] = action.split(":");

    return slot === undefined ? t(ACTION_LABELS[name]) : t(`gamepads.buttons.${name}`, { slot: slot === "0" ? "auto" : slot });
}

// Ce rôle manque à cette manette : Home sans bouton au-delà des seize standard, M1 et M2 sans un second.
const missingRole = (pad, role) => (pad?.buttons?.length || 0) <= (role === "home" ? STANDARD_BUTTONS : STANDARD_BUTTONS + 1);

// OÙ SONT A, HOME, M1 ET M2 : une ligne par rôle, comme celles des touches (CaptureRow) — le rôle, et en valeur le bouton qui
// le joue, ou un tiret. A dessus écoute la manette telle qu'elle l'envoie (captureGamepadButton) ; la toucher de nouveau
// abandonne l'écoute, qui s'abandonne aussi seule au bout de 8 s. Le A est l'un des deux boutons du bas ou de droite, le
// seul des quatre qui dise où sont les trois autres. Pour les rôles, un bouton standard, ou celui d'un autre rôle, est refusé
// par un toast ; un bouton accepté s'enregistre aussitôt, comme une touche.
function RoleButtons({ id, pad, deviceId, roles }) {
    const { t } = useTranslation();
    const [listening, setListening] = useState(null);
    const name = (role) => t(`gamepads.buttons.${role}`);
    // Ce que l'écoute a entendu : le refus à dire, ou rien une fois enregistré.
    const take = (role, button) => {
        if (role === "a") {
            return button > 1 ? t("gamepads.buttons.notA") : setPadPlaceOfA(deviceId, button);
        }
        const now = padRolesOf(deviceId);
        const taken = PAD_ROLES.find((other) => other !== role && now[other].button === button);

        if (button < STANDARD_BUTTONS) {
            return t("gamepads.buttons.standard");
        }

        return taken ? t("gamepads.buttons.taken", { role: name(taken) }) : setPadRoles(deviceId, { ...now, [role]: { ...now[role], button } });
    };

    useEffect(() => {
        if (!listening) {
            return undefined;
        }
        const role = listening;
        suspendPads(true);
        const stop = captureGamepadButton(pad.index, {
            onDone: (button) => {
                suspendPads(false);
                setListening(null);
                requestAnimationFrame(() => focusElement(document.querySelector(`[data-key="${id}-${role}"]`)));
                const refusal = button === null ? null : take(role, button);

                if (refusal) {
                    toast(refusal, "danger");
                }
            },
        });

        return () => {
            stop();
            suspendPads(false);
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [listening]);

    const placeOfA = padPlaceOfA(pad);
    const rows = [
        { role: "a", missing: placeOfA === null, value: placeOfA === null ? null : t(placeOfA === 0 ? "gamepads.buttons.bottom" : "gamepads.buttons.right"), help: t("gamepads.buttons.aHelp") },
        ...PAD_ROLES.map((role) => ({ role, missing: missingRole(pad, role), value: roles[role].button, help: null })),
    ];

    return (
        <Section title={t("gamepads.buttons.whereTitle")} help={t("gamepads.buttons.whereHelp")} sense="modify">
            <Rows>
                {rows.map(({ role, missing, value, help }) => {
                    const shown = listening === role ? t("gamepads.buttons.listening") : value;

                    return (
                        <NavRow key={`${deviceId}:${role}`} id={`${id}-${role}`} label={name(role)} help={help} disabled={missing}
                            value={shown !== null && !missing ? <Pill count={false}>{shown}</Pill> : "—"} opens="action" icon={listening === role ? "bi-x-lg" : "bi-pencil"}
                            onOpen={() => setListening(listening === role ? null : role)} />
                    );
                })}
            </Rows>
        </Section>
    );
}
