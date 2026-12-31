// Route : /admin/federation (l'index, `Federation`) ; ce fichier tient aussi ce que les pages de settings/federation/
// partagent.
// GAMEFLEX EX, LE JUMELAGE DE DEUX SERVEURS (chantier 107 ; le porteur, 2026-12-16 : « On fait le jumelage qu'une seule
// fois et les 2 serveurs se partagent les contenus ») — l'échange entre administrateurs, et rien d'autre : jouer chez un
// autre serveur, avec son compte de là-bas, est l'affaire de chaque compte, dans GameFlex FE (le menu,
// GameflexFe.jsx). Un jumelage ne se fait que par code d'appairage, dans les deux sens à la fois. LA MÊME MISE EN
// PAGE QUE GAMEFLEX FE, ses textes à elle (le porteur, 2026-12-17) :
//
//   /admin/federation                  « Les fédérations » (le porteur, 2026-12-22), « Serveurs jumelés », UNE liste et
//                                         rien d'autre : les jumelages, dans les deux sens, et les appareils appairés (un
//                                         téléphone, GameFlex FE), entrants — nés de leur code d'appairage, jusqu'à ce
//                                         qu'ils passent à l'accès d'un compte (chantier 107, étape 5) (« c'est le listing
//                                         serveurs jumelés qui va l'afficher. Quand on clique sur un serveur dans liste on
//                                         ouvre les info et les actions/accès sur ce serveur »), chacun ouvert sur place, sur ses
//                                         gestes (`?open=` ; BandRow, le porteur, 2026-12-29) ; puis le guide ;
//   /admin/discovery                   « Passer en mode découverte », une ligne des Réglages avancés — le mode
//                                         découverte et un code de six chiffres (chantiers 60 et 106) —, avec ce que
//                                         l'autre utilisera chez nous (Discovery.jsx) ;
//   /admin/pairing-code                « Rajouter une fédération », une ligne aussi : le code de l'autre serveur, avec
//                                         son adresse — le jumelage (PairingCode.jsx) ;
//   …/servers/<id>                        un jumelage, en sections d'informations comme l'engrenage d'un jeu (2.8) : le
//                                         serveur, sa machine, ce qu'il partage avec nous, ce que nous partageons avec lui
//                                         (le relais, les fournisseurs de métadonnées) ;
//   …/tokens/<id>                         un appareil appairé : ce que son accès ouvre ;
//   …/<l'un ou l'autre>/<id>/name         son nom.
//
// Une page d'ajout revient à la liste une fois son travail fait ; la liste se relit en s'ouvrant. Une page ouverte par un lien direct
// relit la liste et y cherche son objet.
//
// CE QU'EST UN SERVEUR FÉDÉRÉ SE DIT DANS LES AIDES DES SECTIONS ET DANS « GUIDE » (le porteur, 2026-11-16, 3.1 ; « Il
// faut aussi enlever l'alert dans fédération ») — plus d'encadré `alert` : un serveur fédéré, c'est l'administrateur
// qui l'ajoute, ou qui donne accès au sien. Le compte fédéré, et ce qu'il faut pour jouer, se disent dans le Profil.
//
// LES LISTES LUES EN ASYNCHRONE se feuillettent (Listing ; le porteur, 2026-11-14 : « Rajouter des pagination pour les
// listes asynchrone ») : les serveurs, les jetons, et les invitations en attente.

import React, { useEffect, useState } from "react";
import i18n from "../i18n.js";
import { useTranslation } from "react-i18next";
import { useLocation } from "react-router-dom";
import { BandRow } from "../bricks/BandRow.jsx";
import { ButtonSection, saveState, useFormReply } from "../bricks/ButtonSection.jsx";
import { DangerRow } from "../bricks/DangerRow.jsx";
import { GuideSection } from "../bricks/GuideSection.jsx";
import { InfoRow } from "../bricks/InfoRow.jsx";
import { ItemRow } from "../bricks/ItemRow.jsx";
import { Listing, matching } from "../bricks/Listing.jsx";
import { Loading } from "../bricks/Loading.jsx";
import { MultiSelectRow } from "../bricks/MultiSelectRow.jsx";
import NavRow from "../bricks/NavRow.jsx";
import { Rows } from "../bricks/Rows.jsx";
import { SaveSection } from "../bricks/SaveSection.jsx";
import { Section } from "../bricks/Section.jsx";
import { SwitchRow } from "../bricks/SwitchRow.jsx";
import { TextRow } from "../bricks/TextRow.jsx";
import { fetchExchangeServer, isOutdated, listCatalogTokens, listServerRegistry, removeExchangeServer, revokeCatalogToken } from "../libs/api.js";
import { totalGames } from "../libs/consoles.js";
import { can, useData } from "../libs/data.jsx";
import { counted, dateTime, fact } from "../libs/format.js";
import { openExternal } from "../libs/links.js";
import { useRemoteAdmin } from "../libs/remote-admin.js";
import SettingsPage, { NotFound, useOpenRow, useQueryState, useSettingsNavigation } from "../settings/SettingsPage.jsx";
import { callerKindName, directionMarks, FEDERATION_GUIDES } from "../account/GameflexFe.jsx";
import { RELAY_ICON } from "../globals/icons.js";
import { toast } from "../shell/Toasts.jsx";
import { Form, FormButton, formContext } from "../ui/Forms.jsx";

// Les chemins des pages de la fédération : un jumelage sous JOINED, un appareil appairé sous TOKENS.
// LA FÉDÉRATION DU SERVEUR (GameFlex EX), dans l'administration — le client de la fédération n'en a pas : ses comptes
// fédérés ont les pages de GameFlex FE (chantier 107). FÉDÉRER MES CONTENUS, LE CODE D'APPAIRAGE ET LE VPN sont des
// lignes des Réglages avancés (le porteur, 2026-12-22), leur page juste dessous (Admin.jsx).
export const FEDERATION = "/admin/federation";
export const JOINED = `${FEDERATION}/servers`;
export const TOKENS = `${FEDERATION}/tokens`;
export const at = (sub) => `${FEDERATION}/${sub}`;
// La liste au-dessus d'une page de premier niveau, le code d'appairage et le mode découverte.
export const LIST = "/admin";

// La date et l'heure, celles de toute la page (libs/format.js).
export { dateTime };

// Ce que le listing d'un serveur dit de lui : sa date, sa version, sa machine, ses consoles.
export function describeListing(listing, t, language) {
    if (!listing) {
        return t("fed.noListing");
    }
    const gigabytes = (bytes) => Math.round(bytes / 2 ** 30);
    const machine = listing.machine || {};

    return [
        t("fed.listedAt", { at: dateTime(listing.updatedAt, language) }),
        listing.server?.version && `GameFlex ${listing.server.version}`,
        machine.device, machine.cpu,
        machine.ramBytes && t("fed.ram", { gb: gigabytes(machine.ramBytes) }),
        ...(machine.gpus || []).map((gpu) => (gpu.vramBytes ? t("fed.vram", { name: gpu.name, gb: gigabytes(gpu.vramBytes) }) : gpu.name)),
    ].filter(Boolean).join(" · ");
}

// Les droits d'un jeton émis ici, et leurs noms.
export const scopesOf = (item) => String(item.scopes || "").split(",").map((scope) => scope.trim()).filter(Boolean);
// CE QU'UN JETON PARTAGE EN PLUS DES JEUX (le catalogue, toujours) : l'option du chantier 57, `#719` — les fournisseurs de
// métadonnées (`metadata-providers`) : avec elle, la recherche des fiches d'ici interroge aussi nos comptes IGDB et
// SteamGridDB pour son porteur ; nos clés ne sortent jamais. Coupée par défaut. Un accès ne dit plus ce qu'il laisse
// lancer (chantier 107) : lancer suit les consoles du compte qui joue.
export const PROVIDERS = "metadata-providers";
export const scopesFor = ({ providers }) => ["catalog", ...(providers ? [PROVIDERS] : [])];
// Le sous-titre d'un accès dans la liste : sa date de dernière utilisation, seule (le porteur, 2026-11-16 : « les
// sous-titres des serveurs fédérés ou accès délivrés sont trop verbeux. Mets juste la date ça suffit »).
export const lastUseOf = (item, t, language) => (item.last_used_at ? dateTime(item.last_used_at, language) : t("fed.neverUsed"));

// L'OBJET D'UNE PAGE DE DÉTAIL : celui que la liste a passé (`state[name]`), sinon relu par `load` (un lien
// direct, un rechargement) ; `false` quand il n'existe plus.
export function usePassed(name, id, load) {
    const location = useLocation();
    const passed = location.state?.[name];
    const [item, setItem] = useState(() => (passed && String(passed.id) === id ? passed : undefined));

    useEffect(() => {
        let cancelled = false;

        if (item === undefined) {
            load().then((items) => !cancelled && setItem(items.find((entry) => String(entry.id) === id) || false));
        }

        return () => {
            cancelled = true;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [id]);

    return item;
}

// Une page de détail qui attend son objet, ou ne le trouve plus.
export function Waiting({ item, title, parent }) {
    return (
        <SettingsPage title={title} parent={parent} guides={FEDERATION_GUIDES}>
            {item === false ? <NotFound /> : <Section><Loading /></Section>}
        </SettingsPage>
    );
}

// LES SERVEURS FÉDÉRÉS : la liste, et la ligne d'un serveur — son lien et ce que son listing dit de lui.
// `state` : sa dernière réponse, que le kernel retient sans rien lui demander (`online`, `offline`, `refused`,
// `peerOutdated` ou `selfOutdated` — une autre version de la fédération —, vide).
// `issued` : la moitié du jumelage que nous lui délivrons (ce que nous partageons avec lui).
export const serverRow = (item, known, t, language) => ({ id: item.id, label: item.hostname || item.link, link: item.link,
    listing: describeListing(known?.listing, t, language), facts: known?.listing || null, state: known?.state || "", issued: item.issued || null });

// LES JUMELAGES (GameFlex EX, chantier 107) : les serveurs du registre du service des comptes auxquels nous délivrons
// notre moitié — les autres n'y sont que par des listes FE —, et ce que le kernel en sait (`refreshExchanges` de
// data.jsx).
export const loadServers = (refreshExchanges, t, language) => Promise.all([listServerRegistry(), refreshExchanges()]).then(([registry, known]) => {
    const servers = new Map((known || []).map((server) => [server.id, server]));

    return (registry.ok ? registry.items || [] : []).filter((item) => item.issued).map((item) => serverRow(item, servers.get(item.id), t, language));
});

// LA MARQUE D'UN SERVEUR FÉDÉRÉ APRÈS SON NOM (chantier 100, idée 1 ; le porteur : « un check-circle vert et cross-circle
// rouge. C'est juste pour indiquer ») : verte, il répond et ce qui nous y relie vaut (`linked` : l'accès qu'il nous a
// délivré, notre compte chez lui) ; rouge, il ne répond pas, nous refuse ou parle une autre version de la fédération ;
// rien tant qu'on ne lui a rien demandé.
// LE BOUCLIER VERT, PLUS LE ROND COCHÉ (chantier 107 ; le porteur, 2026-12-16 : « des icônes shield (couleur success) ou x
// (danger) ») — le même partout où un serveur se liste (le panneau du choix du serveur, Shell.jsx).
export const serverMark = (state, linked = true) => ({ shielded: state === "online" && linked,
    crossed: state === "offline" || state === "refused" || isOutdated(state) });

// « UTILISATIONS À DISTANCE » (le porteur, 2026-11-30 : « utilisations à distance (fournisseur de metadata, peut me
// relayer) ») : ce que l'autre serveur utilise chez nous.
export function RemoteRightsSection({ values, set }) {
    const { t } = useTranslation();

    return (
        <Section title={t("fed.remoteUses")} help={t("fed.remoteUsesHelp")} sense="modify">
            <Rows><RemoteRightsRows values={values} set={set} /></Rows>
        </Section>
    );
}

// LA FICHE D'UN ACCÈS, ÉCRITE UNE FOIS (le porteur, 2026-11-26 : « Tu n'as pas fait une fiche commune et un formulaire
// commun […] Le but de la refonte était justement d'éviter de modifier plusieurs endroits juste pour une modification ») :
// ce qu'un accès ouvre, les mêmes lignes, dans le même ordre, avec les mêmes valeurs, vu des deux bouts — `side`
// "issued" (un accès délivré ici : ce qu'il ouvre chez nous) ou "received" (un serveur rejoint : ce que son accès nous
// ouvre) ; seuls les textes d'aide changent de point de vue (`fed.grant.<ligne>.<side>`). Une information de plus
// s'ajoute ICI, et les deux pages l'ont.
// `grants` : `{scopes: [...], relayAllowed, relayed: [noms]}`. Les jeux et leurs métadonnées vont ensemble, par `catalog` (le porteur,
// 2026-11-16 : « La métadonnée vient toujours du serveur ») ; le relais, chantier 83.
// `only` : les lignes à montrer (toutes par défaut) — la page d'un accès délivré n'en garde que les jeux et les
// métadonnées dans « Détails », le reste ayant ses groupes (IssuedTokenSections).
export function AccessGrantRows({ side, grants, onRelayed = null, only = null }) {
    const { t } = useTranslation();
    const shows = (row) => !only || only.includes(row);
    const yesNo = (row, icon, allowed) => (
        <InfoRow key={row} label={grantLabel(t, row, side)} help={grantHelp(t, row, side)} value={t(allowed ? "fed.allowed" : "fed.notAllowed")}
            state={allowed ? "success" : "danger"} />
    );
    const scopes = grants.scopes || [];
    const relayed = grants.relayed || [];

    return (
        <>
            {shows("catalog") && yesNo("catalog", "bi-collection", scopes.includes("catalog"))}
            {shows("metadata") && yesNo("metadata", "bi-card-text", scopes.includes("catalog"))}
            {shows("providers") && yesNo("providers", REMOTE_RIGHTS.providers, scopes.includes(PROVIDERS))}
            {shows("relayAllowed") && yesNo("relayAllowed", REMOTE_RIGHTS.relayAllowed, Boolean(grants.relayAllowed))}
            {/* LEUR NOMBRE, PAS LEURS NOMS (le porteur, 2026-11-26 : « serveurs relayés doit être un listing car on peut en avoir
                un nombre infini ») : la ligne ouvre leur liste, sur sa route (un seul listing par route) — `onRelayed` ; sur
                un accès délivré, son formulaire les liste. */}
            {!shows("relayed") ? null : onRelayed
                ? <NavRow id="fd-grant-relayed" label={grantLabel(t, "relayed", side)} help={grantHelp(t, "relayed", side)}
                    value={relayed.length ? counted(t, "servers", relayed.length) : t("fed.relayedNone")} onOpen={onRelayed} />
                : <InfoRow label={grantLabel(t, "relayed", side)} help={grantHelp(t, "relayed", side)}
                    value={relayed.length ? counted(t, "servers", relayed.length) : t("fed.relayedNone")} />}
        </>
    );
}

// CE QU'ON SAIT D'UN SERVEUR FÉDÉRÉ, ÉCRIT UNE FOIS (le porteur, 2026-11-16, 2.8 : « Le listing des informations du
// serveur fédéré en section comme les fiches des jeux ») : le serveur — son lien, qui s'ouvre dans un autre onglet, sa
// version, la date de son listing, les jeux qu'il prête — et sa machine. La page d'un serveur rejoint (Réglages ›
// Fédération) et celle d'un serveur où je suis connecté (Réglages › Profil › Fédération, chantier 90) les montrent.
// `facts` : la copie de son listing (`server.listing`), nulle tant qu'il n'y en a pas. `dated` : faux pour ce qu'un serveur
// dit de lui sans compte (À propos › Ce serveur), qui ne porte pas la date de son listing.
export function ServerInfoSections({ link, facts, dated = true }) {
    const { t, i18n } = useTranslation();
    const known = facts || {};
    const machine = known.machine || {};
    const gigabytes = (bytes) => (bytes ? t("fed.gigabytes", { gb: Math.round(bytes / 2 ** 30) }) : null);
    const lent = totalGames(useData()?.consoles, known.consoles);

    return (
        <>
            <Section title={t("fed.serverTitle")} help={t("fed.serverHelp")} sense="info">
                <Rows>
                    {/* SON ADRESSE S'OUVRE dans un autre onglet (le porteur, 2026-11-16 : « rend le lien cliquable pour ouvrir
                        dans un nouveau tab la page ») ; dans l'application Android, au navigateur du téléphone (EXTERNAL). */}
                    {/* Sans adresse (À propos › Ce serveur), pas de lien vers lui-même. */}
                    {link && <NavRow id="fd-server-link" label={t("fed.linkLabel")} help={link} opens="link" onOpen={() => openExternal(link)} />}
                    <InfoRow label={t("fed.versionLabel")} value={known.server?.version ? `GameFlex ${known.server.version}` : null} />
                    {dated && <InfoRow label={t("fed.listedLabel")} value={known.updatedAt ? dateTime(known.updatedAt, i18n.language) : t("fed.noListing")} />}
                    <InfoRow label={t("fed.gamesLabel")} value={facts ? t("fed.gamesCount", { count: lent }) : null} />
                </Rows>
            </Section>
            {facts && (
                <Section title={t("fed.machineTitle")} help={t("fed.machineHelp")} sense="info">
                    <Rows>
                        <InfoRow label={t("fed.deviceLabel")} value={machine.device} />
                        <InfoRow label={t("fed.osLabel")} value={machine.os} />
                        <InfoRow label={t("fed.cpuLabel")} value={machine.cpu} />
                        <InfoRow label={t("fed.coresLabel")} value={machine.cores ? String(machine.cores) : null} />
                        <InfoRow label={t("fed.memoryLabel")} value={gigabytes(machine.ramBytes)} />
                        {/* LA CARTE ET SA MÉMOIRE, deux lignes, comme le serveur d'un jeu (le porteur, 2026-11-30 : « on n'a pas l'info
                            sur la carte graphique et mémoire graphique ») : son nom, son fabricant à défaut ; sa mémoire quand le
                            pilote la dit. */}
                        {(machine.gpus || []).map((gpu, index) => (
                            <React.Fragment key={`${gpu.name || gpu.vendor}-${index}`}>
                                <InfoRow label={t("fed.gpuLabel")} value={gpu.name || gpu.vendor} />
                                {gpu.vramBytes ? <InfoRow label={t("fed.vramLabel")} value={gigabytes(gpu.vramBytes)} /> : null}
                            </React.Fragment>
                        ))}
                    </Rows>
                </Section>
            )}
        </>
    );
}

// LES SERVEURS QU'UN SERVEUR REJOINT NOUS RELAIE (chantier 83) : leur identifiant de pair virtuel porte le sien
// (remote.RelayID, -(via × 10⁶ + id)). `[{id, name}]`.
export const relayedThrough = (servers, viaId) => (servers || []).filter((entry) => entry.relayedBy && Math.floor(-entry.id / 1e6) === Number(viaId))
    .map((entry) => ({ id: entry.id, name: entry.hostname || entry.link }));

// LES SERVEURS RELAYÉS, EN LISTE (le porteur, 2026-11-26 : « on peut en avoir un nombre infini ») : cherchés, une page à la
// fois au-delà de dix (Listing). `servers` : `[{id, name}]`. Ceux qu'un serveur rejoint nous relaie, sur leur route
// (admin/federation/servers/Relayed.jsx) ; sur la page d'un accès délivré, son formulaire les liste déjà.
export function RelayedServersSection({ side, servers }) {
    const { t } = useTranslation();
    const [search, setSearch] = useState("");
    const matches = matching(search);
    const shown = servers.filter((server) => matches(server.name));

    return (
        <Section title={grantLabel(t, "relayed", side)} help={grantHelp(t, "relayed", side)} sense="info">
            <Listing items={shown} overall={servers.length} search={search} onSearch={setSearch} placeholder={t("fed.searchServer")} searchKey="fd-relayed-search"
                empty={t("fed.relayedNone")}
                render={(server) => <ItemRow key={server.id} label={server.name} />} />
        </Section>
    );
}

// LES TEXTES D'UNE LIGNE DE LA FICHE, une seule source pour la fiche ET le formulaire : `fed.grant.<ligne>.label`, puis
// `.labelIssued` / `.labelReceived` quand le libellé change de point de vue (le relais), et l'aide `.issued` / `.received`.
// Demandé seulement s'il existe : une clé absente, même avec sa valeur de repli, s'annonce dans la console (i18n.js).
const grantLabel = (t, row, side) => {
    const sided = `fed.grant.${row}.label${side === "issued" ? "Issued" : "Received"}`;

    return t(i18n.exists(sided) ? sided : `fed.grant.${row}.label`);
};
const grantHelp = (t, row, side) => t(`fed.grant.${row}.${side}`);
// Ce que l'autre serveur utilise chez nous, et leur icône : les lignes que le formulaire règle, dans l'ordre de la fiche.
// « Ce serveur peut m'administrer » n'en est plus (le porteur, 2026-12-25) : il est sur la connexion de Fédérer mon compte.
const REMOTE_RIGHTS = { providers: "bi-images", relayAllowed: RELAY_ICON };

// LE FORMULAIRE DES DROITS À DISTANCE, ÉCRIT UNE FOIS : à la création d'un accès (jeton, invitation, code d'appairage) et
// sur sa page (le bouton de sa section) — les mêmes libellés et les mêmes aides que la fiche (`grantLabel`, `grantHelp`,
// côté "issued"). Coupés par défaut. Le relais jamais depuis une page distante : le service des comptes le refuse.
// `set(patch)` ; `only` : les lignes que la page sait enregistrer (toutes par défaut).
export function RemoteRightsRows({ values, set, only = Object.keys(REMOTE_RIGHTS) }) {
    const { t } = useTranslation();
    const remote = useRemoteAdmin();

    return Object.keys(REMOTE_RIGHTS).filter((row) => only.includes(row) && (row === "providers" || !remote)).map((row) => (
        <SwitchRow key={row} id={`fd-right-${row}`} label={grantLabel(t, row, "issued")} help={grantHelp(t, row, "issued")} checked={values[row]}
            onChange={(on) => set({ [row]: on })} />
    ));
}

// LES ACCÈS DÉLIVRÉS AUX APPAREILS : une ligne chacun, qui ouvre sa page.
export const loadTokens = () => listCatalogTokens().then((answer) => (answer.ok ? answer.items || [] : []));

// UN JETON ÉMIS : ce qu'il ouvre, sa dernière utilisation ; partager aussi les fournisseurs de métadonnées (par le bouton
// de sa section). `onScopes(scopes)` → {ok, item, detail}. Le jeton : `{id, label, scopes: "a,b", last_used_at}`. Son nom et le
// révoquer sont sous sa ligne, dans la liste. `title` : le titre de « Détails ».
export function IssuedTokenSections({ token, title = null, onScopes = null, onRelayAllowed = null, onRelayed = null }) {
    const { t, i18n } = useTranslation();
    const remote = useRemoteAdmin();
    const { exchanges, refreshExchanges } = useData();
    // LE RELAIS (chantier 83) : les serveurs jumelés directs, que cet accès peut relayer — un ami qui nous relaie un
    // serveur ne se relaie pas plus loin.
    const direct = (exchanges || []).filter((server) => !server.relayedBy);
    const [current, setCurrent] = useState(null);
    const shown = current || token;
    const shared = { providers: scopesOf(shown).includes(PROVIDERS) };

    // CE QUE CHAQUE SERVEUR PERMET, RELU À L'OUVERTURE (chantier 83) : « Peut me relayer » se règle chez lui, et notre copie
    // de son listing ne le sait qu'à sa prochaine lecture. Une fois, à l'ouverture de la page — jamais en boucle.
    useEffect(() => {
        if (!onRelayed || remote) {
            return;
        }
        Promise.all(direct.map((server) => fetchExchangeServer(server.id))).then(() => refreshExchanges());
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [token.id]);

    // LES UTILISATIONS À DISTANCE, AU CHANGEMENT (`#845`) : ce qui a changé part — les fournisseurs (ses portées), le
    // relais —, la réponse dans un toast (SaveSection) ; le premier refus s'arrête là.
    const saveRights = async (values) => {
        let next = shown;

        if (onScopes && "providers" in values && values.providers !== shared.providers) {
            const scopes = scopesFor({ ...shared, providers: values.providers });
            const answer = await onScopes(scopes);

            if (!answer.ok) {
                return answer;
            }
            next = { ...next, scopes: answer.item?.scopes || scopes.join(",") };
        }

        if (onRelayAllowed && !remote && "relayAllowed" in values && values.relayAllowed !== Boolean(shown.relay_allowed)) {
            const answer = await onRelayAllowed(values.relayAllowed);

            if (!answer.ok) {
                setCurrent(next);

                return answer;
            }
            next = { ...next, relay_allowed: values.relayAllowed };
        }

        setCurrent(next);

        return { ok: true };
    };
    return (
        <>
            {/* DÉTAILS : LES JEUX, LES MÉTADONNÉES, LA DERNIÈRE UTILISATION, et rien d'autre (le porteur, 2026-11-30 : « dans
                détails il faut avoir que "Jeux", "Métadonnées" et "Dernière utilisation". Les autres sont des sections ») —
                les lignes de la fiche commune (AccessGrantRows). */}
            <Section title={title || t("details")} help={t(title ? "fed.issuedHelp" : "fed.tokenDetailsHelp")} sense="info">
                <Rows>
                    <AccessGrantRows side="issued" only={["catalog", "metadata"]} grants={{ scopes: scopesOf(shown) }} />
                    {/* Le libellé dit déjà « Dernière utilisation » : la valeur n'est que la date (chantier 59, P1). */}
                    <InfoRow label={t("fed.lastUseLabel")}
                        value={shown.last_used_at ? dateTime(shown.last_used_at, i18n.language) : t("members.tokenNever")} />
                </Rows>
            </Section>
            {/* UTILISATIONS À DISTANCE — ses fournisseurs de métadonnées, me relayer (le porteur, 2026-11-30). Enregistrées au
                changement (SaveSection, `#845`) ; le relais jamais changé depuis une page distante : le service des comptes le
                refuse à une session venue d'ailleurs. */}
            {(onScopes || (onRelayAllowed && !remote)) && (
                <SaveSection id={`fd-uses-${shown.id}`} title={t("fed.remoteUses")} help={t("fed.remoteUsesHelp")}
                    saved={{
                        ...(onScopes ? { providers: shared.providers } : {}), ...(onRelayAllowed && !remote ? { relayAllowed: Boolean(shown.relay_allowed) } : {}),
                    }}
                    onSave={saveRights}>
                    {(values, set) => (
                        <RemoteRightsRows values={values} set={set} only={[onScopes && "providers", onRelayAllowed && "relayAllowed"].filter(Boolean)} />
                    )}
                </SaveSection>
            )}
            {/* LES SERVEURS RELAYÉS (chantier 83 ; le porteur, 2026-11-26 : « Le mieux ce serait par serveur et non tout
                d'un coup ») : les serveurs fédérés directs, plusieurs à la fois ; grisé, celui qui ne nous permet pas de le
                relayer (« Peut me relayer », sur l'accès qu'il nous a donné). */}
            {onRelayed && !remote && (
                <SaveSection id={`fd-relayed-${shown.id}`} title={t("fed.relayTitle")} help={t("fed.grant.relayed.issued")}
                    saved={{ relayed: (shown.relayed_servers || []).map(String) }}
                    onSave={async (values) => {
                        const ids = values.relayed.map(Number);
                        const answer = await onRelayed(ids);

                        if (answer.ok) {
                            setCurrent({ ...shown, relayed_servers: ids });
                        }

                        return answer;
                    }}>
                    {({ relayed }, set) => (
                        <MultiSelectRow id={`fd-relayed-${shown.id}`} label={t("fed.grant.relayed.label")} value={relayed} onChange={(next) => set({ relayed: next })}
                            options={direct.map((server) => {
                                const allowed = Boolean(server.listing?.relayAllowed);

                                return { value: String(server.id), label: server.hostname || server.link, help: allowed ? fact(t("fed.urlLabel"), server.link) : t("fed.relayNotAllowed"),
                                    disabled: !allowed };
                            })} />
                    )}
                </SaveSection>
            )}
        </>
    );
}

// LES NOMS QU'UNE PAGE « Nom » VIENT D'ENREGISTRER (chantier 106) — `server:<id>`, `token:<id>` : la page rouverte avec
// l'objet qu'on lui avait passé (l'historique) le montre tel qu'il est maintenant.
export const savedNames = new Map();
export const withSavedName = (kind, item, field = "label") => (item && savedNames.has(`${kind}:${item.id}`)
    ? { ...item, [field]: savedNames.get(`${kind}:${item.id}`) } : item);

// LE NOM PRIS DE L'AUTRE, À CHANGER (chantier 106 ; le porteur, 2026-12-10 : « On récupère le nom directement mais on
// garde toujours la possibilité de le changer si on veut ») : la page « Nom » d'un serveur rejoint, d'un accès délivré,
// d'une connexion — un champ, Enregistrer ; enregistré, un toast et retour à sa page. `apply(nom)` rend la réponse du
// service des comptes. `keepEmpty` : un nom vide se garde (un serveur rejoint reprend alors son adresse).
export function NamePage({ title, help, value, parent, levels, guides = null, keepEmpty = false, apply }) {
    const { t } = useTranslation();
    const { back } = useSettingsNavigation();
    const [values, setValues] = useState({ name: value || "" });
    const [pending, setPending] = useState(false);
    const form = formContext(values, setValues);
    const reply = useFormReply(values);
    const name = values.name.trim();
    const changed = name !== (value || "") && (keepEmpty || name !== "");

    return (
        <SettingsPage title={title} parent={parent} levels={levels} guides={guides}>
            <Form props={{ onSubmit: async (event) => {
                event.preventDefault();

                if (!changed || pending) {
                    return;
                }
                reply.clear();
                setPending(true);
                const answer = await apply(name);
                setPending(false);

                if (!answer.ok) {
                    reply.failed(answer.detail || t("settings.actionFailed"));

                    return;
                }
                toast(t("fed.nameSaved"), "success");
                back(parent);
            } }}>
                <Section title={t("fed.nameLabel")} help={help} sense="modify">
                    <Rows>
                        <TextRow id="name" context={form} label={t("fed.nameLabel")} props={{ "data-key": "fd-name", maxLength: 100 }} />
                    </Rows>
                </Section>
                <ButtonSection state={saveState(t, { changed, pending })} reply={reply.view}>
                    <FormButton id="fd-name-save" label={t("settings.save")} isReplaced={changed} pending={pending} />
                </ButtonSection>
            </Form>
        </SettingsPage>
    );
}

// CE QU'ON FAIT D'UN SERVEUR JUMELÉ, SOUS SA LIGNE (BandRow) : ce qu'on sait de lui et ce que chacun partage (sa page), son nom, et le
// retirer — les deux moitiés du jumelage, des deux côtés.
function ServerLinks({ server, onRemoved }) {
    const { t } = useTranslation();
    const { open } = useSettingsNavigation();
    const { refreshExchanges } = useData();
    const page = `${JOINED}/${encodeURIComponent(server.id)}`;

    const remove = async () => {
        const answer = await removeExchangeServer(server.id);

        toast(answer.ok ? t("fed.removed", { name: server.label }) : answer.detail || t("settings.actionFailed"), answer.ok ? "success" : "danger");
        if (answer.ok) {
            await refreshExchanges();
            onRemoved();
        }
    };

    return (
        <>
            <NavRow id="fd-open" label={t("fed.openServer")} help={isOutdated(server.state) ? t(`federation.errors.${server.state}`, { server: server.label }) : t("fed.openServerHelp")}
                blocked={isOutdated(server.state) ? "danger" : null} onOpen={() => open(page, "fd-open", { server })} />
            <NavRow id="fd-name" label={t("fed.nameLabel")} help={server.label} onOpen={() => open(`${page}/name`, "fd-name", { server })} />
            <DangerRow id="fd-remove" label={t("fed.remove")} help={t("fed.removeHelp")} question={`${t("fed.removeConfirm")} ${server.label}`} onConfirm={remove} />
        </>
    );
}

// D'UN APPAREIL APPAIRÉ : ce que son accès ouvre (sa page), son nom, le révoquer.
function TokenLinks({ token, onRevoked }) {
    const { t } = useTranslation();
    const { open } = useSettingsNavigation();
    const page = `${TOKENS}/${token.id}`;

    const revoke = async () => {
        const answer = await revokeCatalogToken(token.id);

        toast(answer.ok ? t("fed.revoked", { name: token.label }) : answer.detail || t("settings.actionFailed"), answer.ok ? "success" : "danger");
        if (answer.ok) {
            onRevoked();
        }
    };

    return (
        <>
            <NavRow id="fd-open" label={t("fed.openToken")} help={t("fed.issuedHelp")} onOpen={() => open(page, "fd-open", { token })} />
            <NavRow id="fd-name" label={t("fed.nameLabel")} help={token.label} onOpen={() => open(`${page}/name`, "fd-name", { token })} />
            <DangerRow id="fd-revoke" label={t("fed.revokeTitle")} help={t("fed.revokeHelp")} question={`${t("fed.revokeConfirm")} ${token.label}`} confirmLabel={t("fed.revoke")} onConfirm={revoke} />
        </>
    );
}

// Route : /admin/federation — GameFlex EX, « Les fédérations » : LA LISTE SEULE, puis le guide (le porteur, 2026-12-22 :
// « dans settings/federation(ex) tu mets presque la même chose: Rajouter une Fédération, Passer en Mode Découverte, VPN,
// Les fédérations ») — passer en mode découverte, rejoindre un autre serveur et le VPN sont des lignes des Réglages
// avancés. Rien sur le jeu chez un autre serveur : c'est GameFlex FE, dans le menu.
export default function Federation() {
    const { t, i18n } = useTranslation();
    const { row, shows, turn, close } = useOpenRow();
    const { capabilities, refreshExchanges } = useData();
    const issues = can(capabilities, "issuesCatalogTokens");
    const [items, setItems] = useState(undefined);
    const [read, update] = useQueryState();

    // LA LISTE, LUE UNE FOIS À L'OUVERTURE : les jumelages (et ce que le kernel en sait), puis les appareils appairés.
    useEffect(() => {
        let cancelled = false;
        Promise.all([loadServers(refreshExchanges, t, i18n.language), issues ? loadTokens() : []]).then(([servers, tokens]) => {
            if (!cancelled) {
                setItems([
                    ...servers.map((server) => ({ key: `srv-${server.id}`, label: server.label, text: `${server.label} ${server.link}`, server })),
                    ...tokens.map((token) => ({ key: `tok-${token.id}`, label: token.label, text: String(token.label || ""), token })),
                ].sort((a, b) => String(a.label).localeCompare(String(b.label))));
            }
        });

        return () => {
            cancelled = true;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [issues]);

    const matches = matching(read("q"));
    const found = (items || []).filter((item) => matches(item.text));
    const gone = (item) => () => {
        close();
        setItems((current) => current.filter((one) => one !== item));
    };
    // UNE LIGNE PAR SORTE : son sens en flèches après le titre, comme GameFlex FE (directionMarks) — les deux, LE JUMELAGE
    // VALANT DANS LES DEUX SENS (le porteur, 2026-12-17 : « dans GameFlex EX, le jumelage c'est du bidirectionnel ») —, puis
    // son adresse (un jumelage), ce qu'il est et sa dernière utilisation (un appareil).
    const render = (item) => (item.server ? (
        <BandRow key={item.key} id={`fd-${item.key}`} label={item.label} help={item.server.link} {...directionMarks("both")} {...serverMark(item.server.state)} {...row(item.key)}>
            <ServerLinks server={item.server} onRemoved={gone(item)} />
        </BandRow>
    ) : (
        <BandRow key={item.key} id={`fd-${item.key}`} label={item.label} {...directionMarks("both")}
            help={[callerKindName(t, item.token.kind), lastUseOf(item.token, t, i18n.language)].filter(Boolean)} {...row(item.key)}>
            <TokenLinks token={item.token} onRevoked={gone(item)} />
        </BandRow>
    ));

    return (
        <SettingsPage title={t("settings.items.federation.label")}>
            <Section title={t("fed.listTitle")} help={t("fed.joinedHelp")} sense="modify">
                <Listing items={found} loading={items === undefined} search={read("q")} onSearch={(q) => update({ q, page: null, open: null })} placeholder={t("fed.serversSearch")}
                    searchKey="fd-search"
                    page={read("page")} onPage={turn} opened={(item) => shows(item.key)}
                    found={t("fed.serversFound", { count: found.length })} empty={t("fed.serversEmpty")} render={render} />
            </Section>
            <GuideSection guides={FEDERATION_GUIDES} />
        </SettingsPage>
    );
}
