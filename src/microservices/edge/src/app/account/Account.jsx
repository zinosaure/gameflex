// Route : /account — MON COMPTE (chantier 107 ; le porteur, 2026-12-21 : « Account pour tout ce qui concerne le compte lui-même
// et ses préférences et admin pour l'administration ») : moi, Mes jeux, Sécurité, Fédération, Préférences, une bande chacun —
// là où l'hôte les déclare (`can`, les capacités). CHAQUE LISTE DANS SON DOSSIER (le porteur, 2026-12-24) : ses groupes ici, ce
// que les trois partagent — leur routeur, l'assemblage de leurs groupes, leurs bandes — dans settings/Settings.jsx.
import React from "react";
import { useTranslation } from "react-i18next";
import { CLIENT } from "../libs/client.js";
import { useData } from "../libs/data.jsx";
import { useFederationSession } from "../libs/federation.js";
import { elided, serverOnly } from "../libs/format.js";
import { atUsername } from "../globals/accounts.js";
import { item, SettingsRoutes } from "../settings/Settings.jsx";
import { federatedAccountPath } from "./GameflexFe.jsx";
import { sourcePath } from "./MySaves.jsx";
import { usageSourcePath } from "./MyUsage.jsx";

// SES GROUPES, chacun de racine `account` (settings/Settings.jsx, useSettingsGroups, les assemble et les filtre).
// `has` : une capacité de l'hôte ; `accounts` : un compte est connecté là où il y a des comptes — pas au client de la
// fédération, ni sur un téléphone sans compte (le porteur, 2026-12-21).
export const accountGroups = ({ has, accounts, isAdmin, servers }) => [
    // MOI : la bande porte mon nom (settings/facts.js). CHANGER DE SERVEUR Y EST, sur la bande qui s'ouvre la première (le porteur,
    // 2026-12-30 : « un lien "Changer de serveur" non grisé quand il y a moins 1 ») : explorer celui d'un ami, ou revenir au sien
    // (account/Servers.jsx) ; grisé tant qu'aucun n'est ajouté. Et SE DÉCONNECTER (chantier 114) : sa page est `/auth/logout`.
    {
        key: "personal", root: "account", icon: "bi-person-circle", tone: "sky", items: [
            item("profile", accounts),
            item("servers", accounts, { disabled: servers.length === 0 }),
            item("logout", accounts),
        ],
    },
    {
        key: "games", root: "account", icon: "bi-star", tone: "green", items: [
            item("mySaves", accounts),
            item("myFavorites", accounts),
            item("myUsage", accounts),
        ],
    },
    {
        key: "security", root: "account", icon: "bi-shield-lock", tone: "amber", items: [
            // MON CODE PIN DE FÉDÉRATION (chantier 107 ; le porteur, 2026-12-23), avant le mot de passe : les quatre
            // chiffres qu'une connexion de « Fédérer mon compte » demande avant chaque partie (FederationPin.jsx).
            item("federationPin", accounts && !CLIENT),
            item("password", accounts),
            item("mfa", accounts),
            item("deactivate", accounts && has("deactivateSelf")),
        ],
    },
    // LA FÉDÉRATION DE MON COMPTE, GAMEFLEX FE, avant les préférences (le porteur, 2026-12-30), DANS CET ORDRE, À CES NOMS (le
    // porteur, 2026-12-22 : « Rajouter une Fédération, Passer en Mode Découverte, Mes Federations »). Au client, qui n'a pas de
    // compte à fédérer ni de bande à son nom, ses serveurs rejoints, dont on change ici, et leur code.
    {
        key: "federation", root: "account", icon: "bi-arrow-left-right", tone: "indigo", items: [
            item("servers", CLIENT, { disabled: servers.length === 0 }),
            item("pairingCode", accounts || CLIENT),
            item("discovery", accounts && !CLIENT),
            item("gameflexFe", accounts || CLIENT),
            // LE CLIENT VPN DE CET APPAREIL (chantier 101, V4, VpnClient.jsx) : GameFlex OS et l'AppImage joignent les
            // serveurs rejoints par leur tunnel quand ils ne répondent pas en direct. Un administrateur le règle ; au
            // client de la fédération, qui n'a pas de compte, l'appareil lui-même (l'application GameFlex FE, V5b).
            item("vpnClient", has("vpnClient") && (isAdmin || CLIENT)),
        ],
    },
    // CE QUI NE VAUT QUE POUR CET APPAREIL (le porteur, 2026-12-21 : « 2. Préférences - Manettes - Application »), et
    // l'APPARENCE, gardée avec le compte (`#1073`, Appearance.jsx).
    {
        key: "preferences", root: "account", icon: "bi-sliders", tone: "amber", items: [
            item("appearance"),
            item("gamepads"),
            item("application"),
            // L'ACCUEIL DE GAMEFLEX FE (chantier 110, issue #188) : sa version, sa mise à jour, cet appareil. Ici, faute de
            // Réglages avancés : il n'administre rien.
            item("appHome", CLIENT, { home: true }),
            // LA MACHINE DEVANT LA TÉLÉ, POUR QUI NE L'ADMINISTRE PAS (`#975`, issue #164 ; le porteur, 2026-12-24, sur qui
            // appaire une manette et règle le Wi-Fi : « N'importe qui, y compris les joueurs ») : l'accueil de GameFlex OS, limité
            // à ce qu'un joueur y règle (setup/). Un administrateur l'a dans les Réglages avancés, en entier.
            item("machine", !isAdmin && has("consoleWindow"), { home: true }),
            // LE CODE PIN DE L'APPAREIL (chantier 100, B3.7) : au client seul, qui n'a pas de compte à protéger d'un
            // mot de passe — quatre chiffres demandés à l'ouverture (Pin.jsx, PinLock.jsx).
            item("pin", CLIENT),
        ],
    },
];

// /<code>/account/* : MON COMPTE CHEZ UN SERVEUR EXPLORÉ (chantier 107 ; le porteur, 2026-12-24 : « "mon compte"
// affichera les informations qui sont sur le serveur fédéré », puis, au choix posé, « Ce que la session lit ») : ce que
// ma session de là-bas lit. La bande porte mon nom chez lui ; sa ligne, « Le compte de » ce nom, mène à la page où je m'y connecte ou m'en déconnecte
// (Mon compte › Mes fédérations, celle du serveur principal). Mes sauvegardes chez lui : la page de ce serveur dans Mes
// sauvegardes, sous son code (le porteur, 2026-12-25 : « Ça me retourne sur le serveur principal »). Mes favoris chez lui :
// la même page que les miens, sous son code, que libs/favorites.js lit chez lui. Mes données d'utilisation chez lui : la page
// de ce serveur dans les miennes (chantier 109). Le mot de passe et la double authentification se gèrent chez lui ; les
// préférences de l'appareil restent au serveur principal (« Seulement à Mon GameFlex »). Sans session chez lui, ses jeux grisés.
// CHANGER DE SERVEUR, pour revenir au sien.
const REMOTE_ENTRIES = new Set(["mySaves", "myFavorites", "myUsage"]);
const canOpenRemote = (route) => REMOTE_ENTRIES.has(route.entry);

export function RemoteAccount({ serverId }) {
    const { t } = useTranslation();
    const { servers } = useData();
    const { session, loading } = useFederationSession(serverId || null);
    const server = servers.find((entry) => String(entry.id) === String(serverId));
    const disabled = !session;
    const name = session ? session.displayName || session.username : server ? server.hostname || server.link : "";
    const groups = [
        {
            key: "personal", root: "account", icon: "bi-person-circle", tone: "sky", name, told: session ? [atUsername(session.username), serverOnly(server)] : [],
            items: [
                item("profile", true, { path: federatedAccountPath(serverId),
                    label: session ? t("settings.items.fedAccount.label", { name, context: elided(name) }) : t(loading ? "settings.loading" : "menu.signIn") }),
                item("servers"),
            ],
        },
        {
            key: "games", root: "account", icon: "bi-star", tone: "green", items: [
                item("mySaves", true, { disabled, path: sourcePath(`server-${serverId}`) }),
                item("myFavorites", true, { disabled }),
                item("myUsage", true, { disabled, path: usageSourcePath(`server-${serverId}`) }),
            ],
        },
    ];

    return <SettingsRoutes root="account" groups={groups} canOpen={canOpenRemote} remote />;
}
