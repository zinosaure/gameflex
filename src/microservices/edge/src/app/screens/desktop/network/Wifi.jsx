// Route : /desktop/network/:ssid — UN RÉSEAU WI-FI : s'y connecter (avec son mot de passe quand il en a un et que la
// machine ne le connaît pas encore), l'oublier (« Danger »). La connexion se suit sur la page du réseau.
import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate, useParams } from "react-router-dom";
import { DangerSection } from "../../../bricks/DangerSection.jsx";
import { EmptyRow } from "../../../bricks/EmptyRow.jsx";
import { InfoRow } from "../../../bricks/InfoRow.jsx";
import { Loading } from "../../../bricks/Loading.jsx";
import NavRow from "../../../bricks/NavRow.jsx";
import { Rows } from "../../../bricks/Rows.jsx";
import { Section } from "../../../bricks/Section.jsx";
import { ButtonSection, useFormReply } from "../../../bricks/ButtonSection.jsx";
import { TextRow } from "../../../bricks/TextRow.jsx";
import { Form, formContext, FormButton } from "../../../ui/Forms.jsx";
import { call, DesktopPage, signalIcon, useSystemEvents } from "../Shared.jsx";
import { toast } from "../../../shell/Shell.jsx";

export default function Wifi() {
    const { t } = useTranslation();
    const navigate = useNavigate();
    const ssid = decodeURIComponent(useParams().ssid || "");
    const [live] = useSystemEvents({ network: true });
    const [values, setValues] = useState({ password: "" });
    const form = formContext(values, setValues);
    const [pending, setPending] = useState(false);
    const reply = useFormReply(values);
    const network = live?.network;
    const item = network?.networks.find((candidate) => candidate.ssid === ssid);

    if (!network) {
        return <DesktopPage title={ssid} parent="/desktop/network"><Section><Loading /></Section></DesktopPage>;
    }

    if (!item) {
        return (
            <DesktopPage title={ssid} parent="/desktop/network">
                <Section title={t("desktop.details")} help={t("desktop.wifiDetailsHelp")} sense="info"><EmptyRow icon="bi-wifi-off" text={t("desktop.wifiGone")} /></Section>
            </DesktopPage>
        );
    }

    // L'échec du mot de passe se dit sous son bouton (`#917`) ; celui d'un réseau ouvert, une ligne sans bouton, par un toast
    // rouge (le porteur, 2026-12-09 : « Oui un toast avec l'état »).
    const connect = async (password) => {
        reply.clear();
        setPending(true);
        const answer = await call("/system/network/connect", "POST", { ssid, password });
        setPending(false);

        if (answer.ok) {
            navigate("/desktop/network");
        } else {
            asksPassword ? reply.failed(t("settings.actionFailed")) : toast(t("settings.actionFailed"), "danger");
        }
    };
    const asksPassword = item.secure && !item.known;

    return (
        <DesktopPage title={ssid} parent="/desktop/network">
            <Section title={t("desktop.details")} help={t("desktop.wifiDetailsHelp")} sense="info">
                <Rows>
                    <InfoRow icon={signalIcon(item.strength)} label={t("desktop.wifiSignal")} value={`${item.strength} %`} />
                    <InfoRow icon={item.secure ? "bi-lock" : "bi-unlock"} label={t("desktop.wifiSecurity")}
                        value={t(item.secure ? "desktop.wifiSecured" : "desktop.wifiOpen")} />
                </Rows>
            </Section>
            {!item.active && (asksPassword ? (
                <Form props={{ onSubmit: (event) => {
                    event.preventDefault();

                    if (values.password && !pending) {
                        connect(values.password);
                    }
                } }}>
                    <Section title={t("desktop.wifiConnect")} help={t("desktop.wifiPasswordHelp")} sense="modify">
                        <Rows>
                            <TextRow id="password" label={t("desktop.wifiPassword")} kind="password" context={form} props={{ "data-key": "dc-wifi-password" }} />
                        </Rows>
                    </Section>
                    <ButtonSection state={pending ? t("submit.state.pending") : values.password ? t("submit.wifiConnect.ready") : t("submit.wifiConnect.idle")} reply={reply.view}>
                        <FormButton id="dc-wifi-connect" label={t("desktop.wifiConnect")} isReplaced={Boolean(values.password)} pending={pending}
                            disabled={!values.password} />
                    </ButtonSection>
                </Form>
            ) : (
                <Section title={t("desktop.wifiConnect")} help={t("desktop.wifiConnectHelp")} sense="play">
                    <Rows>
                        <NavRow id="dc-wifi-connect" icon="bi-box-arrow-in-right" label={t("desktop.wifiConnect")} opens="action" pending={pending}
                            onOpen={() => connect("")} />
                    </Rows>
                </Section>
            ))}
            {item.known && (
                <DangerSection id="dc-wifi-forget" label={t("desktop.wifiForget")} help={t("desktop.wifiForgetHelp")} question={t("desktop.wifiForgetConfirm")}
                    confirmLabel={t("desktop.forget")} onConfirm={async () => {
                        const answer = await call("/system/network/forget", "POST", { ssid });

                        toast(answer.ok ? t("desktop.wifiForgotten") : t("settings.actionFailed"), answer.ok ? "success" : "danger");
                        if (answer.ok) {
                            navigate("/desktop/network");
                        }
                    }} />
            )}
        </DesktopPage>
    );
}
