import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLocation } from "react-router-dom";
import { can, useAuth, useData } from "../libs/data.jsx";
import { fetchInstalls, fetchMfa, fetchPublicListing, fetchVPN, listFavorites, listMetadataServices, listUsers, myUsage, onIdentityChanged, serverUsage } from "../libs/api.js";
import { CLIENT } from "../libs/client.js";
import { useLook } from "../libs/appearance.js";
import { counted, formatSize, playTime } from "../libs/format.js";
import { useRemoteAdmin } from "../libs/remote-admin.js";
import { useDevicePads } from "../engine/libs/gamepad-presence.js";
import { atUsername, isAdministrator } from "../globals/accounts.js";

// CE QU'UNE BANDE DIT D'ELLE-MÊME (chantier 114, `#1066` ; styles/bands.css) : deux faits au plus sous son nom (« 8 membres ·
// 14 h en 7 jours »), et au bord droit de ses lignes ce qu'on y trouvera (« Membres … 8 »). La liste s'ouvre sans les
// attendre ; ils arrivent quand ils se lisent.
//
// SEULEMENT CE QUI SE LIT EN UN INSTANT : ni le cache ni les journaux, que le serveur va parcourir sur ses disques. Ce qui ne
// se lit pas (un serveur exploré qui le refuse, une panne) ne se dit pas, sans avis : sa page le dira. Relu chaque fois que la
// liste reparaît — une page a pu y changer quelque chose —, jamais entre-temps (pas de sondage) ; ce qu'on savait se montre
// en attendant.
const WEEK_DAYS = 7;

// Le premier des sept derniers jours, AAAA-MM-JJ : aujourd'hui compris.
const weekStart = () => {
    const day = new Date();
    day.setDate(day.getDate() - WEEK_DAYS + 1);

    return [day.getFullYear(), day.getMonth() + 1, day.getDate()].map((part) => String(part).padStart(2, "0")).join("-");
};
const secondsOf = (answer) => (answer.ok ? answer.item?.totals?.seconds ?? null : null);

// CE QUE CHAQUE LISTE LIT, par nom : une lecture, et ce qu'on en garde.
const READS = {
    account: ({ accounts }) => (accounts ? {
        mfa: [fetchMfa, (answer) => answer.item?.enabled ?? null],
        favorites: [listFavorites, (answer) => answer.pagination?.count ?? null],
        week: [() => myUsage({ from: weekStart() }), secondsOf],
    } : {}),
    admin: ({ capabilities }) => ({
        ...(can(capabilities, "accounts") ? {
            members: [() => listUsers({ itemsPerPage: 1 }), (answer) => answer.pagination?.count ?? null],
            week: [() => serverUsage({ from: weekStart() }), secondsOf],
        } : {}),
        ...(can(capabilities, "serverAdmin") ? { vpn: [fetchVPN, (answer) => answer.item?.mode ?? null] } : {}),
        ...(can(capabilities, "metadataServices") ? { services: [listMetadataServices, (answer) => (answer.items || []).filter((entry) => entry.configured).length] } : {}),
        ...(can(capabilities, "spawnsSessions") ? { installed: [() => fetchInstalls("pc"), (answer) => (answer.data?.entries || []).filter((entry) => entry.kind === "game").length] } : {}),
    }),
    about: () => (CLIENT ? {} : { server: [fetchPublicListing, (answer) => answer.data?.server ?? null] }),
};

// Ce qu'on a lu, par liste et par serveur, GARDÉ DANS CE NAVIGATEUR : la page rouverte le montre aussitôt, puis le relit. Un autre compte ne voit pas
// celui d'avant.
const KEPT_KEY = "gameflex-edge-facts";
const known = new Map((() => {
    try {
        return Object.entries(JSON.parse(localStorage.getItem(KEPT_KEY) || "{}"));
    } catch {
        return [];
    }
})());
const keepKnown = () => {
    try {
        localStorage.setItem(KEPT_KEY, JSON.stringify(Object.fromEntries(known)));
    } catch {
        // Stockage refusé (navigation privée) : ils se reliront.
    }
};
onIdentityChanged(() => {
    known.clear();
    keepKnown();
});

function useRead(root, enabled) {
    const { user } = useAuth();
    const { capabilities, disks } = useData();
    const remote = useRemoteAdmin();
    const { pathname } = useLocation();
    const scope = `${root}|${remote?.serverId ?? ""}`;
    const [, setRound] = useState(0);
    // La liste à l'écran, ou la première page ouverte : l'une et l'autre lisent ; passer d'une page à l'autre, non.
    const listed = pathname === `/${root}`;
    const reads = enabled && READS[root] ? READS[root]({ accounts: can(capabilities, "accounts") && Boolean(user) && !CLIENT, capabilities }) : {};

    useEffect(() => {
        let cancelled = false;

        for (const [name, [read, keep]] of listed || !known.has(scope) ? Object.entries(reads) : []) {
            read().then((answer) => {
                if (cancelled) {
                    return;
                }
                const before = known.get(scope) || {};
                // Refusé ou sans réponse : ce qu'on savait, ou rien (`null`) — ce n'est plus en route.
                known.set(scope, { ...before, [name]: answer.ok ? keep(answer) : before[name] ?? null });
                keepKnown();
                setRound((round) => round + 1);
            });
        }

        return () => {
            cancelled = true;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [scope, enabled, listed, user?.id]);

    return { ...known.get(scope), disks, reads };
}

// Une lecture encore en route : la bande tient sa place (BandFacts, `waiting`).
const awaited = (read, ...names) => names.some((name) => name in read.reads && read[name] === undefined);

// LES FAITS ET LES VALEURS des groupes d'une liste : `facts`, par bande, et `waiting`, celles qui en attendent ; `values`, par entrée ; `names`, le nom d'une bande
// quand c'est celui de quelqu'un — la première de Mon compte porte le mien, et son insigne (`admins`).
export function useBandFacts(root, groups, { remote = false } = {}) {
    const { t, i18n } = useTranslation();
    const { user } = useAuth();
    const { capabilities, consoles, countOf, devices, servers, exchanges } = useData();
    const look = useLook();
    const pads = useDevicePads();
    // Mon compte chez un serveur exploré ne lit rien : ses groupes disent ce que sa session sait (`told`).
    const read = useRead(root, !(remote && root === "account"));
    const count = (unit, number) => counted(t, unit, number);
    const some = (unit, number) => (number > 0 ? count(unit, number) : null);
    const week = read.week > 0 ? t("settings.facts.week", { time: playTime(read.week), count: WEEK_DAYS }) : null;
    const told = Object.fromEntries(groups.filter((group) => group.told).map((group) => [group.key, group.told]));

    if (root === "account" && !remote) {
        const language = t(`settings.languages.${i18n.language}`);
        const font = t(`look.font.${look.font}`);
        const mine = servers.length ? count("servers", servers.length) : null;

        return {
            names: { personal: user?.display_name || user?.username },
            // Mon nom porte l'insigne de l'administration, comme partout où un compte se nomme (bricks/AccountName.jsx).
            admins: { personal: Boolean(user) && !CLIENT && isAdministrator(user.role_level) },
            facts: {
                personal: user?.username && !CLIENT ? [atUsername(user.username)] : [],
                games: [week, some("favorites", read.favorites)],
                security: [read.mfa === undefined || read.mfa === null ? null : t(read.mfa ? "settings.facts.mfaOn" : "settings.facts.mfaOff")],
                preferences: [font, language],
                federation: [mine || t("settings.facts.noServer")],
            },
            waiting: { games: awaited(read, "week", "favorites"), security: awaited(read, "mfa") },
            values: {
                servers: mine || t("settings.facts.noServer"),
                myFavorites: some("games", read.favorites),
                myUsage: week,
                mfa: read.mfa === undefined || read.mfa === null ? null : t(read.mfa ? "mfa.on" : "mfa.off"),
                appearance: font,
                gamepads: some("controllers", pads.length),
                application: language,
                gameflexFe: mine,
            },
        };
    }

    if (root === "admin") {
        const played = (consoles || []).filter((entry) => !entry.disabled);
        const ofMethod = (method) => some("consoles", played.filter((entry) => entry.method === method).length);
        // Les jeux de « PC (Ports) » sont déjà comptés chez leur console.
        const games = played.reduce((total, entry) => total + (entry.gamesOf ? 0 : countOf(entry.id) || 0), 0);
        const free = read.disks.reduce((total, disk) => total + (disk.freeBytes || 0), 0);
        const vpn = read.vpn === undefined || read.vpn === null ? null : t(read.vpn === "off" ? "settings.facts.vpnOff" : "settings.facts.vpnOn");

        return {
            facts: {
                consoles: [some("consoles", played.filter((entry) => entry.method !== "remoteplay").length), some("games", games)],
                serverFederation: [exchanges.length ? count("servers", exchanges.length) : t("settings.facts.noServer"), vpn],
                people: [some("members", read.members), week],
                server: [capabilities.serverName, free > 0 ? t("settings.facts.free", { size: formatSize(free) }) : null],
                optional: [some("plugins", read.services)],
            },
            waiting: { people: awaited(read, "members", "week"), optional: awaited(read, "services") },
            values: {
                retrogaming: ofMethod("retrogaming"),
                streamex: ofMethod("streamex"),
                pcGames: some("games", read.installed),
                remotePlay: some("consoles", devices.filter((device) => device.serverId == null).length),
                vpn: read.vpn === undefined || read.vpn === null ? null : t(read.vpn === "off" ? "vpn.off" : "vpn.running"),
                federation: some("servers", exchanges.length),
                members: read.members ?? null,
                usage: week,
                resources: some("disks", read.disks.length),
                plugins: some("plugins", read.services),
            },
        };
    }

    return {
        facts: {
            ...told,
            thisServer: [read.server?.hostname, read.server?.version],
            downloads: [t("settings.facts.downloads")],
            project: [t("settings.facts.project")],
        },
        waiting: { thisServer: awaited(read, "server") },
        values: { thisServer: read.server?.version },
    };
}
