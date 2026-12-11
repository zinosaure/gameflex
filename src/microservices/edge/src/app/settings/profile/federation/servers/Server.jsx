// Route : /settings/profile/federation/servers/<id> — MOI CHEZ CE SERVEUR FÉDÉRÉ (chantier 90 ; le porteur, 2026-11-30 :
// « quand on clique sur un lien avec connecté, on verra la page Info de ce serveur et aussi plus bas, dans danger on aura
// l'action "se déconnecter" ; quand on clique sur un lien avec se connecter, on aura la page avec les options pour se
// connecter (comme dans Fédération) ») :
//   - connecté : ce qu'on sait de lui (ServerInfoSections, comme la page d'un serveur rejoint), sous quel compte j'y
//     joue, puis Danger « Se déconnecter » (oublier mon jeton de là-bas) ;
//   - pas connecté, ou mon jeton refusé : le formulaire de connexion — code d'appairage, QR code, jeton classique
//     (FederatedTokenForm, celui de l'engrenage d'un jeu) ;
//   - injoignable, ou qui refuse pour une autre raison : pourquoi.
import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useParams } from "react-router-dom";
import { useData } from "../../../../libs/data.jsx";
import { forgetFederationAccount, useFederationSession } from "../../../../libs/federation.js";
import { FederatedRefusal, FederatedTokenForm } from "../../../../screens/access/FederatedAccount.jsx";
import SettingsPage, { NotFound } from "../../../SettingsPage.jsx";
import { DangerSection } from "../../../../bricks/DangerSection.jsx";
import { GuideSection } from "../../../../bricks/GuideSection.jsx";
import { InfoRow } from "../../../../bricks/InfoRow.jsx";
import { Loading } from "../../../../bricks/Loading.jsx";
import { Rows } from "../../../../bricks/Rows.jsx";
import { Section } from "../../../../bricks/Section.jsx";
import { ServerInfoSections } from "../../../Federation.jsx";
import { FEDERATION_GUIDES, named, SERVERS, useLevels } from "../../Federation.jsx";
import { toast } from "../../../../shell/Shell.jsx";

export default function Server() {
    const { t } = useTranslation();
    const { serverId } = useParams();
    const { servers, refreshServers } = useData();
    const levels = useLevels();
    const found = (servers || []).find((entry) => String(entry.id) === serverId);
    const server = found ? named(found) : null;
    const { session, code, loading } = useFederationSession(server ? server.id : null);
    // OUVERTE PAR UN LIEN DIRECT, la liste des serveurs peut ne pas être lue encore : relue une fois avant de dire
    // « introuvable ».
    const [reread, setReread] = useState(Boolean(found));

    useEffect(() => {
        if (!found && !reread) {
            refreshServers().finally(() => setReread(true));
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [serverId]);

    if (!server) {
        return <SettingsPage title={t("myFed.servers")} parent={SERVERS} levels={levels} guides={FEDERATION_GUIDES}>{reread ? <NotFound /> : <Section><Loading /></Section>}</SettingsPage>;
    }

    let content;

    if (session) {
        const account = session.displayName || session.username;

        content = (
            <>
                <ServerInfoSections link={server.link} facts={server.listing || null} />
                <Section title={t("myFed.accountTitle")} help={t("federation.playingAtHelp", { name: account, server: server.name })} sense="info">
                    <Rows>
                        <InfoRow icon="bi-person-check" label={t("members.username")} value={account} pill="success" />
                    </Rows>
                </Section>
                <DangerSection id="mf-sign-out" icon="bi-box-arrow-right" label={t("myFed.signOut")} help={t("myFed.signOutHelp", { server: server.name })}
                    question={t("myFed.signOutConfirm", { server: server.name })} onConfirm={async () => {
                        const { ok, revoked } = await forgetFederationAccount(server.id);
                        toast(ok ? t(revoked ? "myFed.signedOut" : "myFed.signedOutNotRevoked", { server: server.name }) : t("settings.actionFailed"), ok ? "success" : "danger");
                    }} />
            </>
        );
    } else if (loading || !code) {
        content = <Section title={t("myFed.accountTitle")} help={t("myFed.accountHelp")} sense="info"><Loading /></Section>;
    } else if (code === "noFederatedAccount" || code === "accountRefused") {
        content = <FederatedTokenForm server={server} refused={code === "accountRefused"} />;
    } else {
        content = <FederatedRefusal server={server} code={code} />;
    }

    return (
        <SettingsPage title={server.name} parent={SERVERS} levels={levels}>
            {content}
            <GuideSection guides={FEDERATION_GUIDES} />
        </SettingsPage>
    );
}
