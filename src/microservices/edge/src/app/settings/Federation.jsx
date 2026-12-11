// Route : /settings/federation (l'index, `Federation`) ; ce fichier tient aussi ce que les pages de settings/federation/
// partagent.
// LA FÉDÉRATION, CÔTÉ ADMINISTRATEUR : CRÉER LA CONNEXION ENTRE SERVEURS, ET RIEN D'AUTRE (le porteur, 2026-11-16 :
// « Dans Settings/fédération il faut qu'en premier lieu on voit les 2 liens: delivered access et les joined servers » ;
// « dans fédération (admin) c'est pour créer la connexion seulement » — jouer chez un serveur fédéré, avec son compte de
// là-bas, est l'affaire de chaque utilisateur, dans Réglages › Profil › Fédération, MyFederation.jsx) :
//
//   /settings/federation                  « Partage » : « Accès délivrés », « Serveurs rejoints » ; « Commencer le
//                                         partage » : « Délivrer un nouvel accès au serveur », « Rejoindre un serveur » ; « Plus » :
//                                         « Partages en attente » ; puis le guide (le porteur, 2026-11-30) ;
//   …/access                              les accès délivrés (les jetons de catalogue émis ici, si l'hôte en émet,
//                                         `issuesCatalogTokens`) ; « Plus » : « Délivrer un nouvel accès au serveur » (…/new-token :
//                                         le mode appairage — le mode découverte et un code de six chiffres,
//                                         chantiers 60 et 106 — ; ses modes alternatifs …/new-token/qr — une
//                                         invitation — et …/new-token/token — un jeton, montré une seule fois) et « Partages en attente » (…/pending : les invitations pas
//                                         encore échangées) ;
//   …/tokens/<id>                         un accès : ce qu'il ouvre, partager aussi les consoles ou les fournisseurs de
//                                         métadonnées, le révoquer ;
//   …/invitations/<id>                    une invitation en attente : la révoquer ;
//   …/servers                             les serveurs rejoints ; « Plus » : « Rejoindre un serveur » (…/add : son
//                                         code d'appairage, son QR code — une invitation, lien ou image —, ou son jeton
//                                         classique avec son lien, vérifiés avant d'être enregistrés) ;
//   …/servers/<id>                        un serveur, en sections d'informations comme l'engrenage d'un jeu (2.8) : le
//                                         serveur, sa machine, ce que son jeton nous ouvre ; le retirer.
//
// UNE LIGNE DE LISTE N'A PAS DE GESTE (le porteur, 2026-11-13) : elle ouvre la page de ce qu'elle montre,
// où sont ses gestes, chacun dans sa section ; retirer ou révoquer est une ligne de « Danger », en bas de la
// page. Rejoindre, donner accès, « J'ai copié » : des lignes du groupe « Plus », pas des boutons
// (« Les boutons orphelins […] ne doivent pas être des boutons mais des liens » ; 45 et 46 des modèles) ; le
// bouton d'un formulaire est dans l'encadré de son dernier groupe. Les pages se composent des briques de la
// direction C (bricks/). Une page d'ajout revient à la liste une fois son travail fait, une page de détail
// aussi après un retrait ; la liste se relit en s'ouvrant. Une page ouverte par un lien direct relit la liste
// et y cherche son objet.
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
import { ButtonSection, saveState, useFormReply } from "../bricks/ButtonSection.jsx";
import { DangerSection } from "../bricks/DangerSection.jsx";
import { GuideSection } from "../bricks/GuideSection.jsx";
import { InfoRow } from "../bricks/InfoRow.jsx";
import { Listing } from "../bricks/Listing.jsx";
import { Loading } from "../bricks/Loading.jsx";
import NavRow from "../bricks/NavRow.jsx";
import { Rows } from "../bricks/Rows.jsx";
import { SaveSection } from "../bricks/SaveSection.jsx";
import { Section } from "../bricks/Section.jsx";
import { SwitchRow } from "../bricks/SwitchRow.jsx";
import { TextRow } from "../bricks/TextRow.jsx";
import { fetchServer, listCatalogTokens, listInvitations, listServerRegistry } from "../libs/api.js";
import { can, useData } from "../libs/data.jsx";
import { counted, dateTime, fact } from "../libs/format.js";
import { openExternal } from "../libs/links.js";
import { useRemoteAdmin } from "../libs/remote-admin.js";
import SettingsPage, { NotFound, useSettingsNavigation } from "./SettingsPage.jsx";
import { FEDERATION_GUIDES } from "./profile/Federation.jsx";
import { CONSOLE_ICON, RELAY_ICON } from "../globals/icons.js";
import { toast } from "../shell/Shell.jsx";
import { Form, FormButton, formContext } from "../ui/Forms.jsx";

// Les chemins des pages de la fédération.
export const FEDERATION = "/settings/federation";
export const ACCESSES = `${FEDERATION}/access`;
export const PENDING = `${FEDERATION}/pending`;
export const JOINED = `${FEDERATION}/servers`;
export const at = (sub) => `${FEDERATION}/${sub}`;

// Les niveaux sous la Fédération, nommés pour le fil d'Ariane même par un lien direct (SettingsPage, `levels`).
export function useLevels() {
    const { t } = useTranslation();

    return { [ACCESSES]: t("fed.accessesTitle"), [PENDING]: t("fed.pendingTitle"), [JOINED]: t("fed.joinedTitle"), [at("new-token")]: t("fed.newAccess"),
        [at("add")]: t("fed.join") };
}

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
// SteamGridDB pour son porteur ; nos clés ne sortent jamais. Coupée par défaut. Les consoles ne sont plus une portée
// (chantier 66) : chaque accès a sa liste, comme un membre (« Accès aux consoles »).
export const PROVIDERS = "metadata-providers";
export const scopesFor = ({ providers }) => ["catalog", ...(providers ? [PROVIDERS] : [])];
// CE QU'UN ACCÈS LAISSE LANCER, en un mot (chantier 66) : toutes, aucune, ou le nombre de ses droits (« tout le rétro »
// en est un). Nul : non dit.
export const consolesSummary = (granted, t) => {
    if (!Array.isArray(granted)) {
        return null;
    }

    return granted.includes("*") ? t("fed.consolesAll") : granted.length === 0 ? t("fed.consolesNone") : t("fed.consolesSome");
};
// Ce qu'ouvre une invitation (« Jeux · Consoles »), sous elle dans la liste des invitations en attente. Retiré par erreur
// avec les sous-titres des accès (f786ab1d) : la liste des invitations s'effondrait dès qu'une attendait.
export const grantsOf = (item, t) => scopesOf(item).map((scope) => t(`fed.scope.${scope}`, { defaultValue: scope }));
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
    const levels = useLevels();

    return (
        <SettingsPage title={title} parent={parent} levels={levels} guides={FEDERATION_GUIDES}>
            {item === false ? <NotFound /> : <Section><Loading /></Section>}
        </SettingsPage>
    );
}

// LES SERVEURS FÉDÉRÉS : la liste, et la ligne d'un serveur — son lien et ce que son listing dit de lui.
// `state` : sa dernière réponse, que le kernel retient sans rien lui demander (`online`, `offline`, `refused`, vide).
export const serverRow = (item, known, t, language) => ({ id: item.id, label: item.hostname || item.link, link: item.link,
    listing: describeListing(known?.listing, t, language), facts: known?.listing || null, state: known?.state || "" });

export const loadServers = (refreshServers, t, language) => Promise.all([listServerRegistry(), refreshServers()]).then(([registry, known]) => {
    const servers = new Map((known || []).map((server) => [server.id, server]));

    return (registry.ok ? registry.items || [] : []).map((item) => serverRow(item, servers.get(item.id), t, language));
});

// LA MARQUE D'UN SERVEUR FÉDÉRÉ APRÈS SON NOM (chantier 100, idée 1 ; le porteur : « un check-circle vert et cross-circle
// rouge. C'est juste pour indiquer ») : verte, il répond et ce qui nous y relie vaut (`linked` : l'accès qu'il nous a
// délivré, notre compte chez lui) ; rouge, il ne répond pas ou nous refuse ; rien tant qu'on ne lui a rien demandé.
export const serverMark = (state, linked = true) => ({ checked: state === "online" && linked, crossed: state === "offline" || state === "refused" });

// « POUR QUI ? » ET « DROITS À DISTANCE », LES DEUX GROUPES D'UN NOUVEL ACCÈS, écrits une fois pour ses trois méthodes —
// code d'appairage, QR code, jeton classique (le porteur, 2026-11-30 : « les sections "Pour qui ?" et "Droit à
// distance" sont des composants partagés »). Ses consoles se restreignent ensuite sur sa page (chantier 66) : il naît
// avec toutes. `help` : l'aide du premier groupe quand elle dit pourquoi on ne peut pas encore créer. Le bouton suit,
// dans sa propre section (ButtonSection, `#844`).
// `texts` : les aides d'une connexion vers un compte (Profil › Fédération, chantier 90) à la place de celles d'un accès —
// `{section, name}`, des clés de traduction.
export function AccessForWhoSection({ form, help = null, texts = { section: "fed.forWhoSectionHelp", name: "fed.forWhoHelp" } }) {
    const { t } = useTranslation();

    return (
        <Section title={t("fed.forWho")} help={help || t(texts.section)} sense="add">
            <Rows>
                <TextRow id="label" context={form} label={t("fed.accessName")} help={t(texts.name)} props={{ placeholder: t("fed.forWhoPlaceholder"), "data-key": "fd-label" }} />
            </Rows>
        </Section>
    );
}

// DEUX GROUPES (le porteur, 2026-11-30 : « droit à distance (que pour administration à distance), utilisations à
// distance (fournisseur de metadata, peut me relayer) ») : « Droits à distance » — absent d'une page distante, qui ne
// l'accorde jamais — puis « Utilisations à distance ».
export function RemoteRightsSection({ values, set }) {
    const { t } = useTranslation();
    const remote = useRemoteAdmin();

    return (
        <>
            {!remote && (
                <Section title={t("fed.remoteRights")} help={t("fed.remoteRightsHelp")} sense="modify">
                    <Rows><RemoteRightsRows values={values} set={set} only={REMOTE_ADMIN_ROWS} /></Rows>
                </Section>
            )}
            <Section title={t("fed.remoteUses")} help={t("fed.remoteUsesHelp")} sense="modify">
                <Rows><RemoteRightsRows values={values} set={set} only={REMOTE_USE_ROWS} /></Rows>
            </Section>
        </>
    );
}

// LA FICHE D'UN ACCÈS, ÉCRITE UNE FOIS (le porteur, 2026-11-26 : « Tu n'as pas fait une fiche commune et un formulaire
// commun […] Le but de la refonte était justement d'éviter de modifier plusieurs endroits juste pour une modification ») :
// ce qu'un accès ouvre, les mêmes lignes, dans le même ordre, avec les mêmes valeurs, vu des deux bouts — `side`
// "issued" (un accès délivré ici : ce qu'il ouvre chez nous) ou "received" (un serveur rejoint : ce que son accès nous
// ouvre) ; seuls les textes d'aide changent de point de vue (`fed.grant.<ligne>.<side>`). Une information de plus
// s'ajoute ICI, et les deux pages l'ont.
// `grants` : `{scopes: [...], consoles, relayAllowed, relayed: [noms]}` ; `onConsoles` : la ligne des consoles ouvre leur
// page (l'accès délivré, chantier 66). Les jeux et leurs métadonnées vont ensemble, par `catalog` (le porteur,
// 2026-11-16 : « La métadonnée vient toujours du serveur ») ; le relais, chantier 83.
// `only` : les lignes à montrer (toutes par défaut) — la page d'un accès délivré n'en garde que les jeux et les
// métadonnées dans « Détails », le reste ayant ses groupes (IssuedTokenSections).
export function AccessGrantRows({ side, grants, onConsoles = null, onRelayed = null, only = null }) {
    const { t } = useTranslation();
    const shows = (row) => !only || only.includes(row);
    const yesNo = (row, icon, allowed) => (
        <InfoRow key={row} icon={icon} label={grantLabel(t, row, side)} help={grantHelp(t, row, side)} value={t(allowed ? "fed.allowed" : "fed.notAllowed")}
            pill={allowed ? "success" : "danger"} />
    );
    const scopes = grants.scopes || [];
    const consoles = consolesSummary(grants.consoles, t);
    const relayed = grants.relayed || [];

    return (
        <>
            {shows("catalog") && yesNo("catalog", "bi-collection", scopes.includes("catalog"))}
            {shows("metadata") && yesNo("metadata", "bi-card-text", scopes.includes("catalog"))}
            {shows("consoles") && (onConsoles
                ? <NavRow id="fd-grant-consoles" icon={CONSOLE_ICON} label={grantLabel(t, "consoles", side)} help={grantHelp(t, "consoles", side)} value={consoles} onOpen={onConsoles} />
                : <InfoRow icon={CONSOLE_ICON} label={grantLabel(t, "consoles", side)} help={grantHelp(t, "consoles", side)} value={consoles} />)}
            {shows("providers") && yesNo("providers", REMOTE_RIGHTS.providers, scopes.includes(PROVIDERS))}
            {shows("remoteAdmin") && yesNo("remoteAdmin", REMOTE_RIGHTS.remoteAdmin, Boolean(grants.remoteAdmin))}
            {shows("relayAllowed") && yesNo("relayAllowed", REMOTE_RIGHTS.relayAllowed, Boolean(grants.relayAllowed))}
            {/* LEUR NOMBRE, PAS LEURS NOMS (le porteur, 2026-11-26 : « serveurs relayés doit être un listing car on peut en avoir
                un nombre infini ») : la ligne ouvre leur liste, sur sa route (un seul listing par route) — `onRelayed` ; sur
                un accès délivré, son formulaire les liste. */}
            {!shows("relayed") ? null : onRelayed
                ? <NavRow id="fd-grant-relayed" icon={RELAY_ICON} label={grantLabel(t, "relayed", side)} help={grantHelp(t, "relayed", side)}
                    value={relayed.length ? counted(t, "servers", relayed.length) : t("fed.relayedNone")} onOpen={onRelayed} />
                : <InfoRow icon={RELAY_ICON} label={grantLabel(t, "relayed", side)} help={grantHelp(t, "relayed", side)}
                    value={relayed.length ? counted(t, "servers", relayed.length) : t("fed.relayedNone")} />}
        </>
    );
}

// CE QU'ON SAIT D'UN SERVEUR FÉDÉRÉ, ÉCRIT UNE FOIS (le porteur, 2026-11-16, 2.8 : « Le listing des informations du
// serveur fédéré en section comme les fiches des jeux ») : le serveur — son lien, qui s'ouvre dans un autre onglet, sa
// version, la date de son listing, les jeux qu'il prête — et sa machine. La page d'un serveur rejoint (Réglages ›
// Fédération) et celle d'un serveur où je suis connecté (Réglages › Profil › Fédération, chantier 90) les montrent.
// `facts` : la copie de son listing (`server.listing`), nulle tant qu'il n'y en a pas.
export function ServerInfoSections({ link, facts, name = null, onName = null }) {
    const { t, i18n } = useTranslation();
    const known = facts || {};
    const machine = known.machine || {};
    const gigabytes = (bytes) => (bytes ? t("fed.gigabytes", { gb: Math.round(bytes / 2 ** 30) }) : null);
    const lent = Object.values(known.consoles || {}).reduce((total, count) => total + count, 0);

    return (
        <>
            <Section title={t("fed.serverTitle")} help={t("fed.serverHelp")} sense="info">
                <Rows>
                    {/* SON ADRESSE S'OUVRE dans un autre onglet (le porteur, 2026-11-16 : « rend le lien cliquable pour ouvrir
                        dans un nouveau tab la page ») ; dans l'application Android, au navigateur du téléphone (EXTERNAL). */}
                    {/* SON NOM, le sien à l'ajout, changé ici (chantier 106). */}
                    {onName && <NavRow id="fd-server-name" icon="bi-pencil" label={t("fed.nameLabel")} value={name} onOpen={onName} />}
                    <NavRow id="fd-server-link" icon="bi-link-45deg" label={t("fed.linkLabel")} help={link} opens="link" onOpen={() => openExternal(link)} />
                    <InfoRow icon="bi-tag" label={t("fed.versionLabel")} value={known.server?.version ? `GameFlex ${known.server.version}` : null} />
                    <InfoRow icon="bi-clock-history" label={t("fed.listedLabel")} value={known.updatedAt ? dateTime(known.updatedAt, i18n.language) : t("fed.noListing")} />
                    <InfoRow icon="bi-collection-play" label={t("fed.gamesLabel")} value={facts ? t("fed.gamesCount", { count: lent, total: lent.toLocaleString(i18n.language) }) : null} />
                </Rows>
            </Section>
            {facts && (
                <Section title={t("fed.machineTitle")} help={t("fed.machineHelp")} sense="info">
                    <Rows>
                        <InfoRow icon="bi-phone" label={t("fed.deviceLabel")} value={machine.device} />
                        <InfoRow icon="bi-terminal" label={t("fed.osLabel")} value={machine.os} />
                        <InfoRow icon="bi-cpu" label={t("fed.cpuLabel")} value={machine.cpu} />
                        <InfoRow icon="bi-diagram-3" label={t("fed.coresLabel")} value={machine.cores ? String(machine.cores) : null} />
                        <InfoRow icon="bi-memory" label={t("fed.memoryLabel")} value={gigabytes(machine.ramBytes)} />
                        {/* LA CARTE ET SA MÉMOIRE, deux lignes, comme le serveur d'un jeu (le porteur, 2026-11-30 : « on n'a pas l'info
                            sur la carte graphique et mémoire graphique ») : son nom, son fabricant à défaut ; sa mémoire quand le
                            pilote la dit. */}
                        {(machine.gpus || []).map((gpu, index) => (
                            <React.Fragment key={`${gpu.name || gpu.vendor}-${index}`}>
                                <InfoRow icon="bi-gpu-card" label={t("fed.gpuLabel")} value={gpu.name || gpu.vendor} />
                                {gpu.vramBytes ? <InfoRow icon="bi-display" label={t("fed.vramLabel")} value={gigabytes(gpu.vramBytes)} /> : null}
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
// (settings/federation/servers/Relayed.jsx) ; sur la page d'un accès délivré, son formulaire les liste déjà.
export function RelayedServersSection({ side, servers }) {
    const { t } = useTranslation();
    const [search, setSearch] = useState("");
    const needle = search.trim().toLowerCase();
    const shown = servers.filter((server) => !needle || server.name.toLowerCase().includes(needle));

    return (
        <Section title={grantLabel(t, "relayed", side)} help={grantHelp(t, "relayed", side)} sense="info">
            <Listing items={shown} overall={servers.length} search={search} onSearch={setSearch} placeholder={t("fed.searchServer")} searchKey="fd-relayed-search"
                empty={t("fed.relayedNone")}
                render={(server) => <InfoRow key={server.id} icon={RELAY_ICON} label={server.name} />} />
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
// Les droits à distance, et leur icône : les lignes que le formulaire règle, dans l'ordre de la fiche. Deux groupes : le
// droit d'administrer d'ailleurs, puis ce que l'autre serveur utilise chez nous.
const REMOTE_RIGHTS = { providers: "bi-images", remoteAdmin: "bi-person-gear", relayAllowed: RELAY_ICON };
const REMOTE_ADMIN_ROWS = ["remoteAdmin"];
const REMOTE_USE_ROWS = ["providers", "relayAllowed"];

// LE FORMULAIRE DES DROITS À DISTANCE, ÉCRIT UNE FOIS : à la création d'un accès (jeton, invitation, code d'appairage) et
// sur sa page (le bouton de sa section) — les mêmes libellés et les mêmes aides que la fiche (`grantLabel`, `grantHelp`,
// côté "issued"). Coupés par défaut. L'administration et le relais jamais depuis une page distante : le service des
// comptes les refuse. `set(patch)` ; `only` : les lignes que la page sait enregistrer (toutes par défaut).
export function RemoteRightsRows({ values, set, only = Object.keys(REMOTE_RIGHTS) }) {
    const { t } = useTranslation();
    const remote = useRemoteAdmin();

    return Object.keys(REMOTE_RIGHTS).filter((row) => only.includes(row) && (row === "providers" || !remote)).map((row) => (
        <SwitchRow key={row} id={`fd-right-${row}`} label={grantLabel(t, row, "issued")} texts="allowed" help={grantHelp(t, row, "issued")} checked={values[row]}
            onChange={(on) => set({ [row]: on })} />
    ));
}

// LES JETONS ÉMIS ICI, et les invitations en attente : une ligne chacun, qui ouvre sa page.
export const loadTokens = () => listCatalogTokens().then((answer) => (answer.ok ? answer.items || [] : []));
export const loadInvitations = () => listInvitations().then((answer) => (answer.ok ? answer.items || [] : []));
export const invitationKind = (item, t) => (item.kind === "account" ? t("invitations.kindAccount") : grantsOf(item, t));

// UN JETON ÉMIS : ce qu'il ouvre, sa dernière utilisation ; ses consoles (« Accès aux consoles », chantier 66, une page à
// part, `onConsoles`) ; partager aussi les fournisseurs de métadonnées (par le bouton de sa section) ; le révoquer.
// `onScopes(scopes)` → {ok, item, detail} ; `onConsoles()` ouvre la page de ses consoles ;
// `onRevoke()` → {ok, detail} ; `onRevoked`, après. Le jeton : `{id, label, scopes: "a,b", consoles: [...], last_used_at}`.
export function IssuedTokenSections({ token, onName = null, onScopes = null, onConsoles = null, onRemoteAdmin = null, onRelayAllowed = null, onRelayed = null, onRevoke, onRevoked }) {
    const { t, i18n } = useTranslation();
    const remote = useRemoteAdmin();
    const { servers, refreshServers } = useData();
    // LE RELAIS (chantier 83) : les serveurs fédérés directs, que cet accès peut relayer — un ami qui nous relaie un
    // serveur ne se relaie pas plus loin.
    const direct = (servers || []).filter((server) => !server.relayedBy);
    const [current, setCurrent] = useState(null);
    const shown = current || token;
    const shared = { providers: scopesOf(shown).includes(PROVIDERS) };

    // CE QUE CHAQUE SERVEUR PERMET, RELU À L'OUVERTURE (chantier 83) : « Peut me relayer » se règle chez lui, et notre copie
    // de son listing ne le sait qu'à sa prochaine lecture. Une fois, à l'ouverture de la page — jamais en boucle.
    useEffect(() => {
        if (!onRelayed || remote) {
            return;
        }
        Promise.all(direct.map((server) => fetchServer(server.id))).then(() => refreshServers());
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [token.id]);

    // LES DROITS À DISTANCE, AU CHANGEMENT (`#845`) : ce qui a changé part — les fournisseurs (ses portées),
    // l'administration à distance —, la réponse dans un toast (SaveSection) ; le premier refus s'arrête là.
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

        if (onRemoteAdmin && !remote && "remoteAdmin" in values && values.remoteAdmin !== Boolean(shown.remote_admin)) {
            const answer = await onRemoteAdmin(values.remoteAdmin);

            if (!answer.ok) {
                setCurrent(next);

                return answer;
            }
            next = { ...next, remote_admin: values.remoteAdmin };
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
            <Section title={t("details")} help={t("fed.tokenDetailsHelp")} sense="info">
                <Rows>
                    {/* SON NOM, celui du serveur qui a échangé le code d'appairage, changé ici (chantier 106). */}
                    {onName && <NavRow id={`fd-token-name-${shown.id}`} icon="bi-pencil" label={t("fed.nameLabel")} value={shown.label} onOpen={onName} />}
                    <AccessGrantRows side="issued" only={["catalog", "metadata"]} grants={{ scopes: scopesOf(shown) }} />
                    {/* Le libellé dit déjà « Dernière utilisation » : la valeur n'est que la date (chantier 59, P1). */}
                    <InfoRow icon="bi-clock-history" label={t("fed.lastUseLabel")}
                        value={shown.last_used_at ? dateTime(shown.last_used_at, i18n.language) : t("members.tokenNever")} />
                </Rows>
            </Section>
            {/* ACCÈS AUX CONSOLES (chantier 66) : sa ligne ouvre leur page. */}
            {onConsoles && (
                <Section title={grantLabel(t, "consoles", "issued")} help={grantHelp(t, "consoles", "issued")} sense="modify">
                    <Rows>
                        <AccessGrantRows side="issued" only={["consoles"]} onConsoles={onConsoles} grants={{ consoles: shown.consoles }} />
                    </Rows>
                </Section>
            )}
            {/* DROITS À DISTANCE — l'administration de ce serveur depuis celui qui tient l'accès (chantier 73), accordée ACCÈS
                PAR ACCÈS, coupée par défaut (le porteur, 2026-11-20 : « je ne veux pas que ma smart TV puisse avoir la
                possibilité de faire du remote admin ») — puis UTILISATIONS À DISTANCE — ses fournisseurs de métadonnées, me
                relayer (le porteur, 2026-11-30). Enregistrés au changement (SaveSection, `#845`) ; jamais changés depuis une page distante :
                le service des comptes les refuse à une session venue d'ailleurs. */}
            {onRemoteAdmin && !remote && (
                <SaveSection id={`fd-admin-${shown.id}`} title={t("fed.remoteRights")} help={t("fed.remoteRightsHelp")}
                    saved={{ remoteAdmin: Boolean(shown.remote_admin) }} onSave={saveRights}>
                    {(values, set) => <RemoteRightsRows values={values} set={set} only={REMOTE_ADMIN_ROWS} />}
                </SaveSection>
            )}
            {(onScopes || (onRelayAllowed && !remote)) && (
                <SaveSection id={`fd-uses-${shown.id}`} title={t("fed.remoteUses")} help={t("fed.remoteUsesHelp")}
                    saved={{ ...(onScopes ? { providers: shared.providers } : {}), ...(onRelayAllowed && !remote ? { relayAllowed: Boolean(shown.relay_allowed) } : {}) }}
                    onSave={saveRights}>
                    {(values, set) => (
                        <RemoteRightsRows values={values} set={set} only={[onScopes && "providers", onRelayAllowed && "relayAllowed"].filter(Boolean)} />
                    )}
                </SaveSection>
            )}
            {/* LES SERVEURS RELAYÉS (chantier 83 ; le porteur, 2026-11-26 : « Le mieux ce serait par serveur et non tout
                d'un coup ») : un interrupteur par serveur fédéré direct ; grisé quand ce serveur ne nous permet pas de le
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
                    }}
                    list={{
                        items: direct, textOf: (server) => server.hostname || server.link || "", placeholder: t("fed.searchServer"),
                        render: (server, values, set) => {
                            const id = String(server.id);
                            const allowed = Boolean(server.listing?.relayAllowed);

                            return (
                                <SwitchRow key={id} id={`fd-relayed-${shown.id}-${id}`} label={server.hostname || server.link}
                                    help={allowed ? fact(t("fed.urlLabel"), server.link) : t("fed.relayNotAllowed")} checked={values.relayed.includes(id)} disabled={!allowed}
                                    onChange={(on) => set({ relayed: on ? [...values.relayed, id] : values.relayed.filter((one) => one !== id) })} />
                            );
                        },
                    }} />
            )}
            <DangerSection id={`fd-rev-${shown.id}`} help={t("fed.revokeHelp")} label={t("fed.revokeTitle")} confirmLabel={t("fed.revoke")} question={`${t("fed.revokeConfirm")} ${shown.label}`}
                onConfirm={async () => {
                    const answer = await onRevoke();
                    toast(answer.ok ? t("fed.revoked", { name: shown.label }) : answer.detail || t("settings.actionFailed"), answer.ok ? "success" : "danger");

                    if (answer.ok) {
                        onRevoked();
                    }
                }} />
        </>
    );
}

// Les consoles qu'une page d'accès vient d'enregistrer (chantier 66) : la page de l'accès, rouverte avec le jeton qu'on
// lui avait passé, les montre telles qu'elles sont maintenant.
export const savedConsoles = new Map();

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

// Route : /settings/federation — le partage, le commencer, ce qui attend, et le guide.
// /settings/federation : LES DEUX BOUTS DU PARTAGE d'abord (le porteur, 2026-11-16 : « en premier lieu on voit les 2
// liens » ; « on voit les amis avec qui on a partagé nos jeux et consoles et on voit aussi les amis qui nous ont partagé
// leurs jeux et consoles ») — les accès délivrés (si l'hôte en émet : un serveur, un téléphone aussi depuis `#756`), les
// serveurs rejoints —, chacun avec son nombre ; puis « Commencer le partage » — créer un nouvel accès, rejoindre un
// serveur — et « Plus » — les partages en attente (le porteur, 2026-11-30 : « nouvelle section après la section
// "Partagés", section : "Commencer le partage" avec "créer un nouvel accès" et "rejoindre un serveur". Puis la section
// "Plus" avec "Partages en attente" ») ; puis le guide. Le mode découverte est dans « Délivrer un nouvel accès au serveur », avec le
// code d'appairage qu'il permet. Rien sur le jeu chez un ami : c'est le Profil.
export default function Federation() {
    const { t } = useTranslation();
    const { open } = useSettingsNavigation();
    const { capabilities, servers } = useData();
    const issues = can(capabilities, "issuesCatalogTokens");
    const joined = (servers || []).length;
    const [delivered, setDelivered] = useState(null);
    const [pending, setPending] = useState(null);

    useEffect(() => {
        let cancelled = false;

        if (issues) {
            Promise.all([loadTokens(), loadInvitations()]).then(([tokens, invitations]) => {
                if (!cancelled) {
                    setDelivered(tokens.length);
                    setPending(invitations.length);
                }
            });
        }

        return () => {
            cancelled = true;
        };
    }, [issues]);

    return (
        <SettingsPage title={t("settings.items.federation.label")}>
            <Section title={t("fed.connectionTitle")} help={t(issues ? "fed.connectionHelp" : "fed.connectionHelpJoinOnly")} sense="modify">
                <Rows>
                    {issues && <NavRow id="fd-accesses" icon="bi-key" label={t("fed.accessesTitle")} help={t("fed.accessesHelp")} value={fact(t("facts.accesses"), counted(t, "accesses", delivered))}
                        onOpen={() => open(ACCESSES, "fd-accesses")} />}
                    <NavRow id="fd-joined" icon="bi-lightning-charge" label={t("fed.joinedTitle")} help={t("fed.joinedHelp")} value={fact(t("facts.servers"), counted(t, "servers", joined))}
                        onOpen={() => open(JOINED, "fd-joined")} />
                </Rows>
            </Section>
            {/* CRÉER UN ACCÈS, SANS CONDITION (le porteur, 2026-11-25 : « créer un accès classique n'a pas besoin de discovery
                mode ») ; le code d'appairage, qui en a besoin, est l'une de ses méthodes. */}
            <Section title={t("fed.startTitle")} help={t(issues ? "fed.startHelp" : "fed.startHelpJoinOnly")} sense="add">
                <Rows>
                    {issues && <NavRow id="fd-new" icon="bi-key" label={t("fed.newAccess")} help={t("fed.newAccessHelp")}
                        onOpen={() => open(`${FEDERATION}/new-token`, "fd-new")} />}
                    <NavRow id="fd-join" icon="bi-box-arrow-in-right" label={t("fed.join")} help={t("fed.joinHelp")} onOpen={() => open(`${FEDERATION}/add`, "fd-join")} />
                </Rows>
            </Section>
            {issues && (
                <Section title={t("more")} help={t("fed.pendingMoreHelp")} sense="add">
                    <Rows>
                        <NavRow id="fd-pending" icon="bi-qr-code" label={t("fed.pendingTitle")} help={t("fed.pendingHelp")} value={fact(t("facts.accesses"), counted(t, "accesses", pending))}
                            onOpen={() => open(PENDING, "fd-pending")} />
                    </Rows>
                </Section>
            )}
            {/* JOUER SUR LES CONSOLES D'UN AMI N'EST PAS ICI (le porteur, 2026-11-16) : Réglages › Profil › Fédération. */}
            <GuideSection guides={FEDERATION_GUIDES} />
        </SettingsPage>
    );
}
