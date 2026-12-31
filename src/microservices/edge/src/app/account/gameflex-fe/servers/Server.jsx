// Route : /account/gameflex-fe/servers/<id> — MOI CHEZ CE SERVEUR FÉDÉRÉ (chantier 90, puis 107 ; le porteur, 2026-12-17 : « Quand on
// clique sur un lien dans le listing on aura la fiche de la connexion ») :
//   - ce qu'on sait de lui (ServerInfoSections, comme la page d'un serveur jumelé), toujours ;
//   - sous quel compte j'y joue, et si sa connexion demande mon code PIN de fédération avant chaque partie — ou, ma
//     connexion refusée (révoquée là-bas), le formulaire pour m'y reconnecter avec le même compte (FederatedTokenForm,
//     celui de l'engrenage d'un jeu ; une entrée par compte fédéré, chantier 107) ; injoignable, ou qui refuse pour une
//     autre raison, pourquoi ;
//   - m'en déconnecter (SignOutRow) : l'entrée quitte ma liste.
// L'explorer et sa connexion vers mon compte sont sous sa ligne, dans la liste (GameflexFe.jsx) ; un jeu ou une console de ce serveur
// mène ici quand j'y ai besoin d'un compte.
import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useParams } from "react-router-dom";
import { useData } from "../../../libs/data.jsx";
import { serverOnly } from "../../../libs/format.js";
import { useFederationSession } from "../../../libs/federation.js";
import { FederatedRefusal, FederatedTokenForm } from "../../../screens/access/FederatedAccount.jsx";
import SettingsPage, { NotFound, openPath, useSettingsNavigation } from "../../../settings/SettingsPage.jsx";
import { InfoRow } from "../../../bricks/InfoRow.jsx";
import { Loading } from "../../../bricks/Loading.jsx";
import { Rows } from "../../../bricks/Rows.jsx";
import { Section } from "../../../bricks/Section.jsx";
import { ServerInfoSections } from "../../../admin/Federation.jsx";
import { FEDERATION, FEDERATION_GUIDES, named, SignOutRow } from "../../GameflexFe.jsx";

export default function Server() {
    const { t } = useTranslation();
    const { serverId } = useParams();
    const { servers, refreshServers } = useData();
    const { back } = useSettingsNavigation();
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
        return <SettingsPage title={t("myFed.serversTitle")} parent={FEDERATION} guides={FEDERATION_GUIDES}>{reread ? <NotFound /> : <Section><Loading /></Section>}</SettingsPage>;
    }
    let account;

    if (session) {
        const name = session.displayName || session.username;

        account = (
            <Section title={t("myFed.accountTitle")} help={t("federation.playingAtHelp", { name, server: serverOnly(server) })} sense="info">
                <Rows>
                    <InfoRow label={t("members.displayName")} value={name} state="success" />
                    <InfoRow label={t("myFed.pinTitle")} value={t(session.pinRequired ? "myFed.pinOn" : "myFed.pinOff")}
                        state={session.pinRequired ? "success" : "danger"} />
                </Rows>
            </Section>
        );
    } else if (loading || !code) {
        account = <Section title={t("myFed.accountTitle")} help={t("myFed.accountHelp")} sense="info"><Loading /></Section>;
    } else if (code === "noFederatedAccount" || code === "accountRefused") {
        account = <FederatedTokenForm server={server} account={server.account || ""} refused={code === "accountRefused"} />;
    } else {
        account = <FederatedRefusal server={server} code={code} />;
    }

    return (
        <SettingsPage title={server.name} parent={openPath(FEDERATION, `srv-${server.id}`)} guides={FEDERATION_GUIDES}>
            <ServerInfoSections link={server.link} facts={server.listing || null} />
            {account}
            <Section title={t("myFed.logoutTitle")} help={t("myFed.logoutHelp")} sense="danger">
                <Rows><SignOutRow server={server} onDone={() => back(FEDERATION)} /></Rows>
            </Section>
        </SettingsPage>
    );
}
