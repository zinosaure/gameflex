// Route : /settings/vpn/new — un appareil sans GameFlex (l'application WireGuard d'un téléphone, d'un PC) : son nom, puis
// son QR et son fichier `.conf`, montrés UNE SEULE FOIS — la clé privée de l'appareil n'est gardée nulle part, comme le
// jeton d'un accès délivré (federation/NewToken.jsx). Le QR se dessine dans la page (qrcode-generator, comme celui de
// la double authentification) : la clé ne part vers aucun service.
import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { CopyField } from "../../bricks/CopyField.jsx";
import NavRow from "../../bricks/NavRow.jsx";
import { Rows } from "../../bricks/Rows.jsx";
import { Section } from "../../bricks/Section.jsx";
import { ButtonSection, useFormReply } from "../../bricks/ButtonSection.jsx";
import { TextRow } from "../../bricks/TextRow.jsx";
import { createVPNDevice } from "../../libs/api.js";
import { qrImage } from "../../libs/share-link.js";
import { Form, FormButton, formContext } from "../../ui/Forms.jsx";
import SettingsPage, { useSettingsNavigation } from "../SettingsPage.jsx";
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
                            <div className="list-group-item gf-row">
                                <div className="bg-white rounded-4 p-3 mx-auto gf-qr">
                                    <img className="d-block w-100" src={qrImage(created.config)} alt={t("vpn.qrAlt")} />
                                </div>
                            </div>
                            <CopyField id="vpn-created-config" label={t("vpn.config")} help={t("vpn.configHelp")} value={created.config} />
                        </Rows>
                    </Section>
                    <Section title={t("more")} help={t("vpn.createdMoreHelp")} sense="optional">
                        <Rows>
                            <NavRow id="vpn-created-download" icon="bi-download" label={t("vpn.download")} help={t("vpn.downloadHelp")} opens="download" onOpen={download} />
                            <NavRow id="vpn-created-done" icon="bi-check2" label={t("vpn.done")} help={t("vpn.doneHelp")} opens="action" onOpen={() => back(VPN)} />
                        </Rows>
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
