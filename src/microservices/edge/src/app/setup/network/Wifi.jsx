// Route : /setup/network/:ssid — LE MOT DE PASSE D'UN RÉSEAU WI-FI que la machine ne connaît pas encore. La connexion se suit sur la ligne
// du réseau (Network.jsx), où l'on s'y reconnecte et d'où on l'oublie.
import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate, useParams } from "react-router-dom";
import { EmptyRow } from "../../bricks/EmptyRow.jsx";
import { Loading } from "../../bricks/Loading.jsx";
import { Rows } from "../../bricks/Rows.jsx";
import { Section } from "../../bricks/Section.jsx";
import { ButtonSection, useFormReply } from "../../bricks/ButtonSection.jsx";
import { TextRow } from "../../bricks/TextRow.jsx";
import { openPath } from "../../settings/SettingsPage.jsx";
import { Form, formContext, FormButton } from "../../ui/Forms.jsx";
import { call } from "../host.js";
import { SetupPage, useSystemEvents } from "../Shared.jsx";

export default function Wifi() {
    const { t } = useTranslation();
    const navigate = useNavigate();
    const ssid = decodeURIComponent(useParams().ssid || "");
    const [live] = useSystemEvents({ network: true });
    const [values, setValues] = useState({ password: "" });
    const form = formContext(values, setValues);
    const [pending, setPending] = useState(false);
    const reply = useFormReply(values);
    const parent = openPath("/network", ssid);
    const network = live?.network;

    if (!network?.networks.some((candidate) => candidate.ssid === ssid)) {
        return (
            <SetupPage title={ssid} parent={parent}>
                <Section>{network ? <EmptyRow icon="bi-wifi-off" text={t("setup.wifiGone")} /> : <Loading />}</Section>
            </SetupPage>
        );
    }

    // L'échec du mot de passe se dit sous son bouton (`#917`).
    const connect = async (event) => {
        event.preventDefault();

        if (!values.password || pending) {
            return;
        }
        reply.clear();
        setPending(true);
        const answer = await call("/system/network/connect", "POST", { ssid, password: values.password });
        setPending(false);

        if (answer.ok) {
            navigate(parent);
        } else {
            reply.failed(t("settings.actionFailed"));
        }
    };

    return (
        <SetupPage title={ssid} parent={parent}>
            <Form props={{ onSubmit: connect }}>
                <Section title={t("setup.wifiConnect")} help={t("setup.wifiPasswordHelp")} sense="modify">
                    <Rows>
                        <TextRow id="password" label={t("setup.wifiPassword")} kind="password" context={form} props={{ "data-key": "dc-wifi-password" }} />
                    </Rows>
                </Section>
                <ButtonSection state={pending ? t("submit.state.pending") : values.password ? t("submit.wifiConnect.ready") : t("submit.wifiConnect.idle")} reply={reply.view}>
                    <FormButton id="dc-wifi-join" label={t("setup.wifiConnect")} isReplaced={Boolean(values.password)} pending={pending} disabled={!values.password} />
                </ButtonSection>
            </Form>
        </SetupPage>
    );
}
