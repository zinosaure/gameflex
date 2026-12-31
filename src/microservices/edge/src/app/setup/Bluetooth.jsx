// Route : /setup/bluetooth — LES MANETTES BLUETOOTH (chantier 93, GameFlex OS ; le porteur : « toutes les manettes
// possibles ») : celles qui sont appairées, puis celles qu'une recherche trouve — elle tourne tant que la page est
// ouverte (useSystemEvents) ; en choisir une l'appaire. Aucune marque supposée : toute manette Bluetooth s'appaire, ses
// boutons se règlent dans Réglages › Manettes. Une manette appairée s'ouvre sur place (`?open=` ; BandRow, le porteur, 2026-12-29) : son nom
// (le changer : bluetooth/Name.jsx), son adresse, l'oublier — il faudra l'appairer à nouveau. Une
// manette trouvée sans nom se montre par son adresse (`#964`) ; « Recherche des manettes… » seulement quand BlueZ cherche.
import React from "react";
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
import { useOpenRow } from "../settings/SettingsPage.jsx";
import { call } from "./host.js";
import { SetupPage, useSystemEvents } from "./Shared.jsx";
import { toast } from "../shell/Toasts.jsx";

export default function Bluetooth() {
    const { t } = useTranslation();
    const navigate = useNavigate();
    const [live, setLive] = useSystemEvents({ bluetooth: true });
    const { row, close } = useOpenRow();
    const bluetooth = live?.bluetooth;

    if (!bluetooth) {
        return <SetupPage title={t("setup.bluetooth")} guides={[["controllers"]]}><Section><Loading /></Section></SetupPage>;
    }

    if (!bluetooth.available) {
        return (
            <SetupPage title={t("setup.bluetooth")} guides={[["controllers"]]}>
                <Section title={t("setup.btPaired")} help={t("setup.btPairedHelp")} sense="info">
                    <Rows><EmptyRow icon="bi-bluetooth" text={t("setup.btAbsent")} /></Rows>
                </Section>
            </SetupPage>
        );
    }

    const label = (device) => (device.unnamed ? t("setup.btUnnamed", { address: device.address }) : device.name);
    const paired = bluetooth.devices.filter((device) => device.paired);
    const found = bluetooth.devices.filter((device) => !device.paired);
    const pair = async (device) => {
        const answer = await call("/system/bluetooth/pair", "POST", { address: device.address });

        if (answer.ok) {
            setLive((current) => ({ ...current, bluetooth: answer }));
        } else {
            toast(t(answer.code === "bluetooth_busy" ? "setup.btBusy" : "settings.actionFailed"), "danger");
        }
    };

    const forget = async ({ address }) => {
        const answer = await call("/system/bluetooth/forget", "POST", { address });

        toast(answer.ok ? t("setup.btForgotten") : t("settings.actionFailed"), answer.ok ? "success" : "danger");
        if (answer.ok) {
            close();
        }
    };

    return (
        <SetupPage title={t("setup.bluetooth")} guides={[["controllers"]]}>
            <Section title={t("setup.btPaired")} help={t("setup.btPairedHelp")} sense="info">
                <Rows>
                    {paired.length ? paired.map((device) => (
                        <BandRow key={device.address} id={`dc-bt-${device.address}`} label={device.name}
                            value={t(device.connected ? "setup.btConnected" : "setup.btDisconnected")} checked={device.connected} {...row(device.address)}>
                            <InfoRow label={t("setup.address")} value={device.address} />
                            <NavRow id="dc-bt-name" label={t("setup.btName")} help={device.name} onOpen={() => navigate(`/bluetooth/${encodeURIComponent(device.address)}/name`)} />
                            <DangerRow id="dc-bt-forget" label={t("setup.btForget")} help={t("setup.btForgetHelp")} question={t("setup.btForgetConfirm")} confirmLabel={t("setup.forget")}
                                onConfirm={() => forget(device)} />
                        </BandRow>
                    )) : <EmptyRow icon="bi-controller" text={t("setup.btNoPaired")} />}
                </Rows>
            </Section>
            <Section title={t("setup.btPair")} help={t("setup.btPairHelp")} sense="play">
                <Rows>
                    {found.length ? found.map((device) => (
                        <NavRow key={device.address} id={`dc-bt-${device.address}`} label={label(device)}
                            value={bluetooth.pairing === device.address ? t("setup.btPairing") : null} opens="action" icon="bi-bluetooth"
                            pending={bluetooth.pairing === device.address} disabled={Boolean(bluetooth.pairing)} onOpen={() => pair(device)} />
                    )) : <EmptyRow icon="bi-search" text={t(bluetooth.discovering ? "setup.btSearching" : "setup.btNotSearching")} />}
                </Rows>
                {bluetooth.error && <Note>{t("setup.btFailed")}</Note>}
            </Section>
        </SetupPage>
    );
}
