// Route : /desktop/network — LE RÉSEAU DE LA MACHINE (chantier 93, GameFlex OS) : le câble, le Wi-Fi et les réseaux à
// portée, en direct (useSystemEvents) ; un réseau s'ouvre sur sa page (network/Wifi.jsx) — son mot de passe, l'oublier.
import React from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { EmptyRow } from "../../bricks/EmptyRow.jsx";
import { InfoRow } from "../../bricks/InfoRow.jsx";
import { Loading } from "../../bricks/Loading.jsx";
import NavRow from "../../bricks/NavRow.jsx";
import { Note } from "../../bricks/Note.jsx";
import { Rows } from "../../bricks/Rows.jsx";
import { Section } from "../../bricks/Section.jsx";
import { SwitchRow } from "../../bricks/SwitchRow.jsx";
import { useFeedback } from "../../bricks/use-feedback.jsx";
import { call, DesktopPage, signalIcon, useSystemEvents } from "./Shared.jsx";

export default function Network() {
    const { t } = useTranslation();
    const feedback = useFeedback();
    const navigate = useNavigate();
    const [live, setLive] = useSystemEvents({ network: true });
    const network = live?.network;

    if (!network) {
        return <DesktopPage title={t("desktop.network")}><Section><Loading /></Section></DesktopPage>;
    }

    const valueOf = (item) => (network.connecting === item.ssid ? t("desktop.wifiConnecting") : item.active ? t("desktop.wifiConnected")
        : item.known ? t("desktop.wifiSaved") : t(item.secure ? "desktop.wifiSecured" : "desktop.wifiOpen"));

    return (
        <DesktopPage title={t("desktop.network")}>
            <Section title={t("desktop.cable")} help={t("desktop.cableHelp")} sense="info">
                <Rows>
                    <InfoRow icon="bi-ethernet" label={t("desktop.cable")} value={t(network.wired ? "desktop.cableConnected" : "desktop.cableDisconnected")} />
                </Rows>
            </Section>
            <Section title={t("desktop.wifi")} help={t("desktop.wifiHelp")} sense="modify">
                {network.wifiDevice ? (
                    <>
                        <Rows>
                            <SwitchRow id="dc-wifi" label={t("desktop.wifi")} checked={network.wifiOn} texts="enabled" onChange={async (on) => {
                                const answer = await call("/system/network/wifi", "PUT", { on });

                                if (answer.ok) {
                                    setLive((current) => ({ ...current, network: answer }));
                                } else {
                                    feedback.failed(t("settings.actionFailed"));
                                }
                            }} />
                        </Rows>
                        {network.error && <Note>{t("desktop.wifiFailed")}</Note>}
                    </>
                ) : <Rows><EmptyRow icon="bi-wifi-off" text={t("desktop.wifiAbsent")} /></Rows>}
            </Section>
            {network.wifiOn && (
                <Section title={t("desktop.wifiNetworks")} help={t("desktop.wifiNetworksHelp")} sense="play">
                    <Rows>
                        {network.networks.length ? network.networks.map((item) => (
                            <NavRow key={item.ssid} id={`dc-wifi-${item.ssid}`} icon={signalIcon(item.strength)} label={item.ssid} value={valueOf(item)}
                                checked={item.active} pending={network.connecting === item.ssid}
                                onOpen={() => navigate(`/desktop/network/${encodeURIComponent(item.ssid)}`)} />
                        )) : <EmptyRow icon="bi-wifi" text={t("desktop.wifiNone")} />}
                    </Rows>
                </Section>
            )}
        </DesktopPage>
    );
}
