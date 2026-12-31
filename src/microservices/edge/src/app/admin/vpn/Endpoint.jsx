// Route : /admin/vpn/endpoint — l'adresse publique du VPN : un nom ou une adresse, et peut-être son port.
import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { Loading } from "../../bricks/Loading.jsx";
import { Rows } from "../../bricks/Rows.jsx";
import { Section } from "../../bricks/Section.jsx";
import { ButtonSection, saveState, useFormReply } from "../../bricks/ButtonSection.jsx";
import { TextRow } from "../../bricks/TextRow.jsx";
import { saveVPN } from "../../libs/api.js";
import { Form, FormButton, formContext } from "../../ui/Forms.jsx";
import SettingsPage, { useSettingsNavigation } from "../../settings/SettingsPage.jsx";
import { useVpn, VPN, VPN_GUIDES } from "../Vpn.jsx";

export default function VpnEndpoint() {
    const { t } = useTranslation();
    const { back } = useSettingsNavigation();
    const { view } = useVpn();

    return (
        <SettingsPage title={t("vpn.endpoint")} parent={VPN} guides={VPN_GUIDES}>
            {view === undefined ? <Section><Loading /></Section> : <EndpointForm stored={view?.endpoint || ""} port={view?.port} onSaved={() => back(VPN)} />}
        </SettingsPage>
    );
}

// Rien de changé, rien à enregistrer (`isReplaced`) ; vidé, l'adresse se retire ; une adresse refusée se dit, le champ
// reste.
function EndpointForm({ stored, port, onSaved }) {
    const { t } = useTranslation();
    const [values, setValues] = useState({ endpoint: stored });
    const reply = useFormReply(values);
    const [pending, setPending] = useState(false);
    const form = formContext(values, setValues);
    const typed = values.endpoint.trim();
    const isReplaced = typed !== stored;

    return (
        <Form props={{ onSubmit: async (event) => {
            event.preventDefault();

            if (!isReplaced || pending) {
                return;
            }
            reply.clear();
            setPending(true);
            const answer = await saveVPN({ endpoint: typed });
            setPending(false);

            if (answer.ok) {
                reply.success(t(typed ? "vpn.endpointSaved" : "vpn.endpointRemoved"));
                onSaved();
            } else {
                reply.failed(t(answer.status === 400 ? "vpn.endpointInvalid" : "settings.saveFailed"));
            }
        } }}>
            <Section title={t("vpn.endpoint")} help={t("vpn.endpointFormHelp", { port })} sense="modify">
                <Rows>
                    <TextRow id="endpoint" context={form} label={t("vpn.endpoint")}
                        props={{ autoComplete: "off", autoCapitalize: "off", spellCheck: false, placeholder: "gameflex.example.org", maxLength: 260, "data-key": "vpn-endpoint-field" }} />
                </Rows>
            </Section>
            <ButtonSection state={saveState(t, { changed: isReplaced, pending })} reply={reply.view}>
                <FormButton id="vpn-endpoint-save" label={t("settings.save")} isReplaced={isReplaced} pending={pending} />
            </ButtonSection>
        </Form>
    );
}
