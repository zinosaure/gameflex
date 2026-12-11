// Route : /settings/update — LA MISE À JOUR DE GAMEFLEX FE (chantier 100, B4.5 ; le porteur, 2026-12-07 : « S'installer
// elle-même »), dans la coquille Android seulement. La page de la console PC (screens/desktop/Update.jsx), sa source la
// coquille (ClientUpdate, par le pont `GameFlexFE`) : la version installée ; chercher, puis — plus récente — l'installer,
// sa progression sur la ligne ; Android demande ensuite de confirmer, et la nouvelle version remplace celle-ci. Tant que
// la coquille n'a pas dit sa version, la ligne reste éteinte. Hors de la coquille, l'entrée est cachée et la page avec.
import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { listenShell, tellShell } from "../libs/client.js";
import { formatSize } from "../libs/format.js";
import SettingsPage, { usePageText } from "./SettingsPage.jsx";
import { InfoRow } from "../bricks/InfoRow.jsx";
import NavRow from "../bricks/NavRow.jsx";
import { Rows } from "../bricks/Rows.jsx";
import { Section } from "../bricks/Section.jsx";

// Une version et sa date de build : les APK de la dev partagent leur numéro, la date les départage (comme l'APK du
// téléphone, BUILT_AT).
const versionText = (version, builtAt) => (builtAt ? `${version} · ${builtAt.slice(0, 10)} ${builtAt.slice(11, 16)} UTC` : version);

export default function Update() {
    const { t } = useTranslation();
    const page = usePageText("update");
    const [current, setCurrent] = useState(null);
    const [check, setCheck] = useState(null);
    const [busy, setBusy] = useState(false);
    const [progress, setProgress] = useState(null);
    const [note, setNote] = useState(null);

    useEffect(() => {
        const stop = listenShell("update", (message) => {
            switch (message.step) {
            case "current":
                setCurrent(message);
                break;
            case "offer":
                setBusy(false);
                setCheck(message);
                setNote(message.newer ? t("desktop.updateAvailable", { version: versionText(message.version, message.builtAt), size: formatSize(message.size) })
                    : t("desktop.updateLatest"));
                break;
            case "progress":
                setProgress(message.total ? Math.min(100, Math.round((message.received / message.total) * 100)) : -1);
                setNote(message.total ? t("desktop.updateDownloadingOf", { received: formatSize(message.received), total: formatSize(message.total) })
                    : t("desktop.updateDownloading", { received: formatSize(message.received) }));
                break;
            case "requested":
                setProgress(null);
                setBusy(false);
                setNote(t("clientUpdate.requested"));
                break;
            case "failed":
                setProgress(null);
                setBusy(false);
                setNote(t("desktop.updateFailed", { detail: message.detail }));
                break;
            default:
                break;
            }
        });

        tellShell("update.version");

        return stop;
    }, [t]);

    const search = () => {
        setBusy(true);
        setNote(t("desktop.updateSearching"));
        tellShell("update.check");
    };

    const install = () => {
        setBusy(true);
        setProgress(-1);
        tellShell("update.install");
    };

    const offered = check?.newer;

    return (
        <SettingsPage title={page.title}>
            <Section title={t("desktop.thisApp")} help={t("clientUpdate.thisAppHelp")} sense="info">
                <Rows>
                    <InfoRow icon="bi-tag" label={t("desktop.version")} value={current ? versionText(current.version, current.builtAt) : "—"} />
                </Rows>
            </Section>
            <Section title={t("desktop.update")} help={t("desktop.updateSectionHelp")} sense="play">
                <Rows>
                    <NavRow id="fe-update-action" icon={offered ? "bi-download" : "bi-cloud-arrow-down"}
                        label={offered ? t("desktop.updateInstall", { version: versionText(check.version, check.builtAt) }) : t("desktop.updateCheck")} help={note}
                        opens="action" pending={busy && progress === null} progress={progress} disabled={!current} onOpen={offered ? install : search} />
                </Rows>
            </Section>
        </SettingsPage>
    );
}
