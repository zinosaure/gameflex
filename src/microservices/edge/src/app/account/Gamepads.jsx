// LES MANETTES (profile/settings/Gamepad.jsx de la webapp ; 10-manettes des modèles) : la manette virtuelle ;
// les retours tactiles et le rumble de cet appareil ; et la correspondance des touches du clavier ou d'une
// manette physique vers elle — gardée sur le compte, elle vaut pour toutes les parties. Une ligne par
// bouton virtuel : A dessus écoute un accord (les touches ou boutons enfoncés ensemble), qui
// s'enregistre au relâchement ; la toucher de nouveau abandonne l'écoute. « Auto », sous le choix de la manette, rend
// aux boutons d'une manette leur rôle par défaut, pour toutes les manettes virtuelles ; on
// réinitialise celle de l'appareil choisi, en bas de la page, dans « Danger ». Chaque groupe a son titre (le
// porteur, 2026-11-13 : « chaque section doit toujours avoir un titre si possible »). Les réglages de l'appareil
// (retours tactiles, rumble, stick flottant) sont ceux de ce navigateur, dans la seule source que lisent aussi le menu
// d'une partie et la manette à l'écran (engine/libs/gamepad-preferences.js, #758).
//
// LES BOUTONS DE LA MANETTE CHOISIE (#105 : Home, M1 et M2 ; chantier 112 : où est son A), au-dessus de ses touches (bricks/PadButtonsSection.jsx, la même section que
// le menu d'une partie) : le choix de l'appareil y monte, puisque la section et les touches valent pour lui.
//
// La DISPOSITION de la manette à l'écran (ButtonPositioning) s'édite sur sa propre page (Layout.jsx),
// sur la manette tactile des parties elle-même.
//
// Une entrée des Réglages à elle, pour tout compte (le porteur, 2026-11-13 : « ce n'est pas un réglage de
// l'application »).
//
//   /account/gamepads                   la manette virtuelle (`?controller=`), cet appareil, la correspondance
//   /account/gamepads/layout/<manette>  la disposition de la manette à l'écran

import React, { useState } from "react";
import { useTranslation } from "react-i18next";

import { DangerSection } from "../bricks/DangerSection.jsx";
import { GuideSection } from "../bricks/GuideSection.jsx";
import { FieldButton } from "../bricks/FieldButton.jsx";
import { InfoRow } from "../bricks/InfoRow.jsx";
import { InvisibleSticksRow } from "../bricks/InvisibleSticksRow.jsx";
import { KeyMappingRows, useKeyMapping } from "../bricks/KeyMapping.jsx";
import NavRow from "../bricks/NavRow.jsx";
import { PadButtonsSection } from "../bricks/PadButtonsSection.jsx";
import { Rows } from "../bricks/Rows.jsx";
import { SaveSection } from "../bricks/SaveSection.jsx";
import { Section } from "../bricks/Section.jsx";
import { SelectRow } from "../bricks/SelectRow.jsx";
import { SwitchRow } from "../bricks/SwitchRow.jsx";
import { CONTROLLER_PRESETS } from "../engine/controllers/presets.js";
import { offersTouchControls } from "../libs/capabilities.js";
import { setHapticFeedback, setInvisibleSticks, setRumbleEnabled, useGamepadPreferences } from "../engine/libs/gamepad-preferences.js";
import { applyAutoMapping, deleteKeyMapping, gamepadDeviceId, keyboardDeviceId } from "../libs/key-mapping.js";
import { toast } from "../shell/Toasts.jsx";
import SettingsPage, { useSearchParam, useSettingsNavigation } from "../settings/SettingsPage.jsx";
import { useDevicePads } from "../engine/libs/gamepad-presence.js";
import { isArranged } from "../engine/libs/standard-pad.js";
import { counted, labelled } from "../libs/format.js";

export const DEFAULT_CONTROLLER = "dualshock";

// Route : /account/gamepads — les manettes de cet appareil.
export default function Gamepads() {
    const { t } = useTranslation();
    const { open } = useSettingsNavigation();
    // LES MANETTES BRANCHÉES : la seule détection de l'application (gamepad-presence.js, chantier 84).
    const pads = useDevicePads();
    const [controllerParam, setControllerParam] = useSearchParam("controller", DEFAULT_CONTROLLER);
    const controllerName = CONTROLLER_PRESETS[controllerParam] && !CONTROLLER_PRESETS[controllerParam].pointer ? controllerParam : DEFAULT_CONTROLLER;
    // L'appareil dont on règle les touches, dans l'adresse (`?device=`) : la page d'une manette connectée y mène.
    const [deviceId, setDeviceId] = useSearchParam("device", "");
    const [auto, setAuto] = useState(false);
    const { hapticFeedback: haptic, rumble, invisibleSticks } = useGamepadPreferences();
    // Le clavier d'abord, là où il y en a un (pas au doigt), puis les manettes branchées.
    const devices = [
        ...(matchMedia("(pointer: coarse)").matches ? [] : [{ id: keyboardDeviceId(), keyboard: true, standard: true }]),
        ...pads.map(({ gamepad: pad, name, number }) => ({ id: gamepadDeviceId(pad), pad, standard: isArranged(pad),
            name: pads.filter((other) => other.name === name).length > 1 && number ? `${name} (${t("play.pads.pad", { number })})` : name })),
    ];
    const device = devices.find((entry) => entry.id === deviceId) || devices[0] || null;
    const preset = CONTROLLER_PRESETS[controllerName];
    // La correspondance de cet appareil, éditée (bricks/KeyMapping.jsx, la même que le menu de la partie : `#893`).
    const editor = useKeyMapping(device, controllerName);

    const autoMap = async () => {
        setAuto(true);
        const applied = await applyAutoMapping(device.id);
        setAuto(false);

        if (!applied) {
            toast(t("gamepads.saveFailed"), "danger");

            return;
        }
        await editor.reload();
        toast(t("gamepads.autoMappingDone"), "success");
    };

    const label = (entry) => (entry.keyboard ? t("gamepads.keyboard") : entry.standard ? entry.name : labelled(entry.name, t("gamepads.nonStandardLayout")));
    const rumbleUnsupported = preset?.rumble === false;
    const touchControls = offersTouchControls();

    return (
        <SettingsPage title={t("settings.items.gamepads.label")}>
            <Section title={t("gamepads.virtualController")} help={t("gamepads.virtualControllerSectionHelp")} sense="modify">
                <Rows>
                    <SelectRow id="gp-controller" label={t("gamepads.virtualController")} help={t("gamepads.virtualControllerHelp")} value={controllerName} onChange={setControllerParam}
                        options={Object.entries(CONTROLLER_PRESETS).filter(([, entry]) => !entry.pointer).map(([key, entry]) => ({ value: key, label: entry.label || key }))} />
                </Rows>
            </Section>
            {/* AU CHANGEMENT (`#845`) : chaque interrupteur s'enregistre de lui-même, et répond dans un toast
                (SaveSection). */}
            <SaveSection id="gp-device-settings" title={t("gamepads.deviceSettings")} help={t("gamepads.deviceSettingsHelp")} saved={{ haptic, rumble, invisibleSticks }}
                onSave={(values) => {
                    setHapticFeedback(values.haptic);
                    setRumbleEnabled(values.rumble);
                    setInvisibleSticks(values.invisibleSticks);

                    return { ok: true };
                }}>
                {/* LE RETOUR TACTILE ET LES STICKS INVISIBLES ne servent qu'à la manette à l'écran : pas sur l'écran de
                    GameFlex OS (`#945`, offersTouchControls). */}
                {(values, set) => (
                    <>
                        {touchControls && <SwitchRow id="gp-haptic" label={t("gamepads.hapticFeedback")} help={t("gamepads.hapticFeedbackHelp")} checked={values.haptic}
                            onChange={(on) => set({ haptic: on })} />}
                        <SwitchRow id="gp-rumble" label={t("gamepads.rumble")} help={t("gamepads.rumbleHelp")}
                            note={rumbleUnsupported ? t("gamepads.rumbleUnsupported") : null}
                            checked={values.rumble && !rumbleUnsupported} disabled={rumbleUnsupported} onChange={(on) => set({ rumble: on })} />
                        {touchControls && <InvisibleSticksRow id="gp-invisible-sticks" checked={values.invisibleSticks} onChange={(on) => set({ invisibleSticks: on })} />}
                    </>
                )}
            </SaveSection>
            {/* Le choix de l'appareil est un formulaire, les touches des liens : deux sections (« jamais interrupteurs et
                liens dans une même section »). */}
            {device && (
                <PadButtonsSection id="gp-buttons" pad={device.pad || null}
                    lead={(
                        <SelectRow id="gp-device" label={t("gamepads.device")} help={t("gamepads.deviceHelp")} value={device.id} onChange={setDeviceId}
                            options={devices.map((entry) => ({ value: entry.id, label: label(entry) }))}
                            addon={<FieldButton id="gp-auto" label={t("gamepads.autoMapping")} disabled={auto || device.keyboard} onClick={autoMap} />} />
                    )} />
            )}
            <Section title={device ? t("gamepads.mappingTitle", { device: label(device), controller: preset?.label || controllerName }) : t("gamepads.noDeviceTitle")}
                help={t("gamepads.mappingDescription")} sense="modify">
                {/* SANS MANETTE, la ligne de l'appareil le dit, à la place de son choix : un renseignement (InfoRow), plus une
                    alerte (le porteur, 2026-11-16 : « retirer les alerts »). */}
                {!device && (
                    <Rows className="mb-3">
                        <InfoRow label={t("gamepads.device")} value={t("gamepads.noDeviceValue")} help={t("gamepads.noDevice")} />
                    </Rows>
                )}
                <KeyMappingRows editor={editor} device={device} controllerName={controllerName} />
            </Section>
            {/* LES MANETTES CONNECTÉES (chantier 84) : leur activation et leur numéro, sur leur page. */}
            <Section title={t("gamepads.connected.title")} help={t("gamepads.connected.help")} sense="modify">
                <Rows>
                    <NavRow id="gp-connected" label={t("gamepads.connected.title")} help={t("gamepads.connected.rowHelp")}
                        value={counted(t, "controllers", pads.length)} onOpen={() => open("/account/gamepads/connected", "gp-connected")} />
                </Rows>
            </Section>
            <Section title={t("gamepads.layoutTitle")} help={t("gamepads.layoutSectionHelp")} sense="modify">
                <Rows>
                    <NavRow id="gp-layout" label={t("gamepads.editLayout")} help={t("gamepads.editLayoutHelp")}
                        onOpen={() => open(`/account/gamepads/layout/${encodeURIComponent(controllerName)}`, "gp-layout")} />
                    <NavRow id="gp-layout-mouse" label={t("gamepads.editMouse")} help={t("gamepads.editMouseHelp")} onOpen={() => open("/account/gamepads/layout/mouse", "gp-layout-mouse")} />
                </Rows>
            </Section>
            <DangerSection id="gp-reset" opens="confirm" label={t("gamepads.reset")} help={device ? t("gamepads.resetHelp") : t("gamepads.noDevice")}
                question={t("gamepads.resetConfirm")}
                disabled={!device} onConfirm={async () => {
                    editor.setMapping({});
                    const answer = await deleteKeyMapping(device.id, controllerName);
                    toast(answer.ok ? t("gamepads.resetDone") : answer.detail || t("gamepads.saveFailed"), answer.ok ? "success" : "danger");
                    answer.ok && editor.reload();
                }} />
            <GuideSection guides={[["controllers", "a-real-controller"]]} />
        </SettingsPage>
    );
}
