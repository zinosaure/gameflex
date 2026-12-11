// Route : /desktop/bluetooth/:address — UNE MANETTE APPAIRÉE : son nom (le changer : Name.jsx), son état, l'oublier
// (« Danger » : il faudra l'appairer à nouveau).
import React from "react";
import { useTranslation } from "react-i18next";
import { useNavigate, useParams } from "react-router-dom";
import { DangerSection } from "../../../bricks/DangerSection.jsx";
import { EmptyRow } from "../../../bricks/EmptyRow.jsx";
import { InfoRow } from "../../../bricks/InfoRow.jsx";
import { Loading } from "../../../bricks/Loading.jsx";
import NavRow from "../../../bricks/NavRow.jsx";
import { Rows } from "../../../bricks/Rows.jsx";
import { Section } from "../../../bricks/Section.jsx";
import { deviceIcon } from "../Bluetooth.jsx";
import { call, DesktopPage, useSystemEvents } from "../Shared.jsx";
import { toast } from "../../../shell/Shell.jsx";

export default function Device() {
    const { t } = useTranslation();
    const navigate = useNavigate();
    const address = decodeURIComponent(useParams().address || "");
    const [live] = useSystemEvents({ bluetooth: true });
    const device = live?.bluetooth?.devices.find((candidate) => candidate.address === address && candidate.paired);

    if (!live?.bluetooth) {
        return <DesktopPage title={t("desktop.bluetooth")} parent="/desktop/bluetooth"><Section><Loading /></Section></DesktopPage>;
    }

    if (!device) {
        return (
            <DesktopPage title={t("desktop.bluetooth")} parent="/desktop/bluetooth">
                <Section title={t("desktop.details")} help={t("desktop.btDetailsHelp")} sense="info"><EmptyRow icon="bi-controller" text={t("desktop.btGone")} /></Section>
            </DesktopPage>
        );
    }

    return (
        <DesktopPage title={device.name} parent="/desktop/bluetooth" guides={[["controllers"]]}>
            <Section title={t("desktop.details")} help={t("desktop.btDetailsHelp")} sense="info">
                <Rows>
                    <NavRow id="dc-bt-name" icon="bi-pencil" label={t("desktop.btName")} value={device.name}
                        onOpen={() => navigate(`/desktop/bluetooth/${encodeURIComponent(address)}/name`)} />
                    <InfoRow icon={deviceIcon(device)} label={t("desktop.btState")} value={t(device.connected ? "desktop.btConnected" : "desktop.btDisconnected")} />
                    <InfoRow icon="bi-upc" label={t("desktop.address")} value={device.address} />
                </Rows>
            </Section>
            <DangerSection id="dc-bt-forget" label={t("desktop.btForget")} help={t("desktop.btForgetHelp")} question={t("desktop.btForgetConfirm")}
                confirmLabel={t("desktop.forget")} onConfirm={async () => {
                    const answer = await call("/system/bluetooth/forget", "POST", { address });

                    toast(answer.ok ? t("desktop.btForgotten") : t("settings.actionFailed"), answer.ok ? "success" : "danger");
                    if (answer.ok) {
                        navigate("/desktop/bluetooth");
                    }
                }} />
        </DesktopPage>
    );
}
