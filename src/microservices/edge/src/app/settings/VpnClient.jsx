// Route : /settings/vpn-client
// LE CLIENT VPN DE CET APPAREIL (chantier 101, V4 ; le porteur, 2026-12-07 : « Il peut faire serveur et peut aussi être
// rajouté à un serveur vpn. Mais il pourra faire que un à la fois j'imagine. ») : GameFlex OS et l'AppImage joignent les
// serveurs rejoints en direct d'abord, et par le tunnel de chacun quand il ne répond pas (le kernel de l'appareil,
// mobileapp/kernel/vpn_client.go ; le montage par NetworkManager, cmd/desktop/vpn.go). L'application aussi (V5a), par
// le VPN d'Android (kernel/vpn_tunnel.go, GameFlexVpnService). Et l'application GameFlex FE (V5b), sans kernel : sa page
// fait le même travail, et sa coquille monte le tunnel (libs/client-vpn.js).
//
//   « Passer par le VPN des serveurs » : l'interrupteur, éteint par défaut, appliqué au changement (`#845`). L'allumer met
//                                       le VPN intégré de cet appareil sur Éteint : la note le dit avant.
//   « Serveurs rejoints »             : une ligne par serveur — Direct, Par le tunnel, Injoignable, Pas de VPN intégré,
//                                       Refusé —, et son adresse dans le tunnel. Grisée tant que l'interrupteur est éteint,
//                                       ou qu'Android n'a pas autorisé le VPN.
//
// Sans NetworkManager (une AppImage sur un autre Linux), l'interrupteur est grisé et sa note le dit : pas encore fait.
// Dans un navigateur (le FE sur l'iPhone, Vega, un PC ; V6), de même, et la note renvoie à l'application WireGuard de
// l'appareil, avec le QR ou le `.conf` que crée l'administrateur du serveur (Réglages › VPN › Ajouter un appareil).
// Sur Android, tant que le système n'a pas autorisé le VPN (ou qu'un autre VPN tient la place) : l'allumer ouvre sa
// fenêtre, et « Autoriser le VPN » la rouvre.
//
// L'ÉTAT EN DIRECT, SANS SONDAGE : lu en ouvrant la page, puis poussé par le kernel (le sujet `vpn-client`), ou par la page
// du FE, à chaque changement — un serveur essayé, le tunnel monté, un changement de réseau.

import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import { EmptyRow } from "../bricks/EmptyRow.jsx";
import { InfoRow } from "../bricks/InfoRow.jsx";
import { Loading } from "../bricks/Loading.jsx";
import NavRow from "../bricks/NavRow.jsx";
import { Note } from "../bricks/Note.jsx";
import { Rows } from "../bricks/Rows.jsx";
import { SaveSection } from "../bricks/SaveSection.jsx";
import { Section } from "../bricks/Section.jsx";
import { SwitchRow } from "../bricks/SwitchRow.jsx";
import { askDeviceVPNPermission, fetchDeviceVPN, saveDeviceVPN } from "../libs/api.js";
import { followDeviceVPN } from "../libs/kernel-channel.js";
import SettingsPage from "./SettingsPage.jsx";

// La couleur de chaque état d'un serveur.
const STATE_TONE = { checking: "secondary", direct: "success", tunnel: "info", unreachable: "danger", noVPN: "secondary", refused: "danger" };

// Ce que la plateforme ne sait pas faire : l'interrupteur est grisé.
const BLOCKING = ["unsupported", "noNetworkManager", "browser"];

// Route : /settings/vpn-client — le client VPN de cet appareil.
export default function VpnClient() {
    const { t } = useTranslation();
    const [view, setView] = useState(undefined);

    useEffect(() => {
        let live = true;

        fetchDeviceVPN().then((answer) => live && setView((current) => (current === undefined ? (answer.ok ? answer.data : null) : current)));
        const stop = followDeviceVPN((data) => setView(data));

        return () => {
            live = false;
            stop();
        };
    }, []);

    return (
        <SettingsPage title={t("settings.items.vpnClient.label")}>
            {view === undefined ? <Section><Loading /></Section> : view === null ? <Note>{t("vpnClient.loadFailed")}</Note> : <VpnClientView view={view} replace={setView} />}
        </SettingsPage>
    );
}

function VpnClientView({ view, replace }) {
    const { t } = useTranslation();
    const blocked = BLOCKING.includes(view.problem);

    return (
        <>
            <SaveSection id="vpn-client" title={t("vpnClient.title")} help={t("vpnClient.help")} saved={{ on: view.on }} disabled={blocked}
                success={(values) => t(values.on ? "vpnClient.turnedOn" : "vpnClient.turnedOff")}
                onSave={async (values) => {
                    const answer = await saveDeviceVPN(values.on);

                    if (answer.ok && answer.data) {
                        replace(answer.data);
                    }

                    return answer.ok ? answer : { ok: false, detail: t("settings.saveFailed") };
                }}>
                {(values, set) => (
                    <>
                        <SwitchRow id="vpn-client-on" label={t("vpnClient.use")} texts="enabled" help={t("vpnClient.useHelp")} checked={values.on && !blocked}
                            disabled={blocked} note={switchNote(view, values.on, t)} onChange={(on) => set({ on })} />
                        {values.on && view.problem === "vpnPermission" && <AllowRow />}
                    </>
                )}
            </SaveSection>
            <Section title={t("vpnClient.serversTitle")} help={t("vpnClient.serversHelp")} sense="modify" disabled={!view.on || blocked || view.problem === "vpnPermission"}>
                <Rows>
                    {view.servers.length === 0 ? <EmptyRow icon="bi-hdd-network" text={t("vpnClient.noServer")} /> : view.servers.map((server) => (
                        <InfoRow key={server.id} icon="bi-hdd-network" label={server.name}
                            value={view.on && server.state ? [t(`vpnClient.states.${server.state}`), server.state === "tunnel" ? server.address : null].filter(Boolean)
                                : t("vpnClient.states.off")}
                            pill={view.on ? STATE_TONE[server.state] || "secondary" : "secondary"} />
                    ))}
                </Rows>
            </Section>
        </>
    );
}

// « Autoriser le VPN » : la fenêtre d'Android, rouverte. Elle s'ouvre sur l'écran du téléphone ; l'application ailleurs,
// la ligne le dit. La réponse d'Android revient par le sujet `vpn-client`.
function AllowRow() {
    const { t } = useTranslation();
    const [pending, setPending] = useState(false);
    const [failed, setFailed] = useState(false);

    return (
        <NavRow id="vpn-client-allow" icon="bi-shield-exclamation" opens="action" blocked="warning" label={t("vpnClient.allow")}
            help={failed ? t("vpnClient.problems.noScreen") : t("vpnClient.allowHelp")} pending={pending}
            onOpen={async () => {
                setPending(true);
                const answer = await askDeviceVPNPermission();

                setPending(false);
                setFailed(!answer.ok);
            }} />
    );
}

// La note sous l'interrupteur : ce que la plateforme ne sait pas faire, un montage refusé, ou, éteint, que l'allumer
// éteindra le VPN intégré de cet appareil.
function switchNote(view, on, t) {
    if (view.problem) {
        return t(`vpnClient.problems.${view.problem}`, { defaultValue: t("vpnClient.problems.mountFailed") });
    }

    return !on && view.serverOn ? t("vpnClient.serverOnNote") : null;
}
