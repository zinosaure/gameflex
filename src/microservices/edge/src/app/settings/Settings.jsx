import React, { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { Navigate, Route, Routes } from "react-router-dom";
import { can, useAuth, useData } from "../libs/data.jsx";
import { returnToAppHome } from "../libs/api.js";
import { REMOTE_PAGES } from "../libs/remote-admin.js";
import { CLIENT } from "../libs/client.js";
import { openExternal } from "../libs/links.js";
import { useServerUpdate } from "../libs/server-update.js";
import { toast } from "../shell/Toasts.jsx";
import { SettingsBands } from "./SettingsPage.jsx";
import { SETTINGS_ROUTES, settingsPath } from "../globals/routes.js";
import { IndexedRoute } from "../globals/settings-index.js";
import SecurityPinGate, { GUARDED_ENTRIES } from "../screens/access/PinLock.jsx";
import Bands from "./Bands.jsx";
import { useBandFacts } from "./facts.js";
import { accountGroups } from "../account/Account.jsx";
import { adminGroups } from "../admin/Admin.jsx";
import { aboutGroups } from "../about/About.jsx";

// CE QUE LES TROIS LISTES PARTAGENT (chantier 107) : `/account`, Mon compte (account/Account.jsx), `/admin`, les
// Réglages avancés (admin/Admin.jsx), et `/about`, À propos (about/About.jsx). CHAQUE LISTE DANS SON DOSSIER (le porteur,
// 2026-12-24) : ses groupes y sont ; ici, l'assemblage de leurs groupes (useSettingsGroups), ce que ce compte peut ouvrir
// (useCanOpen), les bandes d'une liste, prêtes à se montrer (useBands), sa page (Bands.jsx) et les routes de chaque racine
// (SettingsRoutes). Chaque entrée n'apparaît que là où l'hôte la déclare (`can`, les capacités de l'hôte).
//
// L'ADRESSE SUIT LES PAGES, JAMAIS LES SECTIONS (le porteur, 2026-12-21 : « au plus simple : /account/mfa,
// /account/mysaves/, etc... la route suit l'arborescence de la page mais pas de la section ») : une ligne d'une bande a
// sa page juste sous la racine, une page ouverte depuis une autre va sous elle (globals/routes.js). LA BANDE OUVERTE EST DANS
// L'ADRESSE (`?band=people`) : un lien, un rechargement, le retour la retrouvent.
//
// UN SERVEUR EXPLORÉ GARDE SON PRÉFIXE (le porteur, 2026-12-21) : son administration est `/<code>/admin/…`, les mêmes
// pages chez lui (chantier 73, RemoteAdmin dans admin/Admin.jsx) quand il me l'accorde.

// UNE ENTRÉE : sa clé (`settings.items.<key>`, ses textes), si ce compte la voit ; `more` : une adresse d'un autre site
// (`url`), une page à elle (`path`), un geste (`act`), un autre texte (`label`, `help`), une ligne grisée (`disabled`).
export const item = (key, show = true, more = {}) => (show ? { key, ...more } : null);

// LE TITRE D'UNE PAGE SANS PARAMÈTRE, la clé de celui de sa route : ce que la recherche montre d'elle (Search.jsx), et son
// nom dans le fil d'Ariane de celles qui s'ouvrent sous elle (SettingsPage.jsx, useTrail). Ici, et non là-bas : la table
// des routes importe les pages, qui importent SettingsPage.
export const titleKeyOf = (path) => SETTINGS_ROUTES.find((route) => `/${route.path}` === path)?.title || null;

// CE QU'ON ADMINISTRE D'UN SERVEUR EXPLORÉ (libs/remote-admin.js, REMOTE_PAGES), et ce que ses lignes ouvrent : une
// console s'ouvre de Rétro gaming ou de Streamex, Tout rescanner des Réglages.
const remoteKeys = () => new Set(REMOTE_PAGES.map(({ key }) => key));

// LES GROUPES DES TROIS LISTES, CHACUN UNE BANDE. `root` : la liste d'un groupe — `account`, `admin`, `about`. `icon`, son
// dessin ; `tone`, sa couleur, qui dit ce que font ses pages : ciel renseigne, vert joue, ambre règle, indigo relie, ardoise
// est facultatif (globals/sections.js) ; le projet est rose, de son cœur. `remote` : la liste de l'administration
// d'un serveur exploré, ses seules entrées accordées (REMOTE_PAGES).
export function useSettingsGroups({ remote = false } = {}) {
    const { capabilities, servers } = useData();
    const { user, isAdmin } = useAuth();
    const has = (name) => can(capabilities, name);
    // MON COMPTE (le porteur, 2026-12-21) : là où il y a des comptes — pas au client de la fédération, ni sur un téléphone
    // sans compte.
    const accounts = has("accounts") && Boolean(user);
    const allowed = remote ? remoteKeys() : null;

    return useMemo(() => [...accountGroups({ has, accounts, isAdmin, servers }), ...adminGroups({ has }), ...aboutGroups({ has })]
        .filter((group) => (remote ? group.root === "admin" : !group.admin || isAdmin))
        .map((group) => ({ ...group, items: group.items.filter((entry) => entry && (!allowed || allowed.has(entry.key))) }))
        .filter((group) => group.items.length),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [capabilities, isAdmin, user?.id, remote, servers.length]);
}

// LES PAGES QUE CE COMPTE PEUT OUVRIR : l'entrée de chaque ligne, et celles que ses pages ouvrent — une console (de Rétro
// gaming ou de Streamex), les métadonnées et Google Cast (des Plug-ins), Tout
// rescanner (des Réglages du serveur), les modèles de la staging. Une page réservée à une capacité le dit dans sa route.
// La même règle pour les routes et pour la recherche (Search.jsx), qui ne mène qu'à elles.
export function useCanOpen(groups, { remote = false } = {}) {
    const { capabilities } = useData();
    const { isAdmin } = useAuth();
    const has = (name) => can(capabilities, name);
    const keys = new Set(groups.flatMap((group) => group.items.filter((entry) => !entry.disabled).map((entry) => entry.key)));
    const admin = remote || isAdmin;

    if (keys.has("retrogaming") || keys.has("streamex")) {
        keys.add("consoles");
    }
    if (keys.has("plugins")) {
        has("metadataServices") && keys.add("metadata");
        has("castToTv") && keys.add("cast");
    }
    if (keys.has("serverConfig")) {
        keys.add("rescan");
    }
    // LES MODÈLES, SUR LA STAGING SEULEMENT, SUR UNE ROUTE CACHÉE (le porteur, 2026-11-25) : `/admin/templates`, sans
    // ligne dans la liste — la référence des composants.
    if (!remote && has("staging") && admin) {
        keys.add("templates");
    }

    // Chez un serveur exploré, rien que ce qu'il accorde.
    const open = remote ? new Set([...keys].filter((key) => remoteKeys().has(key))) : keys;

    return (route) => open.has(route.entry) && (!route.capability || can(capabilities, route.capability));
}

// REVENIR À L'ACCUEIL DE L'APPLICATION, aussitôt (le porteur, 2026-11-16) ; l'application qui ne répond pas le dit.
export function useAppHome() {
    const { t } = useTranslation();
    const { capabilities } = useData();

    return async () => {
        if (!(await returnToAppHome(capabilities))) {
            toast(t("settings.appHomeFailed"), "danger");
        }
    };
}

// LES BANDES D'UNE LISTE, PRÊTES À SE MONTRER : le nom de chacune, ce qu'on en sait (`facts`, settings/facts.js), et ses
// entrées — leur libellé, leur valeur au bord droit, et ce que toucher fait : ouvrir leur page (`path`), une adresse d'un autre
// site (`url`), l'accueil de l'application (`home`), ou un geste (`act`). CE SERVEUR porte la marque orange quand une nouvelle version de GameFlex existe (libs/server-update.js).
export function useBands(root, groups, { remote = false } = {}) {
    const { t } = useTranslation();
    const newVersion = useServerUpdate();
    const goHome = useAppHome();
    const shown = groups.filter((group) => group.root === root);
    const known = useBandFacts(root, shown, { remote });

    return shown.map((group) => ({
        ...group,
        name: group.name || known.names?.[group.key] || t(`settings.groups.${group.key}`),
        admin: Boolean(known.admins?.[group.key]),
        facts: known.facts[group.key] || [],
        waiting: Boolean(known.waiting?.[group.key]),
        entries: group.items.map((entry) => ({
            ...entry,
            label: entry.label || t(`settings.items.${entry.key}.label`),
            value: known.values[entry.key] ?? null,
            opens: entry.url ? "link" : entry.act ? "action" : "page",
            notice: entry.key === "thisServer" && Boolean(newVersion),
            path: entry.url || entry.act || entry.home ? null : entry.path || settingsPath(entry.key),
            open: entry.url ? () => openExternal(entry.url) : entry.act || goHome,
        })),
    }));
}

// UNE RACINE ET SES PAGES : la liste à son adresse (`/account`, `/admin`, `/about` ; aucune pour `/auth`, dont les pages
// s'ouvrent de Mon compte), puis une route par page que ce compte peut ouvrir. Une page qu'il ne peut pas ouvrir renvoie à la
// liste ; une page que garde le Code PIN de sécurité passe par sa porte (screens/access/PinLock.jsx). `list` : la liste d'une
// racine, quand ce n'est pas la nôtre — Mon compte chez un serveur exploré (account/Account.jsx, RemoteAccount).
export function SettingsRoutes({ root, groups, canOpen, remote = false }) {
    const listed = root === "auth" ? "account" : root;
    const { t } = useTranslation();
    const bands = useBands(listed, groups, { remote });
    const home = `/${listed}`;
    // Les titres des trois listes, pour savoir s'ils tiennent (Bands.jsx) ; celui de qui est connecté est son nom, il se coupe.
    const lists = ["account", "admin", "about"].map((list) => groups.filter((group) => group.root === list).map((group) => (group.key === "personal" ? "" : t(`settings.groups.${group.key}`))));
    const routes = SETTINGS_ROUTES.filter((route) => route.path.startsWith(`${root}/`));

    return (
        <SettingsBands.Provider value={bands}>
            <Routes>
                {root !== "auth" && <Route index element={<Bands root={root} bands={bands} lists={lists} />} />}
                {routes.map((route) => (
                    <Route key={route.path} path={route.path.slice(root.length + 1)} element={canOpen(route)
                        ? <IndexedRoute.Provider value={route}>{GUARDED_ENTRIES.has(route.entry) ? <SecurityPinGate><route.page /></SecurityPinGate> : <route.page />}</IndexedRoute.Provider>
                        : <Navigate to={home} replace />} />
                ))}
                <Route path="*" element={<Navigate to={home} replace />} />
            </Routes>
        </SettingsBands.Provider>
    );
}

// /account/*, /admin/*, /about/*, /auth/* (index.js) : la racine du serveur principal. L'administration à qui l'est seulement,
// et au client de la fédération, qui n'administre rien, aucune.
export default function Settings({ root }) {
    const { isAdmin } = useAuth();
    const groups = useSettingsGroups();
    const canOpen = useCanOpen(groups);

    if (root === "admin" && (!isAdmin || CLIENT)) {
        return <Navigate to="/account" replace />;
    }

    return <SettingsRoutes root={root} groups={groups} canOpen={canOpen} />;
}
