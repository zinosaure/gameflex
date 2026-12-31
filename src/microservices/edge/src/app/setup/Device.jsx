// Route : /setup/device — CET APPAREIL (le porteur, 2026-11-16 : « dans cette page on verra les infos du téléphone et ça nous diras si le GPU peut émuler ou
// non ») : ce qu'il a, puis s'il fait tourner les consoles récentes, et pourquoi. Lu à l'ouverture (`/device`) : `{model, system, processor, memory, gpu,
// recent, driver}` ; `recent`, `ready` ou ce qui l'empêche (`gpu`, `arm`) ; `driver`, le pilote Vulkan d'un téléphone (`ready`, `later`, `software`).
import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { InfoRow } from "../bricks/InfoRow.jsx";
import { Loading } from "../bricks/Loading.jsx";
import { Rows } from "../bricks/Rows.jsx";
import { Section } from "../bricks/Section.jsx";
import { TextSection } from "../bricks/TextSection.jsx";
import { formatSize } from "../libs/format.js";
import { call } from "./host.js";
import { deviceGuide, SetupPage, useSetup } from "./Shared.jsx";

export default function Device() {
    const { t } = useTranslation();
    const { state } = useSetup();
    const [device, setDevice] = useState(null);

    useEffect(() => {
        call("/device").then((answer) => setDevice(answer.ok ? answer : {}));
    }, []);

    if (!device) {
        return <SetupPage title={t("setup.device")}><Section><Loading /></Section></SetupPage>;
    }
    const { model, system, processor, memory, gpu, recent, driver } = device;
    const able = recent === "ready";

    return (
        <SetupPage title={t("setup.device")} guides={[[deviceGuide(state), state.client ? "which-devices" : "what-you-need"]]}>
            <Section title={t("details")} help={t("setup.deviceHelp")} sense="info">
                <Rows>
                    <InfoRow label={t("setup.deviceModel")} value={model || (state.client ? "" : state.device)} />
                    <InfoRow label={t("setup.deviceSystem")} value={system} />
                    <InfoRow label={t("setup.deviceProcessor")} value={processor && [processor.name, t("resources.threads", { count: processor.threads }), processor.architecture].filter(Boolean)} />
                    <InfoRow label={t("setup.deviceMemory")} value={formatSize(memory)} />
                    <InfoRow label={t("setup.deviceGpu")} value={gpu || t("setup.deviceUnknown")} />
                </Rows>
            </Section>
            {recent && (
                <>
                    <Section title={t("setup.recent")} help={t("setup.recentHelp")} sense="info">
                        <Rows>
                            <InfoRow label={t("setup.recentVerdict")} value={t(able ? "setup.recentReady" : "setup.recentNo")} state={able ? "success" : "warning"} />
                            {driver && <InfoRow label={t("setup.driver")} value={t(`setup.drivers.${driver}`)} />}
                        </Rows>
                    </Section>
                    <TextSection title={t("setup.goodToKnow")} icon="bi-info-circle" help={t("setup.recentWhyHelp")}
                        items={[{ key: "dc-why", title: t("setup.recentWhy"), text: t(`setup.recentReasons.${recent}`) }]} />
                </>
            )}
        </SetupPage>
    );
}
