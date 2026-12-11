// Route : /settings/profile/federation/connections/<id> — UNE CONNEXION VERS MON COMPTE (chantier 90 ; le porteur,
// 2026-11-30 : « on pourra voir les informations, la possibilité de régénérer, extendre etc... et aussi dans la section
// danger, revoké la connexion ») : ses détails — son état, sa vraie échéance (celle que le serveur a enregistrée, relue à
// chaque ouverture ; le porteur, 2026-11-14), ses sessions, sa dernière utilisation —, qui s'en sert (le nom qu'il se
// donne, son compte de là-bas, son adresse : « Depuis votre réseau actuel » en vert, la seule marque qu'il ne peut pas
// inventer, #787), la prolonger (aucune durée choisie d'avance), le lien et le jeton ; puis Danger : la régénérer (son
// ancien jeton cesse de valoir), la révoquer. Les autres connexions n'en savent rien.
import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useParams } from "react-router-dom";
import { extendMyConnection, fetchMyConnection, regenerateMyConnection, revokeMyConnection } from "../../../../libs/api.js";
import { counted, dateTime } from "../../../../libs/format.js";
import { useShareOrigin } from "../../../../screens/access/Invitation.jsx";
import { toast } from "../../../../shell/Shell.jsx";
import { FormButton } from "../../../../ui/Forms.jsx";
import SettingsPage, { NotFound, useSettingsNavigation } from "../../../SettingsPage.jsx";
import { CopyField } from "../../../../bricks/CopyField.jsx";
import { DangerRow } from "../../../../bricks/DangerRow.jsx";
import { DangerSection } from "../../../../bricks/DangerSection.jsx";
import { GuideSection } from "../../../../bricks/GuideSection.jsx";
import { InfoRow } from "../../../../bricks/InfoRow.jsx";
import NavRow from "../../../../bricks/NavRow.jsx";
import { Loading } from "../../../../bricks/Loading.jsx";
import { Rows } from "../../../../bricks/Rows.jsx";
import { Section } from "../../../../bricks/Section.jsx";
import { SelectRow } from "../../../../bricks/SelectRow.jsx";
import { ButtonSection, useFormReply } from "../../../../bricks/ButtonSection.jsx";
import { atUsername } from "../../../../globals/accounts.js";
import { CONNECTIONS, connectionIcon, connectionLive, durationOptions, TOKEN_GUIDES, useLevels } from "../../Federation.jsx";

export default function Connection() {
    const { t, i18n } = useTranslation();
    const { id } = useParams();
    const { back, open } = useSettingsNavigation();
    const levels = useLevels();
    const origin = useShareOrigin();
    const [state, setState] = useState(undefined);
    const [duration, setDuration] = useState("");
    const [pending, setPending] = useState(false);
    const reply = useFormReply(duration);

    useEffect(() => {
        let cancelled = false;
        fetchMyConnection(id).then((answer) => !cancelled && setState(answer.ok ? answer.item : null));

        return () => {
            cancelled = true;
        };
    }, [id]);

    if (!state) {
        return (
            <SettingsPage title={t("myFed.connections")} parent={CONNECTIONS} levels={levels} guides={TOKEN_GUIDES}>
                {state === null ? <NotFound /> : <Section><Loading /></Section>}
            </SettingsPage>
        );
    }
    const live = connectionLive(state);
    const users = state.connections || [];

    // Un geste de la page : la connexion telle que le serveur la rend ensuite ; `viaForm`, la réponse sous le FormButton
    // (`#917`), les lignes de « Danger » en toast.
    const apply = async (call, done, viaForm = false) => {
        viaForm && reply.clear();
        setPending(true);
        const answer = await call();
        setPending(false);

        if (!answer.ok) {
            (viaForm ? reply.failed : toast)(answer.detail || t("settings.actionFailed"));

            return;
        }
        setState(answer.item);
        setDuration("");
        (viaForm ? reply.success : toast)(done);
    };

    return (
        <SettingsPage title={state.label} parent={CONNECTIONS} levels={levels}>
            <Section title={t("details")} help={t("myFed.connectionDetailsHelp")} sense="info">
                <Rows>
                    {/* SON NOM, celui de qui a échangé le code d'appairage, changé ici (chantier 106). */}
                    <NavRow id="mf-connection-name" icon="bi-pencil" label={t("fed.nameLabel")} value={state.label}
                        onOpen={() => open(`${CONNECTIONS}/${encodeURIComponent(state.id)}/name`, "mf-connection-name")} />
                    <InfoRow icon="bi-key" label={t("members.tokenState")} value={t(live ? "members.tokenLive" : "members.tokenOver")} pill={live ? "success" : "danger"} />
                    {state.expires_at == null
                        ? <InfoRow icon="bi-calendar-event" label={t("members.tokenDuration")} value={t("members.tokenDurations.signout")} />
                        : <InfoRow icon="bi-calendar-event" label={t(live ? "members.tokenExpiresAt" : "members.tokenExpiredAt")} value={dateTime(state.expires_at, i18n.language)} />}
                    <InfoRow icon="bi-box-arrow-in-right" label={t("members.tokenSessions")} value={counted(t, "sessions", state.use_count || 0)} />
                    <InfoRow icon="bi-clock-history" label={t("members.tokenLastUsed")} value={state.last_used_at ? dateTime(state.last_used_at, i18n.language) : t("members.tokenNever")} />
                </Rows>
            </Section>
            <Section title={t("myFed.usedByTitle")} help={t("myFed.usedByHelp")} sense="info">
                <Rows>
                    {users.length ? users.map((row) => (
                        <InfoRow key={`${row.name}|${row.address}`} icon={connectionIcon(row)} label={row.name || t("myFed.connectionUnnamed")}
                            value={dateTime(row.last_used_at, i18n.language)}
                            help={[
                                row.member_name, row.member ? atUsername(row.member) : "", row.address || t("myFed.connectionNoAddress"),
                                row.here ? t("myFed.connectionHere") : "",
                            ].filter(Boolean).join(" • ")} />
                    )) : <InfoRow icon="bi-plug" label={t("myFed.usedByNobody")} />}
                </Rows>
            </Section>
            <Section title={t("myFed.extendTitle")} help={t("myFed.extendHelp")} sense="modify">
                <Rows>
                    <SelectRow id="mf-duration" label={t("members.tokenDuration")} help={t("members.tokenDurationHelp")} value={duration}
                        onChange={(value) => setDuration(value || "")} options={durationOptions(t)} />
                </Rows>
            </Section>
            <ButtonSection state={pending ? t("submit.state.pending") : duration ? t("submit.myFedExtend.ready") : t("submit.myFedExtend.idle")} reply={reply.view}>
                <FormButton id="mf-extend" type="button" label={t("members.tokenExtend")} isReplaced={duration !== ""} pending={pending}
                    onClick={() => apply(() => extendMyConnection(state.id, duration), t("myFed.extended"), true)} />
            </ButtonSection>
            <Section title={t("members.tokenValue")} help={t("myFed.tokenSectionHelp")} sense="play">
                <Rows>
                    <CopyField id="mf-link" label={t("members.tokenLink")} help={t("members.tokenLinkHelp")} value={origin} />
                    <CopyField id="mf-token" label={t("members.tokenValue")} help={t("members.tokenValueHelp")} value={state.token || ""} />
                </Rows>
            </Section>
            <DangerSection>
                <DangerRow id="mf-regenerate" icon="bi-arrow-repeat" label={t("members.tokenRegenerate")} help={t("myFed.regenerateHelp")} disabled={pending}
                    question={t("myFed.regenerateConfirm", { label: state.label })}
                    onConfirm={() => apply(() => regenerateMyConnection(state.id), t("members.tokenRegeneratedToast"))} />
                <DangerRow id="mf-revoke" icon="bi-x-circle" label={t("myFed.revoke")} help={t("myFed.revokeHelp")} disabled={pending}
                    question={t("myFed.revokeConfirm", { label: state.label })} onConfirm={async () => {
                        const answer = await revokeMyConnection(state.id);
                        toast(answer.ok ? t("myFed.revoked", { label: state.label }) : answer.detail || t("settings.actionFailed"), answer.ok ? "success" : "danger");

                        if (answer.ok) {
                            back(CONNECTIONS);
                        }
                    }} />
            </DangerSection>
            <GuideSection guides={TOKEN_GUIDES} />
        </SettingsPage>
    );
}
