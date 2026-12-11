import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import { PAD_ROLES, padRolesOf, roleActions, setPadRoles, setPadSwapped, STANDARD_BUTTONS, useGamepadPreferences } from "../engine/libs/gamepad-preferences.js";
import { gamepadDeviceId } from "../engine/libs/key-mapping.js";
import { ARROWS, PLACES } from "../engine/stream/streamex/pad-mapping.js";
import { glyphsOf, padKind } from "../libs/glyphs.js";
import { focusElement, suspendPads } from "../libs/input.js";
import { captureGamepadButton } from "../libs/key-mapping.js";
import { toast } from "../shell/Shell.jsx";
import NavRow from "./NavRow.jsx";
import { Pill } from "./Pill.jsx";
import { Rows } from "./Rows.jsx";
import { SaveSection } from "./SaveSection.jsx";
import { Section } from "./Section.jsx";
import { SelectRow } from "./SelectRow.jsx";
import { SwitchRow } from "./SwitchRow.jsx";

// LES BOUTONS D'UNE MANETTE PHYSIQUE (#104, #105 ; le porteur, 2026-12-09 : « Dans Manette > Mapping, rajoute une section
// en haut de celle des touches pour toutes les manettes physiques connectée ») — écrits UNE fois, pour Réglages › Manettes
// et le panneau d'une manette du menu de la partie : ce que font ses boutons partout, dans les pages comme sur toutes les
// consoles, gardé dans ce navigateur (engine/libs/gamepad-preferences.js). Deux sections, au-dessus des touches :
//
// - « Boutons de la manette », un formulaire : l'échange A/B et X/Y (#104), puis ce que font Home, M1 et M2 (#105) — une
//   action de GameFlex dans une partie, ou la recopie d'un bouton de la manette, au choix comme le mappage d'un jeu PC
//   (des groupes : GameFlex, Manette). Home n'a que deux actions, ouvrir le menu ou revenir à l'accueil (`#946`,
//   `roleActions`). Tout s'enregistre au changement (`#845`, SaveSection).
// - « Où sont Home, M1 et M2 », des lignes faites comme celles des touches (bricks/KeyMapping.jsx) : le bouton de la
//   manette qui joue chaque rôle, A dessus l'écoute (le porteur, 2026-12-09, en recette : « Comme les touches »). M1 et M2
//   sont grisés quand la manette n'a pas de bouton au-delà des boutons standard (« si une manette physique n'a pas de M1
//   ou M2, alors ils seront grisé »).
//
// `pad` : la manette (un Gamepad), ou null pour le clavier, qui n'a ni échange ni rôles ; `lead` : ce qui précède les
// lignes du formulaire (le choix de l'appareil, dans les Réglages).
export function PadButtonsSection({ id, pad = null, lead = null }) {
    const { t } = useTranslation();
    const { padsSwapped } = useGamepadPreferences();
    const deviceId = pad ? gamepadDeviceId(pad) : null;
    const roles = padRolesOf(deviceId);
    const glyphs = glyphsOf(padKind(pad));
    const optionsOf = (role) => [
        { label: t("gamepads.buttons.actionsGroup"), options: roleActions(role).map((action) => ({ value: action, label: actionLabel(t, action) })) },
        ...(role === "home" ? [] : [{ label: t("gear.padGroups.pad"),
            options: PLACES.map(([place, index]) => ({ value: `button:${index}`, label: t("gear.padButton", { name: glyphs[place] || ARROWS[place] }) })) }]),
    ];
    const missing = (role) => missingRole(pad, role);

    return (
        <>
            <SaveSection id={id} title={t("gamepads.buttons.title")} help={t("gamepads.buttons.help")}
                saved={{ swapped: padsSwapped.includes(deviceId), ...Object.fromEntries(PAD_ROLES.map((role) => [role, roles[role].action])) }}
                onSave={({ swapped, ...actions }) => {
                    setPadSwapped(deviceId, swapped);
                    const now = padRolesOf(deviceId);
                    setPadRoles(deviceId, Object.fromEntries(PAD_ROLES.map((role) => [role, { ...now[role], action: actions[role] }])));

                    return { ok: true };
                }}>
                {(values, set) => (
                    <>
                        {lead}
                        {pad && (
                            <>
                                <SwitchRow id={`${id}-swap`} label={t("gamepads.buttons.swap")} help={t("gamepads.buttons.swapHelp")} checked={values.swapped}
                                    onChange={(swapped) => set({ swapped })} />
                                {PAD_ROLES.map((role) => (
                                    <SelectRow key={`${deviceId}:${role}`} id={`${id}-${role}`} label={t(`gamepads.buttons.${role}`)} help={t(`gamepads.buttons.${role}Help`)}
                                        note={missing(role) ? t(role === "home" ? "gamepads.buttons.noHome" : "gamepads.buttons.noExtra") : null}
                                        value={values[role]} options={optionsOf(role)} disabled={missing(role)} onChange={(action) => set({ [role]: action })} />
                                ))}
                            </>
                        )}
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

// OÙ SONT HOME, M1 ET M2 : une ligne par rôle, comme celles des touches (CaptureRow) — le rôle, et en valeur le bouton qui
// le joue, ou un tiret. A dessus écoute la manette telle qu'elle l'envoie (captureGamepadButton) ; la toucher de nouveau
// abandonne l'écoute, qui s'abandonne aussi seule au bout de 8 s. Un bouton standard, ou celui d'un autre rôle, est refusé
// par un toast ; un bouton accepté s'enregistre aussitôt, comme une touche.
function RoleButtons({ id, pad, deviceId, roles }) {
    const { t } = useTranslation();
    const [listening, setListening] = useState(null);
    const name = (role) => t(`gamepads.buttons.${role}`);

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
                const now = padRolesOf(deviceId);
                const taken = PAD_ROLES.find((other) => other !== role && now[other].button === button);

                if (button === null) {
                    return;
                }
                if (button < STANDARD_BUTTONS) {
                    toast(t("gamepads.buttons.standard"), "danger");
                } else if (taken) {
                    toast(t("gamepads.buttons.taken", { role: name(taken) }), "danger");
                } else {
                    setPadRoles(deviceId, { ...now, [role]: { ...now[role], button } });
                }
            },
        });

        return () => {
            stop();
            suspendPads(false);
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [listening]);

    return (
        <Section title={t("gamepads.buttons.whereTitle")} help={t("gamepads.buttons.whereHelp")} sense="modify">
            <Rows>
                {PAD_ROLES.map((role) => {
                    const shown = listening === role ? t("gamepads.buttons.listening") : roles[role].button;

                    return (
                        <NavRow key={`${deviceId}:${role}`} id={`${id}-${role}`} icon="bi-record-circle" label={name(role)} disabled={missingRole(pad, role)}
                            value={shown !== null && !missingRole(pad, role) ? <Pill count={false}>{shown}</Pill> : "—"} opens="action"
                            onOpen={() => setListening(listening === role ? null : role)} />
                    );
                })}
            </Rows>
        </Section>
    );
}
