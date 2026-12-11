// Route : /desktop/federation/:id — UN SERVEUR FÉDÉRÉ DE LA MACHINE (chantier 106, `#956` ; le porteur : « permet
// l'authentification aussi ») : son nom et son adresse, puis le compte du propriétaire de la machine chez lui — y être
// connecté, ou s'y authentifier par son mode appairage (le formulaire de Réglages, FederatedTokenForm, que la console
// échange sous ce compte : « Ça peut être le compte de n'importe qui de toute façon ») —, puis le retirer (« Danger »).
import React, { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate, useParams } from "react-router-dom";
import { DangerSection } from "../../../bricks/DangerSection.jsx";
import { InfoRow } from "../../../bricks/InfoRow.jsx";
import { Loading } from "../../../bricks/Loading.jsx";
import { Note } from "../../../bricks/Note.jsx";
import { Rows } from "../../../bricks/Rows.jsx";
import { Section } from "../../../bricks/Section.jsx";
import { isInvitationLink } from "../../../libs/federation.js";
import { toast } from "../../../shell/Shell.jsx";
import { FederatedAccount, FederatedTokenForm } from "../../access/FederatedAccount.jsx";
import { FEDERATION_GUIDES } from "../../../settings/profile/Federation.jsx";
import { FEDERATION, federationRefusal } from "../Federation.jsx";
import { call, DesktopPage } from "../Shared.jsx";

// Ce que la console reçoit pour s'authentifier : le code, l'invitation (le QR code) ou le jeton.
const accountBody = (mode, pasted) => (mode === "code" ? { code: pasted } : isInvitationLink(pasted) ? { invitation: pasted.trim() } : { token: pasted.trim() });

export default function FederationServer() {
    const { t } = useTranslation();
    const navigate = useNavigate();
    const { id } = useParams();
    const [seen, setSeen] = useState(null);
    const load = useCallback(() => call(`/federation/${encodeURIComponent(id)}`).then(setSeen), [id]);

    // Lue à l'ouverture et après chaque geste — jamais en boucle.
    useEffect(() => {
        load();
    }, [load]);

    if (!seen || !seen.ok) {
        return (
            <DesktopPage title={t("fed.joinedTitle")} parent={FEDERATION} guides={FEDERATION_GUIDES}>
                <Section>{seen ? <Note className="mt-0">{federationRefusal(t, seen.errorCode)}</Note> : <Loading />}</Section>
            </DesktopPage>
        );
    }
    const server = { id: seen.server.id, link: seen.server.link, name: seen.server.hostname };

    return (
        <DesktopPage title={server.name} parent={FEDERATION} guides={FEDERATION_GUIDES}>
            <Section title={t("desktop.details")} help={t("desktop.federationServerHelp")} sense="info">
                <Rows>
                    <InfoRow icon="bi-tag" label={t("fed.nameLabel")} value={server.name} />
                    <InfoRow icon="bi-link-45deg" label={t("fed.urlLabel")} value={server.link} />
                </Rows>
            </Section>
            {seen.account ? (
                <FederatedAccount server={server} account={seen.account} forget={async () => {
                    const answer = await call(`/federation/${encodeURIComponent(id)}/account`, "DELETE");
                    await load();

                    return { ok: answer.ok, revoked: answer.revoked !== false };
                }} />
            ) : (
                <FederatedTokenForm server={server} refused={seen.accountCode === "accountRefused"} onSignedIn={load}
                    send={async (mode, pasted) => {
                        const answer = await call(`/federation/${encodeURIComponent(id)}/account`, "PUT", accountBody(mode, pasted));

                        return answer.ok ? { ok: true } : { ok: false, code: answer.errorCode || "serverUnreachable" };
                    }} />
            )}
            <DangerSection id="dc-fed-remove" help={t("fed.removeHelp")} label={t("fed.remove")} question={`${t("fed.removeConfirm")} ${server.name}`}
                onConfirm={async () => {
                    const answer = await call(`/federation/${encodeURIComponent(id)}`, "DELETE");

                    toast(answer.ok ? t("fed.removed", { name: server.name }) : federationRefusal(t, answer.errorCode), answer.ok ? "success" : "danger");
                    if (answer.ok) {
                        navigate(FEDERATION);
                    }
                }} />
        </DesktopPage>
    );
}
