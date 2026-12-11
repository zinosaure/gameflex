// Route : /settings/profile/federation — RÉGLAGES › PROFIL › FÉDÉRATION (chantier 90 ; le porteur, 2026-11-30 : « faut
// refaire la mise en page car on ne comprend rien. On est supposé avoir 2 liens principaux : "Connexion auprès des
// serveurs fédérés" et "Mon compte vers un serveur fédéré" ») :
//
//   /settings/profile/federation                 les deux liens, et le guide (ce fichier) ;
//   …/federation/servers                         CONNEXION AUPRÈS DES SERVEURS FÉDÉRÉS (federation/Servers.jsx) : les
//                                                serveurs fédérés de ce GameFlex, « Connecté • dernière utilisation » ou
//                                                « Se connecter » ;
//   …/federation/servers/<id>                    un serveur (federation/servers/Server.jsx) : connecté, ce qu'on sait de
//                                                lui puis « Se déconnecter » ; sinon de quoi s'y connecter (code
//                                                d'appairage, QR code, jeton classique — FederatedAccount.jsx, le même
//                                                formulaire que l'engrenage d'un jeu) ;
//   …/federation/connections                     MON COMPTE VERS UN SERVEUR FÉDÉRÉ (federation/Connections.jsx) : les
//                                                connexions créées vers mon compte, « Commencer la connexion », « Plus » ;
//   …/federation/connections/new                 « Délivrer une nouvelle connexion fédérée » (federation/NewConnection.jsx : le mode appairage ; …/new/qr, …/new/token) ;
//   …/federation/connections/<id>                une connexion (federation/connections/Connection.jsx) : ses détails,
//                                                la prolonger, son jeton ; la régénérer, la révoquer ;
//   …/federation/connections/pending             « Connexions en attente » (federation/Pending.jsx) : les invitations pas
//                                                encore échangées ; une invitation (federation/pending/Invitation.jsx).
//
// UNE CONNEXION, UN JETON (le porteur, 2026-11-30, au choix posé : « Un jeton par connexion ») : chaque serveur ou
// appareil qui joue ici sous mon compte a la sienne, qui se prolonge, se régénère ou se révoque seule. Elles remplacent
// le jeton unique du compte (chantier 20), ses pages (« Voir mon jeton de connexion », son code d'appairage) et la liste
// « Connexions avec mon jeton ».
//
// CHACUN GÈRE SON PROPRE COMPTE : ses connexions comme ses comptes chez les serveurs fédérés, sur tous ses appareils ;
// l'administrateur n'y voit rien. Ajouter ou retirer un SERVEUR fédéré reste à l'administrateur, dans Réglages ›
// Fédération.

import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { listMyConnections, listMyPendingConnections } from "../../libs/api.js";
import { CLIENT } from "../../libs/client.js";
import { useData } from "../../libs/data.jsx";
import { counted, fact } from "../../libs/format.js";
import SettingsPage, { PROFILE, useSettingsNavigation } from "../SettingsPage.jsx";
import { GuideSection } from "../../bricks/GuideSection.jsx";
import NavRow from "../../bricks/NavRow.jsx";
import { Rows } from "../../bricks/Rows.jsx";
import { Section } from "../../bricks/Section.jsx";
import { atUsername } from "../../globals/accounts.js";

export const FEDERATION = `${PROFILE}/federation`;
export const SERVERS = `${FEDERATION}/servers`;
export const CONNECTIONS = `${FEDERATION}/connections`;
export const NEW_CONNECTION = `${CONNECTIONS}/new`;
export const PENDING_CONNECTIONS = `${CONNECTIONS}/pending`;

// La page de MON COMPTE CHEZ un serveur fédéré : là, et nulle part ailleurs, je m'y connecte ou m'en déconnecte
// (l'engrenage d'un jeu fédéré y renvoie, GameSettings.jsx). Au client de la fédération, qui n'a pas de Profil, la fiche
// du serveur rejoint, qui porte ses comptes (settings/federation/servers/Server.jsx) — `JOINED` de settings/Federation.jsx,
// qui importe ce fichier.
export const federatedAccountPath = (serverId) => `${CLIENT ? "/settings/federation/servers" : SERVERS}/${encodeURIComponent(serverId)}`;

// Le guide de la fédération, au titre qui dit ce que sont un serveur et un compte fédérés, et ce qu'il faut pour jouer.
export const FEDERATION_GUIDES = [["federation", "federated-servers-and-federated-accounts"]];
// LE GUIDE D'UNE CONNEXION : jouer d'un autre serveur, sous ce compte (docs/federation.md).
export const TOKEN_GUIDES = [["federation", "play-on-a-friends-server"]];

// Les durées d'une connexion (chantier 100 ; le porteur, 2026-12-06 : « 2h, 6h, 24h, 72h, 1 semaine, 1 mois, 3 mois,
// 6 mois, 1 an et jusqu'à déconnexion ») — celles que le service des comptes connaît. `signout` n'a pas d'échéance.
export const TOKEN_DURATIONS = ["2h", "6h", "24h", "72h", "1w", "1m", "3m", "6m", "1y", "signout"];
export const durationOptions = (t) => [{ value: "", label: t("members.tokenDurationPick") },
    ...TOKEN_DURATIONS.map((value) => ({ value, label: t(`members.tokenDurations.${value}`) }))];
// Une connexion vaut-elle encore : pas échue. Sans échéance, elle vaut jusqu'à déconnexion.
export const connectionLive = (connection) => Boolean(connection && (connection.expires_at == null || new Date(connection.expires_at) > new Date()));

// Un serveur fédéré, et le nom sous lequel il se montre (son nom, sinon son lien).
export const named = (server) => ({ ...server, name: server.hostname || server.link });

// Les niveaux sous Profil › Fédération, nommés pour le fil d'Ariane même par un lien direct (SettingsPage, `levels`).
export function useLevels() {
    const { t } = useTranslation();

    return { [FEDERATION]: t("settings.items.myFederation.label"), [SERVERS]: t("myFed.servers"), [CONNECTIONS]: t("myFed.connections"),
        [PENDING_CONNECTIONS]: t("myFed.pendingTitle"), [NEW_CONNECTION]: t("myFed.newConnection") };
}

// Mes connexions, et mes invitations en attente : `[]` si le service ne répond pas.
export const loadMyConnections = () => listMyConnections().then((answer) => (answer.ok ? answer.items || [] : []));
export const loadMyPending = () => listMyPendingConnections().then((answer) => (answer.ok ? answer.items || [] : []));

// L'icône d'un appelant qui s'est servi d'une connexion, ou qui a échangé un accès délivré : depuis mon réseau actuel,
// un téléphone, un serveur, un client de la fédération (chantier 100 : une TV, un navigateur). `fallback` : sans sorte.
const CALLER_ICONS = { phone: "bi-phone", server: "bi-hdd-network", client: "bi-tv" };
export const callerIcon = (kind, fallback) => CALLER_ICONS[kind] || fallback;
// Son nom, pour un listing, qui ne montre pas d'icône (chantier 81) : « Serveur », « Téléphone », « GameFlex FE » ; rien
// sans sorte.
export const callerKindName = (t, kind) => (CALLER_ICONS[kind] ? t(`fed.callerKinds.${kind}`) : null);
export const connectionIcon = (row) => (row.here ? "bi-house-check" : callerIcon(row.kind, "bi-plug"));
// QUI ET OÙ (chantier 100, S5 ; le porteur : « il faut savoir chez qui est utilisé le compte ») : « Gino chez
// gameflex-dev » — le nom affiché de la personne, son identifiant à défaut, et le nom de l'appareil ou du serveur.
export const connectionWho = (row) => row.member_name || (row.member ? atUsername(row.member) : "");
export const whoAndWhere = (t, row) => {
    const where = row.name || t("myFed.connectionUnnamed");
    const who = connectionWho(row);

    return who ? t("myFed.whoAt", { who, where }) : where;
};

// LES DEUX LIENS, chacun avec son nombre — les serveurs fédérés de ce GameFlex, mes connexions —, puis le guide.
export default function Federation() {
    const { t } = useTranslation();
    const { open } = useSettingsNavigation();
    const { servers } = useData();
    const [connections, setConnections] = useState(null);

    useEffect(() => {
        let cancelled = false;
        loadMyConnections().then((items) => !cancelled && setConnections(items.length));

        return () => {
            cancelled = true;
        };
    }, []);

    return (
        <SettingsPage title={t("settings.items.myFederation.label")} parent={PROFILE}>
            <Section title={t("myFed.title")} help={t("myFed.help")} sense="modify">
                <Rows>
                    <NavRow id="mf-servers" icon="bi-person-check" label={t("myFed.servers")} help={t("myFed.serversHelp")}
                        value={fact(t("facts.servers"), counted(t, "servers", (servers || []).length))} onOpen={() => open(SERVERS, "mf-servers")} />
                    <NavRow id="mf-connections" icon="bi-plug" label={t("myFed.connections")} help={t("myFed.connectionsHelp")}
                        value={fact(t("myFed.connectionsFact"), counted(t, "connections", connections))} onOpen={() => open(CONNECTIONS, "mf-connections")} />
                </Rows>
            </Section>
            <GuideSection guides={FEDERATION_GUIDES} />
        </SettingsPage>
    );
}
