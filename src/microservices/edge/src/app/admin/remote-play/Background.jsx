// Route : /admin/remote-play/<id>/background — son fond d'écran.
import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { useLocation, useParams } from "react-router-dom";
import { DangerSection } from "../../bricks/DangerSection.jsx";
import { InfoRow } from "../../bricks/InfoRow.jsx";
import { Loading } from "../../bricks/Loading.jsx";
import { Note } from "../../bricks/Note.jsx";
import { Rows } from "../../bricks/Rows.jsx";
import { Section } from "../../bricks/Section.jsx";
import { resetConsoleBackgroundSlot, searchConsoleBackgrounds, setConsoleBackground } from "../../libs/api.js";
import SettingsPage, { NotFound, openPath, useSettingsNavigation } from "../../settings/SettingsPage.jsx";
import { ImageSearch } from "../consoles/ImageSearch.jsx";
import { backgroundConsole, deviceName, forgetRemoteBackground, RemoteBackgroundImage, ROOT, useDevices, useRemoteBackground } from "../RemotePlay.jsx";
import { toast } from "../../shell/Toasts.jsx";

// /admin/remote-play/<id>/background : L'IMAGE DE FOND D'UNE CONSOLE — « L'image actuelle », puis la recherche chez
// les fournisseurs (comme un emplacement de l'apparence d'une console : une image choisie, la fenêtre, puis le serveur la
// récupère dans le premier emplacement), puis « Danger » : la remettre par défaut (le remplissage par défaut la refait
// à la prochaine visite). Une image prêtée par un serveur fédéré dit sa provenance dans « Détails », comme la page d'un
// emplacement de l'apparence d'une console (Consoles.jsx, SlotPage ; #748).
function BackgroundView({ device }) {
    const { t } = useTranslation();
    const { back } = useSettingsNavigation();
    const consoleId = backgroundConsole(device);
    const [epoch, setEpoch] = useState(0);
    const background = useRemoteBackground(device, epoch);
    const name = background?.name;
    const parent = openPath(ROOT, device.id);

    const reset = async () => {
        const answer = await resetConsoleBackgroundSlot(consoleId, 1);

        if (!answer.ok) {
            toast(answer.errorMessage || t("settings.actionFailed"), "danger");

            return;
        }
        forgetRemoteBackground(consoleId);
        toast(t("rp.backgroundResetDone"), "success");
        setEpoch((value) => value + 1);
    };

    return (
        <SettingsPage title={t("rp.background")} parent={parent} levels={{ [parent]: deviceName(device) }} guides={[["remotePlay"]]}>
            {name && (
                <Section title={t("appearance.current")} help={t("rp.backgroundHelp", { console: device.hostType })} sense="info">
                    <RemoteBackgroundImage consoleId={consoleId} name={name} server={background.server} />
                </Section>
            )}
            {name && background.server && (
                <Section title={t("details")} help={t("appearance.slotDetailsHelp")} sense="info">
                    <Rows>
                        <InfoRow label={t("game.origin")} value={background.serverName} />
                    </Rows>
                </Section>
            )}
            <Section title={t("appearance.searchTitle")} help={t("appearance.searchConsoleHelp")} sense="modify">
                <ImageSearch fit="cover" search={(query) => searchConsoleBackgrounds(consoleId, query)}
                    confirmOf={(image) => ({
                        title: t("rp.backgroundConfirmTitle"),
                        message: t("appearance.chosenConfirm", { game: image.game, source: t(`images.services.${image.source}`) }),
                        confirmLabel: t("appearance.replaceAction"),
                    })}
                    success={() => t("rp.backgroundSet")}
                    onChoose={async (image) => {
                        const answer = await setConsoleBackground(consoleId, 1, image);

                        if (answer.ok) {
                            forgetRemoteBackground(consoleId);
                            back(parent);
                        }

                        return answer;
                    }} />
            </Section>
            <DangerSection id="rp-background-reset" opens="confirm" label={t("rp.backgroundReset")} question={t("rp.backgroundResetConfirm")}
                confirmLabel={t("rp.backgroundResetAction")} onConfirm={reset} />
        </SettingsPage>
    );
}

// La console que la liste a passée le temps de relire la liste (un lien direct, un rechargement), puis celle de la liste.
export default function Background() {
    const { t } = useTranslation();
    const { deviceId } = useParams();
    const location = useLocation();
    const [devices] = useDevices();
    const passed = location.state?.device?.id === deviceId ? location.state.device : null;
    const device = Array.isArray(devices) ? devices.find((entry) => entry.id === deviceId) : passed;

    if (device) {
        return <BackgroundView device={device} />;
    }

    return (
        <SettingsPage title={t("rp.background")} parent={ROOT} guides={[["remotePlay"]]}>
            {devices === null ? <Section><Loading /></Section> : devices === false ? <Note>{t("remoteplay.loadFailed")}</Note> : <NotFound />}
        </SettingsPage>
    );
}
