// Route : /admin/vpn/new — un appareil sans GameFlex (l'application WireGuard d'un téléphone, d'un PC) : son nom, puis
// son QR et son fichier `.conf`, montrés UNE SEULE FOIS — la clé privée de l'appareil n'est gardée nulle part, comme le
// jeton d'un accès délivré (admin/Discovery.jsx). Le QR se dessine dans la page (qrcode-generator, comme celui de
// la double authentification) : la clé ne part vers aucun service.
import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { CopyField } from "../../bricks/CopyField.jsx";
import { QrCode } from "../../bricks/QrCode.jsx";
import { Rows } from "../../bricks/Rows.jsx";
import { Section } from "../../bricks/Section.jsx";
import { ButtonSection, useFormReply } from "../../bricks/ButtonSection.jsx";
import { TextRow } from "../../bricks/TextRow.jsx";
import { createVPNDevice } from "../../libs/api.js";
import { Form, FormButton, FormButtons, formContext } from "../../ui/Forms.jsx";
import SettingsPage, { useSettingsNavigation } from "../../settings/SettingsPage.jsx";
import { VPN, VPN_GUIDES } from "../Vpn.jsx";

// Le nom du fichier : celui de l'appareil, sans ce qu'un système de fichiers refuse.
const fileName = (label) => `gameflex-${label.replace(/[^\p{L}\p{N}._-]+/gu, "-").replace(/^-+|-+$/g, "") || "vpn"}.conf`;

export default function VpnNewDevice() {
    const { t } = useTranslation();
    const { back } = useSettingsNavigation();
    const [values, setValues] = useState({ label: "" });
    const reply = useFormReply(values);
    const [pending, setPending] = useState(false);
    const [created, setCreated] = useState(null);
    const form = formContext(values, setValues);
    const label = values.label.trim();

    const create = async () => {
        reply.clear();
        setPending(true);
        const answer = await createVPNDevice(label);
        setPending(false);

        if (!answer.ok || !answer.item?.config) {
            reply.failed(answer.status === 409 ? t("vpn.endpointFirst") : answer.detail || t("settings.actionFailed"));

            return;
        }
        setCreated(answer.item);
    };

    const download = () => {
        const url = URL.createObjectURL(new Blob([created.config], { type: "text/plain" }));
        const anchor = document.createElement("a");
        anchor.href = url;
        anchor.download = fileName(created.label);
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        URL.revokeObjectURL(url);
    };

    return (
        <SettingsPage title={t("vpn.newDevice")} parent={VPN} guides={VPN_GUIDES}>
            {created ? (
                <>
                    <Section title={t("vpn.createdTitle", { label: created.label })} help={t("vpn.createdHelp")} sense="modify">
                        <Rows>
                            <QrCode value={created.config} alt={t("vpn.qrAlt")} />
                            <CopyField id="vpn-created-config" label={t("vpn.config")} help={t("vpn.configHelp")} value={created.config} />
                        </Rows>
                    </Section>
                    <Section title={t("more")} help={t("vpn.createdMoreHelp")} sense="optional">
                        <div className="gf-gestures">
                            <FormButtons>
                                <FormButton id="vpn-created-download" type="button" kind="other" label={t("vpn.download")} isReplaced onClick={download} />
                                <FormButton id="vpn-created-done" type="button" label={t("vpn.done")} isReplaced onClick={() => back(VPN)} />
                            </FormButtons>
                        </div>
                    </Section>
                </>
            ) : (
                <Form props={{ onSubmit: (event) => {
                    event.preventDefault();

                    if (label && !pending) {
                        create();
                    }
                } }}>
                    <Section title={t("vpn.newDeviceTitle")} help={t("vpn.newDeviceFormHelp")} sense="add">
                        <Rows>
                            <TextRow id="label" context={form} label={t("vpn.deviceName")} help={t("vpn.deviceNameHelp")}
                                props={{ autoComplete: "off", maxLength: 64, placeholder: t("vpn.deviceNamePlaceholder"), "data-key": "vpn-label" }} />
                        </Rows>
                    </Section>
                    <ButtonSection state={pending ? t("submit.state.pending") : label ? t("submit.vpnCreate.ready") : t("submit.vpnCreate.idle")} reply={reply.view}>
                        <FormButton id="vpn-create" label={t("vpn.create")} isReplaced={Boolean(label)} pending={pending} />
                    </ButtonSection>
                </Form>
            )}
        </SettingsPage>
    );
}
