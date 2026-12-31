// Route : /account/gameflex-fe — GAMEFLEX FE (chantier 90, puis 107), UNE ENTRÉE DU MENU (le porteur, 2026-12-17 :
// « dans "Mon compte" il faut retirer le GameFlex FE. GameFlex FE sera dans le menu, dans la section "Serveur Fédéré" et
// remplace le texte "Changer de serveur" ») — LA MÊME MISE EN PAGE QUE GAMEFLEX EX, ses textes à elle :
//
//   /account/gameflex-fe                        « Serveurs rejoints », UNE liste de connexions (« le listing affichera
//                                                les connexions entrants (quand on rejoint un serveur) et sortants (quand
//                                                on passe en mode appairage) ») : ENTRANTES, les entrées de ma liste FE,
//                                                où je joue avec mon compte de là-bas — UNE PAR COMPTE FÉDÉRÉ (le porteur,
//                                                2026-12-23), « gameflex-dev — gino » ; SORTANTES, les serveurs et les
//                                                appareils qui jouent ici avec le mien ; un serveur des deux côtés n'a
//                                                qu'une ligne, ses deux flèches. Une ligne s'ouvre sur place (`?open=` ;
//                                                BandRow, le porteur, 2026-12-29), sur ce qu'on en fait : l'explorer, mon compte
//                                                là-bas, m'en déconnecter ; le code PIN d'une connexion, son nom, la révoquer.
//                                                LA LISTE SEULE, puis le guide (le porteur, 2026-12-22 : « Dans
//                                                /account/gameflex-fe tu peux mettre que la liste du coup ») : « Rajouter un
//                                                compte fédéré » et « Fédérer mon compte » sont des entrées de Mon compte ›
//                                                Fédération, à côté de Mes fédérations ;
//   /account/pairing-code                        rajouter un compte fédéré (gameflex-fe/servers/Add.jsx) : l'adresse de
//                                                son serveur, le nom du compte et le code de son « Fédérer mon compte » ;
//   …/gameflex-fe/servers/<id>                   moi chez un serveur (gameflex-fe/servers/Server.jsx) : ce qu'on sait de lui,
//                                                sous quel compte j'y joue ; ma connexion refusée, de quoi m'y reconnecter ;
//   /account/discovery                           « Fédérer mon compte » (gameflex-fe/NewConnection.jsx) ;
//   …/gameflex-fe/connections/<id>               une connexion sortante (gameflex-fe/connections/Connection.jsx) : si elle
//                                                exige mon code PIN de fédération, ce qu'elle permet, qui s'en sert.
//
// UNE CONNEXION, UN JETON (le porteur, 2026-11-30, au choix posé : « Un jeton par connexion ») : chaque serveur ou
// appareil qui joue ici sous mon compte a la sienne, née du code de « Fédérer mon compte », qui se révoque seule. Elle n'a
// pas d'échéance (chantier 107) : elle dure jusqu'à sa révocation. Le QR code, le jeton unique et l'OTP sont partis.
//
// CHACUN GÈRE SON PROPRE COMPTE : ses connexions comme ses serveurs fédérés, sur tous ses appareils ; l'administrateur
// n'y voit rien. Depuis le chantier 107, chaque compte ajoute lui-même ses serveurs (le porteur, 2026-12-16 : « Chaque
// compte aura sa liste de FE propre à lui ») ; Réglages › GameFlex EX ne garde que le jumelage entre administrateurs.

import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { listMyConnections, listMyFederatedAccounts, revokeMyConnection } from "../libs/api.js";
import { forgetFederationAccount, unusableNotice, unusableServer, useFederationSession } from "../libs/federation.js";
import { CLIENT } from "../libs/client.js";
import { useData } from "../libs/data.jsx";
import { since } from "../libs/format.js";
import SettingsPage, { useOpenRow, useQueryState, useSettingsNavigation } from "../settings/SettingsPage.jsx";
import { toast } from "../shell/Toasts.jsx";
import { BandRow } from "../bricks/BandRow.jsx";
import { DangerRow } from "../bricks/DangerRow.jsx";
import { GuideSection } from "../bricks/GuideSection.jsx";
import { Listing, matching } from "../bricks/Listing.jsx";
import NavRow from "../bricks/NavRow.jsx";
import { pill } from "../bricks/Pill.jsx";
import { Rows } from "../bricks/Rows.jsx";
import { Section } from "../bricks/Section.jsx";
import { useAlert } from "../bricks/use-confirm.jsx";
import { goToPath } from "../libs/server-route.js";
import { lastTabPath } from "../libs/tabs.js";
import { serverMark } from "../admin/Federation.jsx";

// ÉCRITE EN ENTIER : ce module est lu pendant l'évaluation de SettingsPage.jsx (SettingsPage → Shell.jsx → Menu.jsx →
// ici), avant que ses constantes n'y existent (chantier 107).
export const FEDERATION = "/account/gameflex-fe";
const SERVERS = `${FEDERATION}/servers`;
export const CONNECTIONS = `${FEDERATION}/connections`;

// La page de MON COMPTE CHEZ un serveur fédéré : là, et nulle part ailleurs, je m'y connecte ou m'en déconnecte
// (l'engrenage d'un jeu fédéré y renvoie, GameSettings.jsx) — au client de la fédération aussi, une entrée par compte.
export const federatedAccountPath = (serverId) => `${SERVERS}/${encodeURIComponent(serverId)}`;

// Le guide de la fédération, à « How it works » : ce que partagent EX (le jumelage) et FE (le compte fédéré).
export const FEDERATION_GUIDES = [["federation", "how-it-works"]];
// LE GUIDE D'UNE CONNEXION : jouer d'un autre serveur, sous ce compte (docs/federation.md).
export const TOKEN_GUIDES = [["federation", "play-on-a-friends-server-federate-your-account"]];

// Un serveur fédéré, et le nom sous lequel il se montre (son nom, sinon son lien ; celui d'une entrée de ma liste FE dit
// son compte, libs/api.js `entryNamed`).
export const named = (server) => ({ ...server, name: server.hostname || server.link });

// Mes connexions : `[]` si le service ne répond pas.
const loadMyConnections = () => listMyConnections().then((answer) => (answer.ok ? answer.items || [] : []));

// Le nom de la sorte d'un appelant qui s'est servi d'une connexion, ou qui a échangé un accès délivré : « Serveur », « Téléphone »,
// « GameFlex FE » (une TV, un navigateur ; chantier 100) ; rien sans sorte.
const CALLERS = ["phone", "server", "client"];
export const callerKindName = (t, kind) => (CALLERS.includes(kind) ? t(`fed.callerKinds.${kind}`) : null);

// LE SENS D'UNE CONNEXION (le porteur, 2026-12-17, revenant sur sa première définition : « les connexions entrants (quand
// on rejoindre un serveur) et sortants (quand on passe en mode appairage) ») — `out`, `in`, `both` —, en flèches juste
// après le titre de sa ligne (« les icônes diagonale haut-droit pour sortant couleur success et diagonale bas-gauche
// couleur primary pour entrant », Marks de RowText.jsx) : les props d'une NavRow. GameFlex FE et GameFlex EX les mettent
// de la même façon ; un jumelage d'EX vaut dans les deux sens.
export const directionMarks = (way) => ({ outgoing: way !== "in", incoming: way !== "out" });

// SA DERNIÈRE UTILISATION, en sous-titre (le porteur, 2026-12-17 : « en sous-titre tu mets l'état […] - il y a ... ») :
// « il y a … », « jamais utilisée » avant le premier usage. UNE CONNEXION SORTANTE dit d'abord si elle exige mon code PIN
// de fédération (chantier 107) — une connexion n'expire plus : c'est son seul état.
const lastUse = (t, lastUsedAt, language) => (lastUsedAt ? since(lastUsedAt, language) : t("fed.neverUsed"));
export const connectionState = (t, pinRequired, lastUsedAt, language) => [pill(t(pinRequired ? "myFed.pinOn" : "myFed.pinOff"), pinRequired ? "success" : "danger"),
    lastUse(t, lastUsedAt, language)];

// LA CONNEXION SORTANTE D'UN SERVEUR DE MA LISTE : celle dont il s'est servi en dernier, sous son nom de serveur — il joue
// ici avec mon compte, et moi chez lui avec le mien : la même ligne, dans les deux sens.
const outgoingOf = (server, connections) => {
    const hostname = server.serverHostname ?? server.hostname;

    return hostname ? (connections || []).find((row) => row.last_connection?.kind === "server" && row.last_connection.name === hostname) || null : null;
};

// « EXPLORER CE SERVEUR » (le porteur, 2026-12-17 : « Pour ce qui est connexion entrant, on aura un lien de plus
// "Exploiter ce serveur" qui va donc remplacer "changer de serveur" » ; au choix posé : « Explorer ce serveur ») : ses
// consoles et ses jeux, sur le dernier onglet ouvert (libs/tabs.js). Grisé quand on l'explore déjà ; on en revient par Mon compte ›
// Changer de serveur. HORS LIGNE, il ne s'explore pas (le porteur, 2026-12-16 : « Ça évitera qu'on
// change pour un serveur hors ligne ») : sa ligne le dit au bas de l'écran, et l'on reste où l'on est.
function ExploreRow({ server }) {
    const { t } = useTranslation();
    const { explores } = useData();
    const alert = useAlert();
    const offline = unusableServer(server);

    return (
        <NavRow id="mf-explore" label={t("myFed.explore")} crossed={offline} opens={offline ? "info" : "page"} disabled={!server.code || explores(server.id)}
            help={t(explores(server.id) ? "myFed.explored" : "myFed.exploreHelp", { server: server.name })}
            onOpen={() => (offline ? alert(unusableNotice(t, server)) : goToPath(server.code, lastTabPath()))} />
    );
}

// ME DÉCONNECTER DE CE SERVEUR (chantier 107 ; le porteur, 2026-12-16 : « settings/account/logout permet de se déconnecter chez le serveur
// fédéré seulement. Tandis que menu/logout c'est pour se déconnecter de Mon GameFlex ») : mon jeton de là-bas s'oublie ici, et se révoque chez
// lui quand il répond ; le serveur principal reste connecté. Le serveur quitte ma liste, qui ne garde que ceux où je suis connecté. Sous sa ligne, et
// sur sa page.
export function SignOutRow({ server, onDone }) {
    const { t } = useTranslation();
    const { refreshServers } = useData();
    const [pending, setPending] = useState(false);

    const signOut = async () => {
        setPending(true);
        const { ok, revoked } = await forgetFederationAccount(server.id);
        setPending(false);
        toast(ok ? t(revoked ? "myFed.signedOut" : "myFed.signedOutNotRevoked", { server: server.name }) : t("settings.actionFailed"), ok ? "success" : "danger");

        if (ok) {
            await refreshServers();
            onDone();
        }
    };

    return <DangerRow id="mf-sign-out" opens="confirm" label={t("myFed.signOut")} help={t("myFed.signOutHelp", { server: server.name })} question={t("myFed.signOutConfirm", { server: server.name })}
        pending={pending} onConfirm={signOut} />;
}

// CE QU'ON FAIT D'UN SERVEUR OÙ JE JOUE, SOUS SA LIGNE (BandRow ; le porteur, 2026-12-29) : l'explorer ; sa page — mon compte là-bas, ou de quoi
// m'y reconnecter quand il le refuse, et ce qu'on sait de lui — ; sa connexion sortante s'il joue aussi ici avec mon compte (`children`,
// ConnectionLinks) ; m'en déconnecter.
function ServerLinks({ server, onLeft, children }) {
    const { t } = useTranslation();
    const { open } = useSettingsNavigation();
    const { session, code, loading } = useFederationSession(server.id);
    const refused = !loading && !session && Boolean(code);

    return (
        <>
            <ExploreRow server={server} />
            <NavRow id="mf-account" label={t(refused ? "menu.signIn" : "myFed.accountTitle")} blocked={refused ? "warning" : null}
                help={session ? t("federation.playingAtHelp", { server: server.name, name: session.displayName || session.username })
                    : t(refused ? "federation.tokenRefusedHelp" : "myFed.accountHelp", { server: server.name })}
                onOpen={() => open(federatedAccountPath(server.id), "mf-account")} />
            {children}
            <SignOutRow server={server} onDone={onLeft} />
        </>
    );
}

// D'UNE CONNEXION VERS MON COMPTE : sa page — son code PIN, ce qu'elle permet, qui s'en sert —, son nom, la révoquer. Les autres connexions
// n'en savent rien.
function ConnectionLinks({ connection, onRevoked }) {
    const { t } = useTranslation();
    const { open } = useSettingsNavigation();
    const page = `${CONNECTIONS}/${encodeURIComponent(connection.id)}`;

    const revoke = async () => {
        const answer = await revokeMyConnection(connection.id);

        toast(answer.ok ? t("myFed.revoked", { label: connection.label }) : answer.detail || t("settings.actionFailed"), answer.ok ? "success" : "danger");
        if (answer.ok) {
            onRevoked();
        }
    };

    return (
        <>
            <NavRow id="mf-connection" label={t("myFed.openConnection")} help={t("myFed.openConnectionHelp")} onOpen={() => open(page, "mf-connection", { connection })} />
            <NavRow id="mf-connection-name" label={t("fed.nameLabel")} help={connection.label} onOpen={() => open(`${page}/name`, "mf-connection-name")} />
            <DangerRow id="mf-revoke" label={t("myFed.revoke")} help={t("myFed.revokeHelp")} question={t("myFed.revokeConfirm", { label: connection.label })} onConfirm={revoke} />
        </>
    );
}

// LA LISTE, LUE UNE FOIS À L'OUVERTURE : mes serveurs (data.jsx), mon compte chez chacun (sa dernière utilisation) et mes
// connexions sortantes — le service des comptes, jamais les jetons. `undefined` tant qu'elle se lit. Rend `[lignes, retirer(clé)]`.
function useJoined() {
    const { servers } = useData();
    const [read, setRead] = useState(undefined);

    useEffect(() => {
        let cancelled = false;
        Promise.all([listMyFederatedAccounts(), loadMyConnections()]).then(([accounts, connections]) => {
            if (!cancelled) {
                setRead({ accounts: new Map((accounts.ok ? accounts.items || [] : []).map((item) => [String(item.server_id), item])), connections });
            }
        });

        return () => {
            cancelled = true;
        };
    }, []);

    const drop = (id) => setRead((current) => ({ ...current, connections: current.connections.filter((row) => row.id !== id) }));

    if (!read) {
        return [undefined, drop];
    }
    const matched = new Set();
    const rows = (servers || []).map(named).map((server) => {
        const outgoing = outgoingOf(server, read.connections);

        if (outgoing) {
            matched.add(outgoing.id);
        }

        return { key: `srv-${server.id}`, label: server.name, text: `${server.name} ${server.link}`, server, outgoing, account: read.accounts.get(String(server.id)) };
    });

    return [[
        ...rows,
        ...read.connections.filter((row) => !matched.has(row.id)).map((connection) => ({ key: `con-${connection.id}`, label: connection.label, text: connection.label, connection })),
    ].sort((a, b) => String(a.label).localeCompare(String(b.label))), drop];
}

// GAMEFLEX FE : « Serveurs rejoints », puis le guide. UNE LIGNE PAR SORTE : son sens en flèches après le titre, puis son état et sa dernière
// utilisation ; elle s'ouvre sur ses gestes (`?open=`).
export default function Federation() {
    const { t, i18n } = useTranslation();
    const { open } = useSettingsNavigation();
    const [read, update] = useQueryState();
    const { row, shows, turn, close } = useOpenRow();
    const [rows, drop] = useJoined();
    const matches = matching(read("q"));

    const links = (connection) => <ConnectionLinks connection={connection} onRevoked={() => {
        close();
        drop(connection.id);
    }} />;
    const render = ({ key, server, outgoing, account, connection }) => (server ? (
        <BandRow key={key} id={`mf-${key}`} label={server.name} {...directionMarks(outgoing ? "both" : "in")} {...serverMark(server.state)}
            help={CLIENT ? null : lastUse(t, account?.last_used_at, i18n.language)} {...row(key)}>
            <ServerLinks server={server} onLeft={close}>{outgoing && links(outgoing)}</ServerLinks>
        </BandRow>
    ) : (
        <BandRow key={key} id={`mf-${key}`} label={connection.label} {...directionMarks("out")}
            help={connectionState(t, connection.pin_required, connection.last_connection?.last_used_at, i18n.language)} {...row(key)}>{links(connection)}</BandRow>
    ));

    return (
        <SettingsPage title={t("settings.items.gameflexFe.label")} lead={CLIENT ? t("settings.items.gameflexFe.clientHelp") : undefined}>
            <Section title={t("myFed.listTitle")} help={t(CLIENT ? "myFed.serversListClientHelp" : "myFed.serversListHelp")} sense="modify">
                <Listing items={(rows || []).filter((item) => matches(item.text))} loading={rows === undefined} empty={t(CLIENT ? "myFed.serversClientEmpty" : "myFed.serversEmpty")}
                    search={read("q")} onSearch={(q) => update({ q, page: null, open: null })} placeholder={t("myFed.serversSearch")} page={read("page")} onPage={turn}
                    opened={(item) => shows(item.key)}
                    render={render} />
            </Section>
            {/* AU CLIENT DE LA FÉDÉRATION, CETTE PAGE EST L'ACCUEIL tant qu'aucun serveur ne répond (index.js) : on en rejoint un d'ici. */}
            {CLIENT && (
                <Section title={t("more")} help={t("myFed.moreHelp")} sense="modify">
                    <Rows>
                        <NavRow id="mf-add" label={t("settings.items.pairingCode.label")} help={t("settings.items.pairingCode.help")} onOpen={() => open("/account/pairing-code", "mf-add")} />
                    </Rows>
                </Section>
            )}
            <GuideSection guides={FEDERATION_GUIDES} />
        </SettingsPage>
    );
}
