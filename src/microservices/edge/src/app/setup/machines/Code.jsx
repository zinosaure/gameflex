// Route : /setup/machines/code — LE CODE QUE LA TÉLÉ MONTRE (le porteur, 2026-12-10 : « vérification que la personne est bien devant la télé, ce code ne se voit
// pas par le navigateur ») : quatre chiffres, le dernier l'envoie. Juste, la machine est gardée et ses réglages s'ouvrent ; faux, on retape, la machine compte les
// essais. Quitter la page l'abandonne : la télé efface le code.
import React, { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { CodeField } from "../../bricks/CodeField.jsx";
import { InfoRow } from "../../bricks/InfoRow.jsx";
import { Rows } from "../../bricks/Rows.jsx";
import { Section } from "../../bricks/Section.jsx";
import { StackRow } from "../../bricks/StackRow.jsx";
import { toast } from "../../shell/Toasts.jsx";
import { call } from "../host.js";
import { pairRefusal } from "../Machines.jsx";
import { SetupPage, useSetup } from "../Shared.jsx";

export default function Code() {
    const { t } = useTranslation();
    const navigate = useNavigate();
    const { setState } = useSetup();
    const { origin, ticket } = useLocation().state || {};
    const [code, setCode] = useState("");
    const [refused, setRefused] = useState(null);
    const [busy, setBusy] = useState(false);
    const over = useRef(false);

    useEffect(() => () => {
        if (ticket && !over.current) {
            call("/machines/cancel", "POST", { origin, ticket });
        }
    }, [origin, ticket]);

    if (!ticket) {
        return <Navigate to="/machines" replace />;
    }
    const confirm = async (typed) => {
        setBusy(true);
        const answer = await call("/machines/confirm", "POST", { origin, ticket, code: typed });
        setBusy(false);

        if (answer.ok) {
            over.current = true;
            setState(answer);
            navigate("/machines", { replace: true });
            call("/machines/open", "POST", { origin });

            return;
        }
        setCode("");
        setRefused(pairRefusal(answer, t));

        if (answer.code !== "pairing_wrong") {
            over.current = true;
            toast(pairRefusal(answer, t), "danger");
            navigate("/machines", { replace: true });
        }
    };

    return (
        <SetupPage title={t("setup.machineCode")} parent="/machines">
            <Section title={t("setup.machineCode")} help={t("setup.machineCodeHelp")} sense="add">
                <Rows>
                    <StackRow label={t("setup.machineCodeField")} name="dc-machine-code" help={t("setup.machineCodeFieldHelp")} problem={refused}>
                        <CodeField id="dc-machine-code" length={4} value={code} label={t("setup.machineCode")} refused={Boolean(refused)} busy={busy} eager
                            onChange={(typed) => { setCode(typed); setRefused(null); }} onDone={confirm} />
                    </StackRow>
                </Rows>
            </Section>
            <Section title={t("details")} help={t("setup.machineDetailsHelp")} sense="info">
                <Rows><InfoRow label={t("setup.address")} value={origin} /></Rows>
            </Section>
        </SetupPage>
    );
}
