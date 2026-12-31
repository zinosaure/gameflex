// Route : /setup/machines — CONFIGURER GAMEFLEX OS depuis ce téléphone (chantier 105 ; le porteur, 2026-12-10 : « On rajoute plutôt une section dans l'App Android
// qui permet de setup le Gameflex OS »), là où l'hôte le sait (`state.machines`, l'APK seule ; le porteur, 2026-12-30) : les machines appairées, chacune ouverte
// sur place (`?open=`) — ouvrir ses réglages, l'oublier —, puis en appairer une, par le QR de sa télé ou par son adresse. La machine montre alors un code, que la
// page suivante demande (machines/Code.jsx).
import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { ActionButton } from "../bricks/ActionButton.jsx";
import { BandRow } from "../bricks/BandRow.jsx";
import { ButtonSection, useFormReply } from "../bricks/ButtonSection.jsx";
import { DangerRow } from "../bricks/DangerRow.jsx";
import { EmptyRow } from "../bricks/EmptyRow.jsx";
import NavRow from "../bricks/NavRow.jsx";
import { Rows } from "../bricks/Rows.jsx";
import { Section } from "../bricks/Section.jsx";
import { TextRow } from "../bricks/TextRow.jsx";
import { useOpenRow } from "../settings/SettingsPage.jsx";
import { toast } from "../shell/Toasts.jsx";
import { Form, formContext, FormButton } from "../ui/Forms.jsx";
import { call } from "./host.js";
import { SetupPage, useSetup } from "./Shared.jsx";

// POURQUOI UNE MACHINE N'APPAIRE PAS, tel que l'application le lui a entendu dire (cmd/desktop/pairing.go) ; rien de connu : ce n'est pas un GameFlex OS.
const REFUSALS = ["unreachable", "not_address", "pairing_closed", "pairing_busy", "pairing_rest", "pairing_gone", "pairing_wrong", "scan_unavailable"];
export const pairRefusal = (answer, t) => t(`setup.pairErrors.${REFUSALS.includes(answer.code) ? answer.code : "not_gameflex"}`, { address: answer.detail || "" });

const hostOf = (origin) => new URL(origin).hostname;

export default function Machines() {
    const { t } = useTranslation();
    const navigate = useNavigate();
    const { state, setState } = useSetup();
    const { row, close } = useOpenRow();
    const [values, setValues] = useState({ address: "" });
    const [pending, setPending] = useState(null);
    const form = formContext(values, setValues);
    const reply = useFormReply(values);
    const ready = Boolean(values.address.trim());

    // Le lecteur de QR se télécharge à son premier usage : demandé dès maintenant, il est prêt quand on vise la télé.
    useEffect(() => {
        call("/machines/prepare", "POST");
    }, []);

    // FRAPPER À LA MACHINE : elle montre un code à sa télé, et rend de quoi le confirmer.
    const pair = async (how, body, refused) => {
        if (pending) {
            return;
        }
        reply.clear();
        setPending(how);
        const answer = await call("/machines/pair", "POST", body);
        setPending(null);

        if (answer.ok) {
            navigate("/machines/code", { state: { origin: answer.origin, ticket: answer.ticket } });
        } else if (answer.code !== "cancelled") {
            refused(pairRefusal(answer, t));
        }
    };
    const forget = async (origin) => {
        const answer = await call("/machines", "DELETE", { origin });

        toast(answer.ok ? t("setup.machineForgotten") : t("settings.actionFailed"), answer.ok ? "success" : "danger");
        if (answer.ok) {
            close();
            setState(answer);
        }
    };

    return (
        <SetupPage title={t("setup.machines")} guides={[["os"]]}>
            <Section title={t("setup.machinesPaired")} help={t("setup.machinesPairedHelp")} sense="modify">
                <Rows>
                    {state.machines.length === 0 ? <EmptyRow icon="bi-tv" text={t("setup.machinesNone")} /> : state.machines.map(({ origin, name }) => (
                        <BandRow key={origin} id={`dc-machine-${origin}`} label={name} help={hostOf(origin)} {...row(origin)}>
                            <NavRow id="dc-machine-open" label={t("setup.machineOpen")} help={t("setup.machineOpenHelp")} opens="action" icon="bi-tv"
                                onOpen={() => { call("/machines/open", "POST", { origin }); }} />
                            <DangerRow id="dc-machine-forget" label={t("setup.machineForget")} help={t("setup.machineForgetHelp")} question={t("setup.machineForgetConfirm")}
                                confirmLabel={t("setup.forget")} onConfirm={() => forget(origin)} />
                        </BandRow>
                    ))}
                </Rows>
            </Section>
            <Section title={t("setup.machineAdd")} help={t("setup.machineAddHelp")} sense="add">
                <ActionButton id="dc-machine-scan" label={t("setup.machineScan")} note={t("setup.machineScanHelp")} kind="other" pending={pending === "scan"}
                    onClick={() => pair("scan", { scan: true }, (text) => toast(text, "danger"))} />
            </Section>
            <Form props={{ onSubmit: (event) => {
                event.preventDefault();

                if (ready) {
                    pair("address", { address: values.address.trim() }, reply.failed);
                }
            } }}>
                <Section title={t("setup.machineByAddress")} help={t("setup.machineByAddressHelp")} sense="add">
                    <Rows>
                        <TextRow id="address" label={t("setup.address")} context={form}
                            props={{ autoComplete: "off", inputMode: "url", placeholder: "192.168.1.50", "data-key": "dc-machine-address" }} />
                    </Rows>
                </Section>
                <ButtonSection state={pending ? t("submit.state.pending") : t(ready ? "submit.machine.ready" : "submit.machine.idle")} reply={reply.view}>
                    <FormButton id="dc-machine-pair" label={t("setup.machinePair")} isReplaced={ready} pending={pending === "address"} />
                </ButtonSection>
            </Form>
        </SetupPage>
    );
}
