// Route : /desktop/server — LE SERVEUR GAMEFLEX DE CE PC, sur l'AppImage hors de GameFlex OS (`#938` ; le porteur,
// 2026-12-10, pour l'AppImage : « 2 comme le téléphone ») : la page Serveur de l'APK (ConsolePanel.java, ServerPage), en
// trois sections (le porteur, le même jour : « détails, opération, report ») — ce qu'il est (son état, son adresse, ses
// ports, sa version), ce qu'on lui fait (Démarrer, Arrêter, Redémarrer, chacun confirmé), et signaler un problème (un
// nouveau ticket sur GitHub). Plus d'interrupteur : un serveur ne s'arrête pas d'un geste. SUR GAMEFLEX OS AUSSI (le
// porteur, 2026-12-10 : « la section serveur n'est pas comme celle de l'APK, il faut que ça reste cohérent »), mais sans
// Arrêter : il ne s'arrête pas du tout (console.go) ; Redémarrer, à la télé comme depuis le téléphone appairé.
import React from "react";
import { useTranslation } from "react-i18next";
import { InfoRow } from "../../bricks/InfoRow.jsx";
import NavRow from "../../bricks/NavRow.jsx";
import { Rows } from "../../bricks/Rows.jsx";
import { Section } from "../../bricks/Section.jsx";
import { useConfirm } from "../../bricks/use-confirm.jsx";
import { NEW_ISSUE_URL, openExternal } from "../../libs/links.js";
import { DesktopPage, useDesktopState } from "./Shared.jsx";

export default function Server() {
    const { t } = useTranslation();
    const { state, act } = useDesktopState();
    const confirm = useConfirm();
    const running = Boolean(state.running);
    // Un geste du serveur, confirmé avant d'être fait ; la réponse de la console est le nouvel état.
    const ask = (title, message, path, body) => confirm({ title, message, onConfirm: () => act(path, body) });

    return (
        <DesktopPage title={t("desktop.serverSwitch")} guides={[[state.kiosk ? "os" : "appimage"]]}>
            {/* L'ADRESSE, SERVEUR DÉMARRÉ SEULEMENT : arrêté, rien n'y répond (et le téléphone ne la connaît pas). */}
            <Section title={t("details")} help={t("desktop.serverDetailsHelp")} sense="info">
                <Rows>
                    <InfoRow icon="bi-power" label={t("desktop.serverState")} value={t(running ? "desktop.serverStarted" : "desktop.serverOff")}
                        pill={running ? "success" : "danger"} />
                    <InfoRow icon="bi-link-45deg" label={t("desktop.address")} value={running ? state.lanUrl || state.localUrl : null} />
                    <InfoRow icon="bi-ethernet" label={t("desktop.port")} value={String(state.port)} />
                    <InfoRow icon="bi-shield-lock" label={t("desktop.vpnPort")} value={String(state.vpnPort)} />
                    <InfoRow icon="bi-info-circle" label={t("desktop.version")} value={state.version} />
                </Rows>
            </Section>
            <Section title={t("desktop.serverOperations")} help={t(state.kiosk ? "desktop.serverOperationsHelpOs" : "desktop.serverOperationsHelp")} sense="modify">
                <Rows>
                    <NavRow id="dc-server-start" icon="bi-play-fill" label={t("desktop.serverStart")} help={t("desktop.serverStartHelp")} opens="confirm"
                        disabled={running} onOpen={() => ask(t("desktop.serverStart"), t("desktop.serverStartConfirm"), "/power", { on: true })} />
                    {!state.kiosk && (
                        <NavRow id="dc-server-stop" icon="bi-stop-fill" label={t("desktop.serverStop")} help={t("desktop.serverStopHelp")} opens="confirm"
                            disabled={!running} onOpen={() => ask(t("desktop.serverStop"), t("desktop.serverStopConfirm"), "/power", { on: false })} />
                    )}
                    <NavRow id="dc-restart" icon="bi-arrow-repeat" label={t("desktop.restart")} help={t("desktop.restartHelp")} opens="confirm"
                        disabled={!running} onOpen={() => ask(t("desktop.restart"), t("desktop.restartConfirm"), "/restart", {})} />
                </Rows>
            </Section>
            <Section title={t("desktop.serverReport")} help={t("desktop.serverReportHelp")} sense="optional">
                <Rows>
                    <NavRow id="dc-server-report" icon="bi-github" label={t("desktop.serverReportIssue")} help={t("desktop.serverReportIssueHelp")}
                        opens="link" onOpen={() => openExternal(NEW_ISSUE_URL)} />
                </Rows>
            </Section>
        </DesktopPage>
    );
}
