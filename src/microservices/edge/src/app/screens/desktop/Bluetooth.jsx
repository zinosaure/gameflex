// Route : /desktop/bluetooth — LES MANETTES BLUETOOTH (chantier 93, GameFlex OS ; le porteur : « toutes les manettes
// possibles ») : celles qui sont appairées, puis celles qu'une recherche trouve — elle tourne tant que la page est
// ouverte (useSystemEvents) ; en choisir une l'appaire. Aucune marque supposée : toute manette Bluetooth s'appaire, ses
// boutons se règlent dans Réglages › Manettes. Une manette appairée s'ouvre sur sa page (bluetooth/Device.jsx). Une
// manette trouvée sans nom se montre par son adresse (`#964`) ; « Recherche des manettes… » seulement quand BlueZ cherche.
import React from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { EmptyRow } from "../../bricks/EmptyRow.jsx";
import { Loading } from "../../bricks/Loading.jsx";
import NavRow from "../../bricks/NavRow.jsx";
import { Note } from "../../bricks/Note.jsx";
import { Rows } from "../../bricks/Rows.jsx";
import { Section } from "../../bricks/Section.jsx";
import { call, DesktopPage, useSystemEvents } from "./Shared.jsx";
import { toast } from "../../shell/Shell.jsx";

export const deviceIcon = (device) => (device.gamepad ? "bi-controller" : "bi-bluetooth");

export default function Bluetooth() {
    const { t } = useTranslation();
    const navigate = useNavigate();
    const [live, setLive] = useSystemEvents({ bluetooth: true });
    const bluetooth = live?.bluetooth;

    if (!bluetooth) {
        return <DesktopPage title={t("desktop.bluetooth")} guides={[["controllers"]]}><Section><Loading /></Section></DesktopPage>;
    }

    if (!bluetooth.available) {
        return (
            <DesktopPage title={t("desktop.bluetooth")} guides={[["controllers"]]}>
                <Section title={t("desktop.btPaired")} help={t("desktop.btPairedHelp")} sense="info">
                    <Rows><EmptyRow icon="bi-bluetooth" text={t("desktop.btAbsent")} /></Rows>
                </Section>
            </DesktopPage>
        );
    }

    const label = (device) => (device.unnamed ? t("desktop.btUnnamed", { address: device.address }) : device.name);
    const paired = bluetooth.devices.filter((device) => device.paired);
    const found = bluetooth.devices.filter((device) => !device.paired);
    const pair = async (device) => {
        const answer = await call("/system/bluetooth/pair", "POST", { address: device.address });

        if (answer.ok) {
            setLive((current) => ({ ...current, bluetooth: answer }));
        } else {
            toast(t(answer.code === "bluetooth_busy" ? "desktop.btBusy" : "settings.actionFailed"), "danger");
        }
    };

    return (
        <DesktopPage title={t("desktop.bluetooth")} guides={[["controllers"]]}>
            <Section title={t("desktop.btPaired")} help={t("desktop.btPairedHelp")} sense="info">
                <Rows>
                    {paired.length ? paired.map((device) => (
                        <NavRow key={device.address} id={`dc-bt-${device.address}`} icon={deviceIcon(device)} label={device.name}
                            value={t(device.connected ? "desktop.btConnected" : "desktop.btDisconnected")} checked={device.connected}
                            onOpen={() => navigate(`/desktop/bluetooth/${encodeURIComponent(device.address)}`)} />
                    )) : <EmptyRow icon="bi-controller" text={t("desktop.btNoPaired")} />}
                </Rows>
            </Section>
            <Section title={t("desktop.btPair")} help={t("desktop.btPairHelp")} sense="play">
                <Rows>
                    {found.length ? found.map((device) => (
                        <NavRow key={device.address} id={`dc-bt-${device.address}`} icon={deviceIcon(device)} label={label(device)}
                            value={bluetooth.pairing === device.address ? t("desktop.btPairing") : t("desktop.btPairAction")} opens="action"
                            pending={bluetooth.pairing === device.address} disabled={Boolean(bluetooth.pairing)} onOpen={() => pair(device)} />
                    )) : <EmptyRow icon="bi-search" text={t(bluetooth.discovering ? "desktop.btSearching" : "desktop.btNotSearching")} />}
                </Rows>
                {bluetooth.error && <Note>{t("desktop.btFailed")}</Note>}
            </Section>
        </DesktopPage>
    );
}
