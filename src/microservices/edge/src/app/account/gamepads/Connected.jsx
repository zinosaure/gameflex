// Route : /account/gamepads/connected — les manettes connectées à cet appareil.
import React, { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ActionButton } from "../../bricks/ActionButton.jsx";
import { GuideSection } from "../../bricks/GuideSection.jsx";
import { Listing } from "../../bricks/Listing.jsx";
import NavRow from "../../bricks/NavRow.jsx";
import { Section } from "../../bricks/Section.jsx";
import { getPadPreferences, setPadNames } from "../../engine/libs/gamepad-preferences.js";
import { useDevicePads } from "../../engine/libs/gamepad-presence.js";
import { capabilities } from "../../libs/capabilities.js";
import { fact } from "../../libs/format.js";
import { suspendPads } from "../../libs/input.js";
import { watchPadPresses } from "../../libs/key-mapping.js";
import SettingsPage, { useSettingsNavigation } from "../../settings/SettingsPage.jsx";
import { toast } from "../../shell/Toasts.jsx";

export const CONNECTED = "/account/gamepads/connected";

// L'état d'une manette, en un mot : son numéro (« Pad 2 »), ou désactivée.
export const padState = (entry, t) => (entry.enabled ? t("play.pads.pad", { number: entry.number }) : t("play.pads.off"));

// LES MANETTES CONNECTÉES (chantier 84 ; le porteur, 2026-11-26 : « une nouvelle page qui liste les manettes connectées
// pour après faire l'activation ou désactivation, le mapping et aussi changer l'index ») : une ligne par manette branchée
// sur cet appareil, son nom et son numéro ; elle ouvre sa page. Les manettes activées prennent les sièges d'une partie
// dans l'ordre de leurs numéros ; une désactivée n'en prend jamais.
export default function ConnectedPads() {
    const { t } = useTranslation();
    const { open } = useSettingsNavigation();
    const pads = useDevicePads();

    return (
        <SettingsPage title={t("gamepads.connected.title")} parent="/account/gamepads">
            <Section title={t("gamepads.connected.title")} help={t("gamepads.connected.help")} sense="modify">
                <Listing items={pads} empty={t("play.pads.none")}
                    render={(entry) => (
                        <NavRow key={entry.key} id={`gp-pad-${entry.index}`} label={entry.name}
                            help={fact(t("facts.state"), padState(entry, t))}
                            onOpen={() => open(`${CONNECTED}/${encodeURIComponent(entry.key)}`, `gp-pad-${entry.index}`)} />
                    )} />
            </Section>
            {capabilities().controllerNames && <IdentifyPad />}
            <GuideSection guides={[["controllers", "a-real-controller"]]} />
        </SettingsPage>
    );
}

// RECONNAÎTRE UNE MANETTE D'UN GESTE (`#949`, issue #133 ; le porteur, 2026-12-24, réponse (a) : deux Pro Controller
// portent le même nom dans le navigateur, qui ne dit pas de quel appareil Bluetooth il s'agit). Sur la machine qui lit ses
// manettes Bluetooth (GameFlex OS, l'AppImage) : la ligne écoute ; la machine lit quelle manette Bluetooth appuie sur un
// bouton, la page quelle manette du navigateur ; les deux reliées, la manette prend son nom de Bluetooth
// (engine/libs/gamepad-presence.js). La navigation à la manette se suspend le temps de l'écoute, comme pour une touche :
// le bouton pressé ne valide ni ne revient. La réponse arrive parfois avant que le navigateur n'ait relu la manette
// (`SEEN_LATE`) ; un appui plus ancien que `SEEN_BEFORE` est celui d'une autre.
const IDENTIFY = "/api/v1/device/controllers/identify";
const SEEN_LATE = 250;
const SEEN_BEFORE = 1500;
const IDENTIFY_REFUSALS = { controller_none: "gamepads.connected.identifyNone", controller_timeout: "gamepads.connected.identifyTimeout",
    controller_unreadable: "gamepads.connected.identifyUnreadable" };

function IdentifyPad() {
    const { t } = useTranslation();
    const [listening, setListening] = useState(false);
    const stopping = useRef(null);

    useEffect(() => () => stopping.current?.(), []);

    const identify = async () => {
        if (stopping.current) {
            return;
        }
        const presses = watchPadPresses();
        stopping.current = () => {
            presses.stop();
            suspendPads(false);
            stopping.current = null;
        };
        suspendPads(true);
        setListening(true);
        let answer = null;

        try {
            answer = await (await fetch(IDENTIFY, { method: "POST" })).json();
        } catch {
            answer = null;
        }
        const answered = performance.now();
        await new Promise((resolve) => setTimeout(resolve, SEEN_LATE));

        if (!stopping.current) {
            return;
        }
        const press = presses.presses().filter((one) => one.at >= answered - SEEN_BEFORE).pop();
        stopping.current();
        setListening(false);

        if (!answer?.success) {
            toast(t(IDENTIFY_REFUSALS[answer?.errorCode] || "settings.actionFailed"), "danger");
        } else if (!press) {
            toast(t("gamepads.connected.identifyUnseen"), "danger");
        } else {
            const { connection, name } = answer.data;
            const others = getPadPreferences().padNames.filter((link) => link.index !== press.index && link.connection !== connection);
            setPadNames([...others, { index: press.index, id: press.id, connection, name }]);
            toast(t("gamepads.connected.identified", { name }), "success");
        }
    };

    return (
        <Section title={t("gamepads.connected.namesTitle")} help={t("gamepads.connected.namesHelp")} sense="modify">
            <ActionButton id="gp-identify" label={t("gamepads.connected.identify")} pending={listening}
                note={t(listening ? "gamepads.connected.identifyListening" : "gamepads.connected.identifyHelp")} onClick={identify} />
        </Section>
    );
}
