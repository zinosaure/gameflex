// Route : /setup/network — LE RÉSEAU DE LA MACHINE (chantier 93, GameFlex OS) : le câble, le Wi-Fi et les réseaux à
// portée, en direct (useSystemEvents) ; un réseau s'ouvre sur place (`?open=` ; BandRow, le porteur, 2026-12-29) : son signal, sa
// protection, s'y connecter — la page de son mot de passe (network/Wifi.jsx) quand il en a un que la machine ne connaît pas —, l'oublier.
import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { BandRow } from "../bricks/BandRow.jsx";
import { DangerRow } from "../bricks/DangerRow.jsx";
import { EmptyRow } from "../bricks/EmptyRow.jsx";
import { InfoRow } from "../bricks/InfoRow.jsx";
import { Loading } from "../bricks/Loading.jsx";
import NavRow from "../bricks/NavRow.jsx";
import { Note } from "../bricks/Note.jsx";
import { Rows } from "../bricks/Rows.jsx";
import { Section } from "../bricks/Section.jsx";
import { SwitchRow } from "../bricks/SwitchRow.jsx";
import { useAutoSave } from "../bricks/use-auto-save.js";
import { useOpenRow } from "../settings/SettingsPage.jsx";
import { call } from "./host.js";
import { SetupPage, useSystemEvents } from "./Shared.jsx";
import { toast } from "../shell/Toasts.jsx";

// ALLUMÉ OU ÉTEINT, au changement, après son décompte (`#1093`) : ce que la machine rend remplace ce qu'on montrait.
function WifiSwitch({ on, onChanged }) {
    const { t } = useTranslation();
    const auto = useAutoSave({
        saved: { on },
        onSave: async (next) => {
            const answer = await call("/system/network/wifi", "PUT", next);
            answer.ok && onChanged(answer);

            return answer.ok ? answer : { ok: false, detail: t("settings.actionFailed") };
        },
    });

    return <Rows auto><SwitchRow id="dc-wifi" label={t("setup.wifi")} checked={auto.values.on} onChange={(next) => auto.set({ on: next })} /></Rows>;
}

export default function Network() {
    const { t } = useTranslation();
    const navigate = useNavigate();
    const [live, setLive] = useSystemEvents({ network: true });
    const { row } = useOpenRow();
    const [joining, setJoining] = useState(null);
    const network = live?.network;

    if (!network) {
        return <SetupPage title={t("setup.network")}><Section><Loading /></Section></SetupPage>;
    }

    const valueOf = (item) => (network.connecting === item.ssid ? t("setup.wifiConnecting") : item.active ? t("setup.wifiConnected")
        : item.known ? t("setup.wifiSaved") : t(item.secure ? "setup.wifiSecured" : "setup.wifiOpen"));

    // L'échec d'un réseau sans mot de passe à taper se dit dans un toast rouge (le porteur, 2026-12-09 : « Oui un toast avec l'état »).
    const connect = async (item) => {
        if (item.secure && !item.known) {
            navigate(`/network/${encodeURIComponent(item.ssid)}`);

            return;
        }
        setJoining(item.ssid);
        const answer = await call("/system/network/connect", "POST", { ssid: item.ssid, password: "" });
        setJoining(null);

        if (!answer.ok) {
            toast(t("settings.actionFailed"), "danger");
        }
    };
    const forget = async (item) => {
        const answer = await call("/system/network/forget", "POST", { ssid: item.ssid });

        toast(answer.ok ? t("setup.wifiForgotten") : t("settings.actionFailed"), answer.ok ? "success" : "danger");
    };

    return (
        <SetupPage title={t("setup.network")}>
            <Section title={t("setup.cable")} help={t("setup.cableHelp")} sense="info">
                <Rows>
                    <InfoRow label={t("setup.cable")} value={t(network.wired ? "setup.cableConnected" : "setup.cableDisconnected")} />
                </Rows>
            </Section>
            <Section title={t("setup.wifi")} help={t("setup.wifiHelp")} sense="modify">
                {network.wifiDevice ? (
                    <>
                        <WifiSwitch on={Boolean(network.wifiOn)} onChanged={(answer) => setLive((current) => ({ ...current, network: answer }))} />
                        {network.error && <Note>{t("setup.wifiFailed")}</Note>}
                    </>
                ) : <Rows><EmptyRow icon="bi-wifi-off" text={t("setup.wifiAbsent")} /></Rows>}
            </Section>
            {network.wifiOn && (
                <Section title={t("setup.wifiNetworks")} help={t("setup.wifiNetworksHelp")} sense="play">
                    <Rows>
                        {network.networks.length ? network.networks.map((item) => (
                            <BandRow key={item.ssid} id={`dc-wifi-${item.ssid}`} label={item.ssid} value={valueOf(item)} checked={item.active} {...row(item.ssid)}>
                                <InfoRow label={t("setup.wifiSignal")} value={`${item.strength} %`} help={t(item.secure ? "setup.wifiSecured" : "setup.wifiOpen")} />
                                {!item.active && <NavRow id="dc-wifi-connect" label={t("setup.wifiConnect")}
                                    help={t(item.secure && !item.known ? "setup.wifiPasswordHelp" : "setup.wifiConnectHelp")}
                                    opens={item.secure && !item.known ? "page" : "action"} icon={item.secure && !item.known ? null : "bi-wifi"}
                                    pending={joining === item.ssid || network.connecting === item.ssid} onOpen={() => connect(item)} />}
                                {item.known && <DangerRow id="dc-wifi-forget" label={t("setup.wifiForget")} help={t("setup.wifiForgetHelp")} question={t("setup.wifiForgetConfirm")}
                                    confirmLabel={t("setup.forget")} onConfirm={() => forget(item)} />}
                            </BandRow>
                        )) : <EmptyRow icon="bi-wifi" text={t("setup.wifiNone")} />}
                    </Rows>
                </Section>
            )}
        </SetupPage>
    );
}
