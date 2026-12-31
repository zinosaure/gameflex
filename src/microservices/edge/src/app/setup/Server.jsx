// Route : /setup/server — LE SERVEUR GAMEFLEX DE CETTE MACHINE (`#938`), en trois sections (le porteur, 2026-12-10 : « détails, opération, report ») — ce qu'il
// est (son état, son adresse, ses ports, sa version), ce qu'on lui fait (Démarrer, Arrêter, Redémarrer, chacun confirmé), et signaler un problème (un nouveau
// ticket sur GitHub). Plus d'interrupteur : un serveur ne s'arrête pas d'un geste. SUR GAMEFLEX OS, sans Arrêter : il ne s'arrête pas du tout
// (cmd/desktop/console.go) ; Redémarrer, à la télé comme depuis le téléphone appairé.
import React from "react";
import { useTranslation } from "react-i18next";
import { InfoRow } from "../bricks/InfoRow.jsx";
import NavRow from "../bricks/NavRow.jsx";
import { Rows } from "../bricks/Rows.jsx";
import { Section } from "../bricks/Section.jsx";
import { useConfirm } from "../bricks/use-confirm.jsx";
import { NEW_ISSUE_URL, openExternal } from "../libs/links.js";
import { deviceGuide, serverStatus, SetupPage, useSetup } from "./Shared.jsx";

export default function Server() {
    const { t } = useTranslation();
    const { state, act } = useSetup();
    const confirm = useConfirm();
    const running = Boolean(state.running);
    const [status, tone] = serverStatus(state);
    // Un geste du serveur, confirmé avant d'être fait ; la réponse de la console est le nouvel état.
    const ask = (title, message, path, body) => confirm({ title, message, onConfirm: () => act(path, body) });

    return (
        <SetupPage title={t("setup.serverSwitch")} guides={[[deviceGuide(state)]]}>
            {/* L'ADRESSE, SERVEUR DÉMARRÉ SEULEMENT : arrêté, rien n'y répond (et le téléphone ne la connaît pas). */}
            <Section title={t("details")} help={t("setup.serverDetailsHelp")} sense="info">
                <Rows>
                    <InfoRow label={t("setup.serverState")} value={t(status)} state={tone} />
                    <InfoRow label={t("setup.address")} value={running ? state.lanUrl || state.localUrl : null} />
                    <InfoRow label={t("setup.port")} value={String(state.port)} />
                    <InfoRow label={t("setup.vpnPort")} value={String(state.vpnPort)} />
                    <InfoRow label={t("setup.version")} value={state.version} />
                </Rows>
            </Section>
            <Section title={t("setup.serverOperations")} help={t(state.kiosk ? "setup.serverOperationsHelpOs" : "setup.serverOperationsHelp")} sense="modify">
                <Rows>
                    <NavRow id="dc-server-start" label={t("setup.serverStart")} help={t("setup.serverStartHelp")} opens="confirm"
                        disabled={running || Boolean(state.starting)} onOpen={() => ask(t("setup.serverStart"), t("setup.serverStartConfirm"), "/power", { on: true })} />
                    {!state.kiosk && (
                        <NavRow id="dc-server-stop" label={t("setup.serverStop")} help={t("setup.serverStopHelp")} opens="confirm"
                            disabled={!running} onOpen={() => ask(t("setup.serverStop"), t("setup.serverStopConfirm"), "/power", { on: false })} />
                    )}
                    <NavRow id="dc-restart" label={t("setup.restart")} help={t("setup.restartHelp")} opens="confirm"
                        disabled={!running} onOpen={() => ask(t("setup.restart"), t("setup.restartConfirm"), "/restart", {})} />
                </Rows>
            </Section>
            <Section title={t("setup.serverReport")} help={t("setup.serverReportHelp")} sense="optional">
                <Rows>
                    <NavRow id="dc-server-report" label={t("setup.serverReportIssue")} help={t("setup.serverReportIssueHelp")}
                        opens="link" onOpen={() => openExternal(NEW_ISSUE_URL)} />
                </Rows>
            </Section>
        </SetupPage>
    );
}
