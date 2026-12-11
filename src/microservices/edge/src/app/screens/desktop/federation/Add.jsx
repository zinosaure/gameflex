// Route : /desktop/federation/add — REJOINDRE UN SERVEUR, PAR SON MODE APPAIRAGE (chantier 106, `#956`) : son adresse et
// son code à 6 chiffres, comme Réglages › Fédération › Rejoindre un serveur (settings/federation/Add.jsx). La console fait
// l'échange, enregistre l'accès et lit son listing (cmd/desktop/federation.go) : le jeton ne quitte pas la machine. Puis la
// fiche du serveur rejoint, pour s'y authentifier.
import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { ButtonSection, useFormReply } from "../../../bricks/ButtonSection.jsx";
import { Rows } from "../../../bricks/Rows.jsx";
import { Section } from "../../../bricks/Section.jsx";
import { TextRow } from "../../../bricks/TextRow.jsx";
import { toast } from "../../../shell/Shell.jsx";
import { Form, formContext, FormButton } from "../../../ui/Forms.jsx";
import { FEDERATION_GUIDES } from "../../../settings/profile/Federation.jsx";
import { FEDERATION, federationRefusal } from "../Federation.jsx";
import { call, DesktopPage } from "../Shared.jsx";

export default function FederationAdd() {
    const { t } = useTranslation();
    const navigate = useNavigate();
    const [values, setValues] = useState({ address: "", code: "" });
    const [pending, setPending] = useState(false);
    const form = formContext(values, setValues);
    const reply = useFormReply(values);
    const ready = Boolean(values.address.trim()) && /^\d{3} ?\d{3}$/.test(values.code.trim());
    const typed = Object.values(values).some((value) => value.trim());

    const join = async () => {
        reply.clear();
        setPending(true);
        const answer = await call("/federation", "POST", { link: values.address.trim(), code: values.code.trim() });
        setPending(false);

        if (!answer.ok) {
            reply.failed(federationRefusal(t, answer.errorCode));

            return;
        }
        toast(t("fed.added"), "success");
        navigate(`${FEDERATION}/${answer.id}`, { replace: true });
    };

    return (
        <DesktopPage title={t("fed.join")} parent={FEDERATION} guides={FEDERATION_GUIDES}>
            <Form props={{ onSubmit: (event) => {
                event.preventDefault();

                if (ready && !pending) {
                    join();
                }
            } }}>
                <Section title={t("pairing.modeTitle")} help={t("pairing.joinHelp")} sense="modify">
                    <Rows>
                        <TextRow id="address" context={form} label={t("pairing.urlLabel")} help={t("pairing.urlHelp")}
                            props={{ placeholder: "http://192.168.1.10:10200", "data-key": "dc-fed-address", inputMode: "url", autoComplete: "off" }} />
                        <TextRow id="code" context={form} label={t("pairing.codeLabel")} help={t("pairing.codeHelp")}
                            props={{ placeholder: "000000", "data-key": "dc-fed-code", inputMode: "numeric", autoComplete: "one-time-code", maxLength: 7 }} />
                    </Rows>
                </Section>
                <ButtonSection state={pending ? t("submit.state.pending") : ready ? t("submit.serverJoin.ready") : t("submit.serverJoin.idleCode")} reply={reply.view}>
                    <FormButton id="dc-fed-save" label={t("settings.save")} isReplaced={typed} pending={pending} disabled={!ready} />
                </ButtonSection>
            </Form>
        </DesktopPage>
    );
}
