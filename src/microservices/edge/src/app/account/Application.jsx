import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { totalGames } from "../libs/consoles.js";
import { can, useData } from "../libs/data.jsx";
import { setLanguage } from "../i18n.js";
import { setSoundsEnabled, soundsEnabled } from "../libs/sounds.js";
import { PushSection, usePush } from "./application/Push.jsx";
import SettingsPage, { usePageText } from "../settings/SettingsPage.jsx";
import { EmptyState } from "../bricks/EmptyState.jsx";
import { MultiSelectRow } from "../bricks/MultiSelectRow.jsx";
import { OrientationFailed } from "../bricks/OrientationFailed.jsx";
import { offersOrientation, OrientationRows, savedOrientation, saveOrientation } from "../bricks/OrientationRows.jsx";
import { setHalfScreenHeight, useScreenOrientation } from "../libs/screen-orientation.js";
import { SaveSection } from "../bricks/SaveSection.jsx";
import { Section } from "../bricks/Section.jsx";
import { SelectRow } from "../bricks/SelectRow.jsx";
import { SwitchRow } from "../bricks/SwitchRow.jsx";
import { counted } from "../libs/format.js";
import { fullscreenState, offersFullscreen, setKeptFullscreen, useKeptFullscreen } from "../libs/fullscreen.js";

// APPLICATION (Account.jsx en fait l'entrée) : une seule page. Les Manettes ont leur entrée
// (Gamepads.jsx), leur disposition sa page (Layout.jsx) ; les notifications de cet appareil viennent de Push.jsx.
// Ce qui manque encore dans une page le dit dans la page même ; aucun faux contrôle. En direction C
// (bricks/) : des groupes titrés, leurs lignes, le bouton d'un formulaire dans sa propre section (ButtonSection,
// `#844`), un geste seul en ligne.

// LES DISQUES INTERNES DONT CE COMPTE VOIT LES JEUX (chantier 88 ; le porteur, 2026-11-28 : « cacher les jeux de
// Gamebox et afficher que les jeux de la fédération pour tester ») : ceux branchés à cet hôte (data.jsx, `disks`), plusieurs à
// la fois. Les serveurs fédérés n'y sont plus (chantier 107) : chaque compte a sa liste FE, et un serveur
// dont il ne veut pas s'en retire. Décoché, ses jeux
// quittent les bibliothèques et leurs nombres (`shownDisks`, `shownHere`) ; enregistré sous le compte (hidden_disks.go).
function Disks() {
    const { t } = useTranslation();
    const { consoles, disks, hiddenDisks, setDiskShown } = useData();
    const saved = { shown: disks.map((disk) => disk.name).filter((name) => !hiddenDisks.has(name)) };
    const save = async ({ shown }) => {
        for (const { name } of disks) {
            if (shown.includes(name) !== saved.shown.includes(name)) {
                const answer = await setDiskShown(name, shown.includes(name));

                if (!answer.ok) {
                    return answer;
                }
            }
        }

        return { ok: true };
    };

    return disks.length ? (
        <SaveSection id="ap-disks" immediate title={t("settings.disksShownTitle")} help={t("settings.disksShownHelp")} saved={saved} onSave={save}>
            {({ shown }, set) => (
                <MultiSelectRow id="ap-disk" label={t("settings.disksShownLabel")} value={shown} onChange={(next) => set({ shown: next })}
                    options={disks.map((disk) => ({ value: disk.name, label: disk.name, help: counted(t, "games", totalGames(consoles, disk.consoles)) }))} />
            )}
        </SaveSection>
    ) : (
        <Section title={t("settings.disksShownTitle")} help={t("settings.disksShownHelp")} sense="modify">
            <EmptyState icon="bi-device-hdd" text={t("settings.disksShownNone")} />
        </Section>
    );
}

// L'ORIENTATION, POUR TOUT L'APPAREIL (#406, #410 ; chantier 52 P7) : les lignes de bricks/ (OrientationRows), les
// mêmes que dans le menu d'une partie (#758). Ce sont des lignes du groupe « Apparence » (le porteur, 2026-11-14 :
// « language et orientation doivent être dans la même section "appearance" »).

// /account/application (09-application des modèles) : en interrupteurs, ce qui s'allume et s'éteint — les sons, le
// plein écran, les consoles sans jeu, les notifications de cet appareil ; puis « Apparence » — la langue et
// l'orientation, dans le même groupe (le porteur, 2026-11-14) —, les disques dont on voit les jeux, et
// l'autorisation des notifications. Les Manettes n'y sont plus : une entrée des Réglages à elle (le porteur,
// 2026-11-13).
export function ApplicationPage() {
    const { t, i18n } = useTranslation();
    const page = usePageText("application");
    const { capabilities, showEmpty, setShowEmpty } = useData();
    const [sounds, setSounds] = useState(soundsEnabled);
    const [turnFailed, setTurnFailed] = useState(false);
    // LE PLEIN ÉCRAN, LE TEMPS DE L'ONGLET (`#1090`, libs/fullscreen.js) : l'interrupteur dit ce qui est, et s'éteint quand la
    // personne quitte le plein écran autrement.
    const fullscreen = useKeptFullscreen();
    const orientation = useScreenOrientation();
    const turnsTheApp = can(capabilities, "screenOrientation");
    const notifies = can(capabilities, "accounts") && can(capabilities, "pushNotifications");
    const push = usePush(notifies);
    const client = can(capabilities, "federationClient");

    return (
        <SettingsPage title={page.title} guides={[["controllers"], ["remoteAccess", "keep-it-safe"]]}>
            {/* LES TUILES DEVIENNENT DES INTERRUPTEURS (le porteur, 2026-11-25 : « dans settings/application, enlève les tuiles
                pour les mettre en skeletonSwitch dans une section ») : les sons, le plein écran (dans un navigateur :
                l'application Android l'occupe déjà, l'hôte le dit), les consoles sans jeu (gardé dans ce navigateur,
                data.jsx), les notifications de cet appareil (bloquées par le navigateur : désactivé).
                AU CHANGEMENT (`#845`) : un interrupteur, un sélecteur s'enregistre de lui-même, et répond dans un toast
                (SaveSection). TOUT DE SUITE, SANS DÉCOMPTE (`#1093`, `immediate`) : ces préférences se voient et s'entendent, et
                le plein écran et l'orientation ne s'accordent qu'au geste. */}
            <SaveSection id="ap-prefs" immediate title={t("settings.prefsTitle")} help={t("settings.prefsHelp")} saved={{ sounds, fullscreen, showEmpty, push: push.device === true }}
                onSave={async (values) => {
                    if (values.fullscreen !== fullscreen) {
                        await setKeptFullscreen(values.fullscreen);
                    }
                    setSoundsEnabled(values.sounds);
                    setSounds(values.sounds);
                    setShowEmpty(values.showEmpty);

                    return values.push !== (push.device === true) ? push.toggle(values.push) : { ok: true };
                }}>
                {(values, set) => (
                    <>
                        <SwitchRow id="ap-sounds" label={t("settings.items.sounds.label")} help={t("settings.soundsHelp")} checked={values.sounds}
                            onChange={(on) => set({ sounds: on })} />
                        {can(capabilities, "fullscreen") && <SwitchRow id="ap-fullscreen" label={t("settings.items.fullscreen.label")} help={t("settings.fullscreenHelp")}
                            note={offersFullscreen() ? null : t(`play.fullscreen.${fullscreenState()}`)} checked={offersFullscreen() && values.fullscreen}
                            disabled={!offersFullscreen()} onChange={(on) => set({ fullscreen: on })} />}
                        <SwitchRow id="ap-show-empty" label={t("settings.showEmpty")} help={t("settings.showEmptyHelp")} checked={values.showEmpty} onChange={(on) => set({ showEmpty: on })} />
                        {notifies && push.device !== null && <SwitchRow id="ap-push" label={t("settings.items.push.label")}
                            help={t("settings.items.push.help")} note={push.blocked ? t(push.secure ? "settings.pushBlocked" : "push.insecure", { origin: location.origin }) : null}
                            checked={values.push} disabled={push.blocked} onChange={(on) => set({ push: on })} />}
                    </>
                )}
            </SaveSection>
            <SaveSection id="ap-appearance" immediate title={t("settings.screenTitle")} help={t("settings.screenHelp")} saved={{ language: i18n.language, ...savedOrientation(orientation) }}
                after={turnFailed && <OrientationFailed turnsTheApp={turnsTheApp} />}
                onSave={async (values) => {
                    setLanguage(values.language);

                    if (values.orientation !== orientation) {
                        setTurnFailed(!(await saveOrientation(values, turnsTheApp)).applied);
                    } else if (orientation === "portrait-half") {
                        setHalfScreenHeight(values.height);
                    }

                    return { ok: true };
                }}>
                {(values, set) => (
                    <>
                        <SelectRow id="ap-language" label={t("settings.items.language.label")} help={t("settings.items.language.help")} value={values.language}
                            onChange={(language) => set({ language })} options={["fr", "en"].map((language) => ({ value: language, label: t(`settings.languages.${language}`) }))} />
                        {offersOrientation(turnsTheApp) && <OrientationRows idPrefix="ap" turnsTheApp={turnsTheApp} value={values} onChange={set} />}
                    </>
                )}
            </SaveSection>
            {/* AU CLIENT DE LA FÉDÉRATION (chantier 100, B3.7), pas de disques : l'appareil n'en a pas. */}
            {!client && <Disks />}
            {notifies && <PushSection push={push} />}
        </SettingsPage>
    );
}
