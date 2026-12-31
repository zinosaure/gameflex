import React, { useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { Avatar } from "../../../bricks/Avatar.jsx";
import { ButtonSection } from "../../../bricks/ButtonSection.jsx";
import { DangerSection } from "../../../bricks/DangerSection.jsx";
import { EmptyRow } from "../../../bricks/EmptyRow.jsx";
import { InvisibleSticksRow } from "../../../bricks/InvisibleSticksRow.jsx";
import { KeyMappingRows, useKeyMapping } from "../../../bricks/KeyMapping.jsx";
import NavRow from "../../../bricks/NavRow.jsx";
import { PadButtonsSection } from "../../../bricks/PadButtonsSection.jsx";
import { PadOpacityRow } from "../../../bricks/PadOpacityRow.jsx";
import { RequestRow } from "../../../bricks/RecentNotices.jsx";
import { Rows } from "../../../bricks/Rows.jsx";
import { Section } from "../../../bricks/Section.jsx";
import { SwitchRow } from "../../../bricks/SwitchRow.jsx";
import { TextRow } from "../../../bricks/TextRow.jsx";
import { CONTROLLER_PRESETS } from "../../../engine/controllers/presets.js";
import { RETRO_CONTROLLER_PRESET_MAP } from "../../../engine/controllers/wires.js";
import { setHapticFeedback, setInvisibleSticks, setRumbleEnabled, useGamepadPreferences } from "../../../engine/libs/gamepad-preferences.js";
import { useDevicePads } from "../../../engine/libs/gamepad-presence.js";
import { DEFAULT_PAD_OPACITY, setPadOpacity, usePadOpacity } from "../../../engine/stream/onscreen/pad-opacity.js";
import { offersTouchControls } from "../../../libs/capabilities.js";
import { counted } from "../../../libs/format.js";
import { navigatingPadIndex, onNavigatingPad } from "../../../libs/input.js";
import { deleteKeyMapping, gamepadDeviceId } from "../../../libs/key-mapping.js";
import { Form, FormButton } from "../../../ui/Forms.jsx";
import { useMenuNav } from "./Frame.jsx";
import { usePlayMenu } from "./shared.js";

// SES TOUCHES SUR TOUTES LES PLATEFORMES (`#922` ; le porteur, 2026-12-09 : « Le but du remap en jeu c'est pour qu'on
// puisse changer de manette en cours de jeux et remapper les boutons sans besoin d'éteindre la session […] le remapping
// doit être disponible pour toutes les plateformes ») : la manette virtuelle que la partie lit — celle de la console au
// rétro et au téléphone, celle du dessin en streamex (use-streamex-input.js), la DualSense au Remote Play
// (use-streaming-connection.js). Un jeu PC ou Steam aussi (le porteur, 2026-12-09, question 1 (a) de l'issue #106) : celle que
// le joueur choisit pour lui (withDrawnPad, engine/stream/streamex/pc-games.js).
// La page d'une manette en édite les touches, PlayShell.jsx y lit celles réglées sur HOME (`#946`).
export const padControllerOf = (session) => (session.platform === "retrogaming" || session.platform === "device" ? RETRO_CONTROLLER_PRESET_MAP[session.consoleId] || "default"
    : session.platform === "streamex" ? RETRO_CONTROLLER_PRESET_MAP[session.pad || session.consoleId] || null
        : session.platform === "remoteplay" ? "dualsense" : null);

// CE QUE TIENT CHAQUE MANETTE DE CET APPAREIL (chantier 84) : sa place, en attente, sans place, désactivée.
export const padsOf = (t, entries, { seats, padsMax }) => entries.map((entry) => {
    const seat = entry.number ? seats.pads.find((one) => one.pad === entry.number)?.slotId : null;
    const state = !entry.enabled ? t("play.pads.off") : seat ? t("play.players.place", { slot: seat, max: padsMax || "?" })
        : seats.waiting.includes(entry.number) ? t("play.pads.waiting") : t("play.pads.free");

    return { entry, seat, state, label: entry.number ? t("play.pads.pad", { number: entry.number }) : entry.name };
});

export function usePads() {
    const { t } = useTranslation();

    return padsOf(t, useDevicePads(), usePlayMenu());
}

// « MANETTES » : ce qui attend une réponse d'abord — une demande de manette, puis la mienne à prendre, à reprendre ou à rendre —, ce qui se
// règle, les vibrations en premier (le porteur, 2026-12-30), puis ce qui ouvre une page : les manettes connectées, le clavier, le toucher.
// LA MANETTE À L'ÉCRAN COUPÉE, SES RÉGLAGES RESTENT, GRISÉS (le porteur, 2026-11-24 : « on doit quand même voir les autres paramètres
// qui sont liés à la manette […] au pire tu les mets en disabled mais jamais tu les caches ») — SAUF L'OPACITÉ, qui reste active : elle
// règle aussi le pavé tactile resté seul, et la manette la retrouve (`lastName`, pad-opacity.js).
export function PadsPanel() {
    const { t } = useTranslation();
    const nav = useMenuNav();
    const { session, isWatching, requests, answer, nameOf, padAction, drawnPad, hasTouchpad, switches, set, act, then, extra, machine } = usePlayMenu();
    const device = useGamepadPreferences();
    // L'opacité de la manette à l'écran : celle de sa disposition en jeu (pad-opacity.js), lue par la manette dessinée.
    const padOpacity = usePadOpacity();
    const pads = usePads();
    const byFinger = offersTouchControls();

    return (
        <Rows>
            {requests.map((entry) => <RequestRow key={entry.id} id={`pm-request-${entry.id}`} lead={<Avatar name={nameOf(entry.from)} />} label={entry.band.title(nameOf)} help={entry.band.help}
                ignoreLabel={entry.confirm.cancelLabel} acceptLabel={entry.confirm.confirmLabel} onIgnore={() => act(() => answer(entry.id, false))}
                onAccept={() => act(() => answer(entry.id, true))} />)}
            {padAction && <NavRow id={padAction.id} label={padAction.label} help={padAction.help} opens={padAction.opens || "action"} icon={padAction.opens ? null : "bi-controller"}
                disabled={Boolean(padAction.disabled)} onOpen={padAction.onRun} />}
            <SwitchRow id="pm-rumble" label={t("play.rumble.label")} checked={device.rumble} onChange={then(setRumbleEnabled)} />
            {drawnPad && <SwitchRow id="pm-pad" label={t("play.pad.label")} checked={Boolean(switches.isControllerVisible)} onChange={then((on) => set({ isControllerVisible: on }))} />}
            {/* LE PAVÉ TACTILE, À PART (le porteur, 2026-12-09) : la manette qui en a un (PS4, PS5) ; caché, il répond toujours au doigt.
                Jamais grisé avec la manette coupée : il se montre seul à côté. */}
            {drawnPad && hasTouchpad && <SwitchRow id="pm-touchpad" label={t("play.touchpad.label")} checked={Boolean(switches.isTouchpadVisible)}
                onChange={then((on) => set({ isTouchpadVisible: on }))} />}
            {drawnPad && (padOpacity.name || padOpacity.lastName) && <PadOpacityRow id="pm-pad-opacity" value={padOpacity.opacity ?? DEFAULT_PAD_OPACITY} onChange={setPadOpacity} />}
            {!isWatching && session.consoleId === "ps1" && <SwitchRow id="pm-dualshock" label={t("play.dualShock.label")} help={t("play.dualShock.short")}
                checked={Boolean(switches.isDualShockController)}
                onChange={then((on) => set({ isDualShockController: on }))} />}
            {/* LA SOURIS ET LE CLAVIER D'UN JEU PC (`#923`), en streamex : grisés là où le jeu n'en a pas. */}
            {session.platform === "streamex" && machine === "pc" && <SwitchRow id="pm-mouse-mode" label={t("play.mouseMode.label")} help={t("play.mouseMode.help")}
                checked={Boolean(extra.mouseMode && switches.isMouseMode)}
                disabled={!extra.mouseMode} onChange={then((on) => set({ isMouseMode: on }))} />}
            {/* CE QUI OUVRE UNE PAGE, APRÈS TOUS LES RÉGLAGES (le porteur, 2026-12-30). */}
            {byFinger ? <NavRow id="pm-pads-panel" label={t("play.pads.title")} value={pads.length ? counted(t, "pads", pads.length) : null} onOpen={() => nav.open("pads")} /> : <PadRows />}
            {session.platform === "streamex" && <NavRow id="pm-keyboard" label={t("play.keyboard.title")} disabled={isWatching || !extra.keyboard} onOpen={() => nav.open("keyboard")} />}
            {drawnPad && byFinger && <NavRow id="pm-touch" label={t("play.touch.title")} onOpen={() => nav.open("touch")} />}
        </Rows>
    );
}

// LES MANETTES CONNECTÉES À CET APPAREIL (chantier 84 ; le porteur, 2026-11-26 : « une nouvelle section dans le menu "Manettes
// connectées" qui va lister les manettes ») : chacune, son numéro et ce qu'elle tient ; elle ouvre sa page (`#893`). Aucune n'est
// prioritaire. MAIS UNE MANETTE NE REND QUE SA PLACE (le porteur, 2026-12-02 : « le pad 1 peut déconnecter le pad 2 […] un bug ») : quand une
// manette parcourt le menu, les lignes des autres sont grisées ; à la souris ou au doigt, l'appareil les ouvre toutes.
function PadRows() {
    const { t } = useTranslation();
    const nav = useMenuNav();
    const pads = usePads();
    const walking = useSyncExternalStore(onNavigatingPad, navigatingPadIndex);

    return pads.length === 0 ? <EmptyRow icon="bi-controller" text={t("play.pads.none")} /> : pads.map(({ entry, state, label }) => (
        <NavRow key={entry.key} id={`pm-pad-${entry.number || entry.key}`} label={label} value={state} help={entry.name} disabled={walking !== null && walking !== entry.index}
            onOpen={() => nav.open(`pad:${entry.key}`)} />
    ));
}

export const PadsPage = () => <Rows><PadRows /></Rows>;

// LE RETOUR TACTILE ET LES STICKS INVISIBLES : ce que touche le pouce, à la manette dessinée seule (`#945`).
export function TouchPage() {
    const { t } = useTranslation();
    const { switches, then } = usePlayMenu();
    const device = useGamepadPreferences();
    const hidden = !switches.isControllerVisible;

    return (
        <Rows>
            <SwitchRow id="pm-haptic" label={t("play.haptic.label")} help={t("play.haptic.help")} checked={device.hapticFeedback} disabled={hidden} onChange={then(setHapticFeedback)} />
            <InvisibleSticksRow id="pm-invisible-sticks" disabled={hidden} onChange={then(setInvisibleSticks)} />
        </Rows>
    );
}

// UNE MANETTE CONNECTÉE, DANS LA PARTIE (`#893`) : sa place (la rendre), puis ses boutons et ses touches — les lignes de Réglages ›
// Manettes (bricks/KeyMapping.jsx), pour la manette virtuelle de cette partie. Une touche réglée vaut aussitôt dans la
// partie ; le menu ouvert, les boutons pressés pour l'écoute ne vont pas au jeu.
export function PadPage({ padKey }) {
    const { t } = useTranslation();
    const pads = usePads();
    const pad = pads.find(({ entry }) => entry.key === padKey);

    return pad ? <PadDetails {...pad} alone={pads.length < 2} /> : <Rows><EmptyRow icon="bi-controller" text={t("play.pads.gone")} /></Rows>;
}

function PadDetails({ entry, seat, label, alone }) {
    const { t } = useTranslation();
    const { session, context, ask, act, sessionSend, machine } = usePlayMenu();
    const controllerName = padControllerOf(session);
    const device = { id: gamepadDeviceId(entry.gamepad), pad: entry.gamepad };
    const editor = useKeyMapping(device, controllerName || "default", { pc: machine === "pc" });
    const controller = CONTROLLER_PRESETS[controllerName]?.label || controllerName;

    return (
        <>
            <Rows>
                <NavRow id="pp-release" label={t("play.pads.release")} help={t("play.pads.releaseMessage")} opens="confirm" disabled={alone || !seat}
                    onOpen={() => ask({ title: t("play.pads.releaseTitle", { label }), message: t("play.pads.releaseMessage"), confirmLabel: t("play.pads.release"),
                        onConfirm: () => act(() => sessionSend({ type: "releaseslot", pad: entry.number })) })} />
            </Rows>
            {/* Ses boutons (#105, chantier 112), au-dessus de ses touches : la section de Réglages › Manettes. */}
            <PadButtonsSection id="pp-buttons" immediate pad={entry.gamepad} />
            {controllerName && (
                <>
                    <Section title={t("gamepads.connected.mappingTitle")} help={t("play.pads.mappingHelp", { controller })} sense="modify">
                        <KeyMappingRows editor={editor} device={device} controllerName={controllerName} />
                    </Section>
                    <DangerSection id="pp-reset" opens="confirm" label={t("gamepads.reset")} help={t("gamepads.resetHelp")} question={t("gamepads.resetConfirm")}
                        onConfirm={async () => {
                            editor.setMapping({});
                            const answer = await deleteKeyMapping(device.id, controllerName);
                            context.toast.open(answer.ok ? t("gamepads.resetDone") : answer.detail || t("gamepads.saveFailed"), { variant: answer.ok ? "success" : "error" });
                            answer.ok && editor.reload();
                        }} />
                </>
            )}
        </>
    );
}

// LE CLAVIER (#420) : un texte tapé dans le jeu lettre par lettre, puis Entrée ; le menu se ferme pour qu'on le voie arriver.
export function KeyboardPage() {
    const { t } = useTranslation();
    const { extra, act } = usePlayMenu();
    const [text, setText] = useState("");
    const send = () => act(() => extra.keyboard.typeText(text));

    return (
        <Form props={{ onSubmit: (event) => {
            event.preventDefault();
            text && send();
        } }}>
            <Rows>
                <TextRow id="pk-text" label={t("play.keyboard.text")} help={t("play.keyboard.help")} value={text} onChange={(value) => setText(value || "")}
                    props={{ id: "pk-text", autoCapitalize: "off", spellCheck: false }} />
            </Rows>
            <ButtonSection state={text ? t("submit.keyboardSend.ready") : t("submit.keyboardSend.idle")}>
                <FormButton id="pk-send" label={t("play.keyboard.send")} isReplaced={Boolean(text)} />
            </ButtonSection>
        </Form>
    );
}
