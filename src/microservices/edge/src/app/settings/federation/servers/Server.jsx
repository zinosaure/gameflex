// Route : /settings/federation/servers/<id> — un serveur rejoint.
import React, { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { useParams } from "react-router-dom";
import { DangerSection } from "../../../bricks/DangerSection.jsx";
import { GuideSection } from "../../../bricks/GuideSection.jsx";
import NavRow from "../../../bricks/NavRow.jsx";
import { Rows } from "../../../bricks/Rows.jsx";
import { Section } from "../../../bricks/Section.jsx";
import { fetchServer, removeServerRegistry } from "../../../libs/api.js";
import { CLIENT } from "../../../libs/client.js";
import { useData } from "../../../libs/data.jsx";
import { useFederationSession } from "../../../libs/federation.js";
import { ClientAccountSection, FederatedTokenForm } from "../../../screens/access/FederatedAccount.jsx";
import { REMOTE_PAGES, remoteRoot, useAdminThere, useRemoteAdmin } from "../../../libs/remote-admin.js";
import SettingsPage, { useSettingsNavigation } from "../../SettingsPage.jsx";
import { FEDERATION_GUIDES } from "../../profile/Federation.jsx";
import { AccessGrantRows, JOINED, relayedThrough, loadServers, ServerInfoSections, useLevels, usePassed, Waiting, withSavedName } from "../../Federation.jsx";
import { toast } from "../../../shell/Shell.jsx";

// UN SERVEUR FÉDÉRÉ, EN SECTIONS D'INFORMATIONS COMME L'ENGRENAGE D'UN JEU (le porteur, 2026-11-16, 2.8 : « Le listing des
// informations du serveur fédéré en section comme les fiches des jeux ») : ce que la copie de son listing dit de lui —
// le serveur (son lien, sa version, la date de son listing, les jeux qu'il prête), sa machine (système, processeur,
// mémoire, cartes graphiques), ce que son jeton nous ouvre (les jeux, ses consoles à distance, ses fournisseurs de
// métadonnées). Pas de ligne par console : jouer demande toujours un compte chez lui, l'affaire de chaque utilisateur
// dans Réglages › Profil › Fédération (le porteur, 2026-11-16). Le retirer (« Danger »), puis le guide, en dernier.
export default function Server() {
    const { t, i18n } = useTranslation();
    const { serverId } = useParams();
    const { refreshServers, servers } = useData();
    const { back, open } = useSettingsNavigation();
    const levels = useLevels();
    const server = withSavedName("server", usePassed("server", serverId, () => loadServers(refreshServers, t, i18n.language)));
    const remote = useRemoteAdmin();
    const adminThereNow = useAdminThere(remote ? null : server);
    const adminHere = !remote && adminThereNow;
    // AU CLIENT DE LA FÉDÉRATION, SES COMPTES (chantier 100, B3.4) : l'appareil n'a pas de Profil, c'est ici qu'on choisit
    // celui qui joue, qu'on en connecte un autre et qu'on s'en déconnecte — la session du compte choisi.
    const federation = useFederationSession(CLIENT ? serverId : null);

    // CE QUE SON ACCÈS NOUS OUVRE, RELU À L'OUVERTURE (chantier 83) : il le règle chez lui, et notre copie de son listing ne
    // le sait qu'à sa prochaine lecture. Une fois — jamais en boucle.
    useEffect(() => {
        fetchServer(serverId).then(() => refreshServers());
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [serverId]);

    if (!server) {
        return <Waiting item={server} title={t("fed.joinedTitle")} parent={JOINED} />;
    }
    const facts = server.facts || {};
    const scopes = facts.scopes || [];
    const relayedToUs = relayedThrough(servers, server.id);

    return (
        <SettingsPage title={server.label} parent={JOINED} levels={levels}>
            <ServerInfoSections link={server.link} facts={server.facts} name={server.label}
                onName={() => open(`${JOINED}/${encodeURIComponent(server.id)}/name`, "fd-server-name", { server })} />
            {CLIENT && (
                <>
                    <ClientAccountSection server={{ id: server.id, link: server.link, name: server.label }} federation={federation} choosing />
                    <FederatedTokenForm server={{ id: server.id, link: server.link, name: server.label }} refused={federation.code === "accountRefused"} />
                </>
            )}
            {server.facts && (
                <Section title={t("fed.grantsTitle")} help={t("fed.grantsHelp")} sense="modify">
                    {/* LA FICHE COMMUNE (AccessGrantRows), du point de vue de celui qui reçoit l'accès. */}
                    <Rows>
                        <AccessGrantRows side="received" grants={{ scopes, consoles: facts.granted, remoteAdmin: adminThereNow, relayAllowed: facts.relayAllowed, relayed: relayedToUs }}
                            onRelayed={() => open(`${JOINED}/${encodeURIComponent(server.id)}/relayed`, "fd-grant-relayed", { server })} />
                    </Rows>
                </Section>
            )}
            {/* PARTAGÉ AVEC VOUS EN TANT QU'ADMINISTRATEUR (chantier 73) : ses réglages, ouverts d'ici chez lui — seulement si mon
                compte de là-bas y est administrateur et l'a autorisé. JAMAIS depuis une page distante elle-même (le porteur :
                « éviter les cycles infinis ») : chez un serveur fédéré, ses propres serveurs rejoints n'en ont pas. */}
            {adminHere && (
                <Section title={t("remoteAdmin.section")} help={t("remoteAdmin.sectionHelp")} sense="modify">
                    <Rows>
                        {REMOTE_PAGES.map((entry) => (
                            <NavRow key={entry.key} id={`fd-admin-${entry.key}`} icon={entry.icon} label={t(`settings.items.${entry.key}.label`)}
                                help={t(`settings.items.${entry.key}.help`)} onOpen={() => open(`${remoteRoot(server.id)}/${entry.path}`, `fd-admin-${entry.key}`)} />
                        ))}
                    </Rows>
                </Section>
            )}
            <DangerSection id={`fd-del-${server.id}`} help={t("fed.removeHelp")} label={t("fed.remove")} question={`${t("fed.removeConfirm")} ${server.label}`}
                onConfirm={async () => {
                    const answer = await removeServerRegistry(server.id);
                    toast(answer.ok ? t("fed.removed", { name: server.label }) : answer.detail || t("settings.actionFailed"), answer.ok ? "success" : "danger");

                    if (answer.ok) {
                        await refreshServers();
                        back(JOINED);
                    }
                }} />
            <GuideSection guides={FEDERATION_GUIDES} />
        </SettingsPage>
    );
}
