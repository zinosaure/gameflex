// Route : /admin — LES RÉGLAGES AVANCÉS DU SERVEUR PRINCIPAL, une bande par groupe (chantier 107 ; le porteur, 2026-12-21 :
// « admin pour l'administration ») : Consoles, Fédération, Personnes, Serveur, Optionnel (le porteur, 2026-12-22 : « dans settings
// tu dois avec les sections dans cette ordre: Consoles, Federation, Personnes, Serveur, Optional (avec Plugins, Logs et
// Cache) »). PUIS /<code>/admin/* : la même administration, chez un serveur exploré (RemoteAdmin, plus bas). CHAQUE
// LISTE DANS SON DOSSIER (le porteur, 2026-12-24) : ses groupes ici, ce que les trois partagent dans
// settings/Settings.jsx.
import React, { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { DataProvider, useData } from "../libs/data.jsx";
import { setRemoteTarget } from "../libs/api.js";
import { dateTime } from "../libs/format.js";
import { adminThere, openAdminThere, RemoteAdminContext } from "../libs/remote-admin.js";
import { PinSection } from "../screens/access/PinLock.jsx";
import { item, SettingsRoutes, useCanOpen, useSettingsGroups } from "../settings/Settings.jsx";
import SettingsPage from "../settings/SettingsPage.jsx";
import { Note } from "../bricks/Note.jsx";
import { Section } from "../bricks/Section.jsx";

// SES GROUPES, chacun de racine `admin` et réservé à l'administration (`admin: true`) ; `has` : une capacité de l'hôte.
export const adminGroups = ({ has }) => [
    // LES CONSOLES (le porteur, 2026-12-21 : « Pour Rétro gaming et Streamex on aura la liste des consoles ») : chaque
    // famille sa liste, la page d'une console la même pour les deux (consoles/Console.jsx).
    {
        key: "consoles", root: "admin", admin: true, icon: "bi-dpad", tone: "amber", items: [
            item("retrogaming"),
            item("streamex"),
            // PC (chantier 99) : les jeux à installer, ceux qui le sont, et Steam (admin/Pc.jsx). Là où l'hôte fait
            // naître des conteneurs : un téléphone ne fait tourner ni Wine ni Steam.
            item("pcGames", has("spawnsSessions")),
            item("remotePlay"),
        ],
    },
    // LA FÉDÉRATION DU SERVEUR, GAMEFLEX EX (le porteur, 2026-12-22 : « dans settings/federation(ex) tu mets presque la
    // même chose: Rajouter une Fédération, Passer en Mode Découverte, VPN, Les fédérations ») : des lignes de la liste,
    // comme celles de Mon compte — la page des jumelages n'est plus que leur liste (Federation.jsx). Le mode
    // découverte, là où le serveur délivre des accès (`issuesCatalogTokens`) ; le VPN du serveur (chantier 101,
    // Vpn.jsx).
    {
        key: "serverFederation", root: "admin", admin: true, icon: "bi-arrow-left-right", tone: "indigo", items: [
            item("fedPairingCode", has("serverAdmin")),
            item("fedDiscovery", has("serverAdmin") && has("issuesCatalogTokens")),
            item("vpn", has("serverAdmin")),
            item("federation", has("serverAdmin")),
        ],
    },
    // Les sauvegardes d'un compte sont sur la page de son membre (le porteur, 2026-11-14). LES DONNÉES D'UTILISATION de
    // tout le serveur (chantier 109, `#989`), et celles d'un membre sur sa page.
    {
        key: "people", root: "admin", admin: true, icon: "bi-people-fill", tone: "sky", items: [
            item("members", has("accounts")),
            item("usage", has("accounts")),
        ],
    },
    // LE SERVEUR (le porteur, 2026-12-21 : « Tout rescanner dans Serveur/Réglages », « Ressources externe et interne
    // dans 'Serveur/Extension (du disque)' »).
    {
        key: "server", root: "admin", admin: true, icon: "bi-hdd-stack", tone: "amber", items: [
            item("serverConfig", has("serverConfig")),
            item("resources"),
            // REVENIR À L'ACCUEIL DE L'APPLICATION (`#1001` ; le porteur, 2026-12-24 : « sur OS, MB, FE et DK tu peux
            // mettre retour sur l'écran setup dans Réglages avancés ? ») : l'écran qui démarre et règle le serveur de cette
            // machine. L'application seule le déclare : la WebView de l'APK (`appHome`), la fenêtre de l'AppImage et de
            // GameFlex OS (`appHomeLink`). Chez un serveur exploré, jamais (REMOTE_PAGES).
            item("appHome", has("appHome") || has("appHomeLink"), { home: true }),
        ],
    },
    // OPTIONNEL (le porteur, 2026-12-22 : « Optional (avec Plugins, Logs et Cache) ») : ce dont un serveur peut se
    // passer — les plug-ins (« Fournisseurs de métadonnées dans Serveur/Plug-ins - Google cast dans Serveur/Plug-ins »,
    // le 2026-12-21), le journal, le cache.
    {
        key: "optional", root: "admin", admin: true, icon: "bi-plug", tone: "slate", items: [
            item("plugins", has("metadataServices") || has("castToTv")),
            item("logs"),
            item("cache"),
        ],
    },
];

// LE REFUS DIT OÙ SE PERMET L'ADMINISTRATION À DISTANCE : le guide de la fédération, à sa section.
const REMOTE_ADMIN_GUIDES = [["federation", "manage-your-server-from-another-one"]];

// L'attente après cinq codes PIN faux, quand le serveur ne la dit pas : celle du service des comptes (pin.go).
const PIN_WAIT_MS = 15 * 60 * 1000;

// /<code>/admin/* : LES MÊMES PAGES, CHEZ UN SERVEUR EXPLORÉ (chantier 73). La session d'administration de MON compte de
// là-bas (chantier 107 ; le porteur, 2026-12-25), quand la connexion le permet (« Ce serveur peut m'administrer », dans
// Fédérer mon compte) — sinon la page dit où l'allumer, ou qu'il ne répond pas, et ne montre rien. Quand la connexion
// exige mon code PIN de fédération, la page le demande à CHAQUE ouverture (le porteur, le même jour : « Oui, le PIN aussi »),
// par ses quatre cases (PinSection) ; le retour et B ramènent d'où l'on vient. Tant qu'elle est ouverte, chaque
// appel des Réglages part chez lui (setRemoteTarget) ; la quitter le rend à ce serveur. Ses adresses restent sous son
// code : le routeur a son préfixe pour base.
export function RemoteAdmin({ serverId }) {
    const { t, i18n } = useTranslation();
    const { servers } = useData();
    const server = (servers || []).find((entry) => String(entry.id) === String(serverId));
    const [state, setState] = useState({ phase: "loading" });
    const there = useRef(null);
    const alive = useRef(false);
    const name = server ? server.hostname || server.name || server.label || server.link : "";
    const groups = useSettingsGroups({ remote: true });
    const canOpen = useCanOpen(groups, { remote: true });

    // LA SESSION D'ADMINISTRATION, avec le code tapé ; un code faux rouvre l'écran, cinq de suite le ferment pour un
    // quart d'heure.
    const open = async (pin = "") => {
        setState({ phase: "loading" });
        const answer = await openAdminThere(there.current.host, pin);

        if (!alive.current) {
            return;
        }
        if (answer.ok) {
            setRemoteTarget(answer.host);
            setState({ phase: "ready" });
        } else if (answer.code === "pinRequired" || answer.code === "pinRefused") {
            setState({ phase: "pin", refused: answer.code === "pinRefused" });
        } else if (answer.code === "pinBlocked") {
            setState({ phase: "blocked", until: Date.now() + (answer.retryAfter ? answer.retryAfter * 1000 : PIN_WAIT_MS) });
        } else {
            setState({ phase: answer.code === "remote_admin_off" ? "off" : "failed", code: answer.code });
        }
    };

    useEffect(() => {
        if (!server) {
            return undefined;
        }
        alive.current = true;
        adminThere(server).then((answer) => {
            if (!alive.current) {
                return;
            }
            if (!answer.ok) {
                setState({ phase: answer.code === "adminOff" ? "off" : "failed", code: answer.code });

                return;
            }
            there.current = answer;

            if (answer.pinRequired) {
                setState({ phase: "pin", refused: false });
            } else {
                open();
            }
        });

        return () => {
            alive.current = false;
            setRemoteTarget(null);
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [server?.id]);

    const page = { title: name || t("remoteAdmin.title"), parent: null, guides: REMOTE_ADMIN_GUIDES, band: { tab: "admin", tone: "slate", icon: "bi-hdd-network", name: t("settings.adminTitle") } };

    if (state.phase === "pin") {
        // Son nom à lui, sans mon compte, comme l'écran du lancement (Platforms.jsx).
        const account = there.current?.account || "";

        return (
            <SettingsPage {...page}>
                <PinSection id="ra-pin" title={t("federationPin.current")} help={t("remoteAdmin.lockHelp", { server: server.serverHostname || name, account })} label={t("federationPin.current")}
                    refusal={state.refused ? t("federationPin.refused") : ""} onDone={open} />
            </SettingsPage>
        );
    }

    if (state.phase !== "ready") {
        // Le refus de ma session chez lui se dit comme partout (`common.errorCodes`), son nom dedans.
        const failure = `common.errorCodes.${state.code}`;
        const text = {
            loading: () => t("settings.loading"),
            off: () => t("remoteAdmin.notAdmin"),
            blocked: () => t("remoteAdmin.pinBlocked", { date: dateTime(new Date(state.until).toISOString(), i18n.language) }),
            failed: () => t(state.code && i18n.exists(failure) ? failure : "remoteAdmin.unreachable", { server: name }),
        }[state.phase]();

        return (
            <SettingsPage {...page}>
                <Section>
                    <Note>{text}</Note>
                </Section>
            </SettingsPage>
        );
    }

    return (
        <RemoteAdminContext.Provider value={{ serverId, name }}>
            {/* SES DONNÉES, PAS LES NÔTRES : consoles, disques, serveurs rejoints, consoles Remote Play — lues chez lui. */}
            <DataProvider remote>
                <SettingsRoutes root="admin" groups={groups} canOpen={canOpen} remote />
            </DataProvider>
        </RemoteAdminContext.Provider>
    );
}
