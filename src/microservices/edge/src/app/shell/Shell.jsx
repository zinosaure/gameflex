import React, { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLocation, useNavigate } from "react-router-dom";
import { brandName } from "../libs/capabilities.js";
import { can, federatedId, useAuth, useData } from "../libs/data.jsx";
import { lastList, lastTabPath, TABS } from "../libs/tabs.js";
import { BAR_EVENTS, focusHeader, stepHeader } from "../libs/input.js";
import { fetchServer } from "../libs/api.js";
import { useAdminThere } from "../libs/remote-admin.js";
import { useServerUpdate } from "../libs/server-update.js";
import { useFederatedSessions, useServerAnswers } from "../libs/session-pool.js";
import { serverMarks } from "../libs/federation.js";
import { currentPath, goToGlobal, goToPath, goToServer, isGlobalPath, MINE, prefixOf } from "../libs/server-route.js";
import { CLIENT } from "../libs/client.js";
import { ICON_BUTTON, useButton } from "../libs/ui.js";
import { serverOnly, timeOf } from "../libs/format.js";
import { useBattery } from "../libs/battery.js";
import { SEPARATOR } from "../globals/subtitles.jsx";
import { Marks } from "../bricks/RowText.jsx";
import { toast } from "./Toasts.jsx";

// LA BARRE DU HAUT, la même sur chaque écran (le front de la 0.24.2, que le porteur a repris le 2026-12-29) : le nom, les
// onglets, l'heure, la recherche, l'engrenage. Aucun écran ne dessine la sienne. Elle est posée sur l'image ou sur les bandes ;
// un téléphone debout la montre sur deux lignes, et une page ouverte y a la sienne (settings/SettingsPage.jsx).
//
//   - LE NOM, À GAUCHE, MÈNE À EN DIRECT (chantier 68), un rond rouge dit combien de parties et d'invitations y sont. C'est
//     « GameFlex », suivi de l'édition de l'hôte (`brandName`, #951) et de « staging » quand l'hôte se déclare banc d'essai. Dans
//     une bibliothèque, à sa place : le bouton du retour, celui de toute page (shell/Page.jsx), et le nom de la console (`onBack`, `title`).
//   - DESSOUS, LE SERVEUR OÙ L'ON EST (`#1092`, Place) : tout ce que montre la page est chez lui. On en change dans Mon compte ›
//     Changer de serveur.
//   - LES ONGLETS : les trois familles de consoles sur le front ; dans les réglages, leurs trois listes — celles du serveur
//     exploré (le porteur, 2026-12-24 : « la section Réglages servira celui du serveur choisit »).
//   - LA LOUPE cherche des jeux sur tous les serveurs, et une page des réglages (screens/search/Search.jsx) ; d'une
//     bibliothèque, ses jeux d'abord (`onSearch`).
//   - L'ENGRENAGE EST UNE BASCULE (le porteur, 2026-11-12) : il ouvre les réglages en retenant d'où l'on vient, et les
//     referme vers cet écran. À contour sur le front, plein dans les réglages, LUI SEUL (le porteur, 2026-12-30 : « le bouton search
//     devant active aussi alors qu'il devrait pas »). Sans compte, la porte de la connexion.

// L'HEURE, ET SUR UN TÉLÉPHONE OU UNE TABLETTE LA CHARGE DEVANT (`#887` ; le porteur, 2026-12-07 : « Par exemple : 80% •
// 23:55 ») ; rien devant tant que l'appareil ne la donne pas (libs/battery.js).
export function Clock() {
    const { t, i18n } = useTranslation();
    const battery = useBattery();
    const [now, setNow] = useState(() => new Date());

    useEffect(() => {
        const timer = setInterval(() => setNow(new Date()), 20000);

        return () => clearInterval(timer);
    }, []);

    return (
        <span className="clock">
            {battery !== null && <span title={t("play.stats.battery")}>{`${battery}% ${SEPARATOR} `}</span>}
            {timeOf(now, i18n.language)}
        </span>
    );
}

// LE COMPTE D'EN DIRECT : mes parties (sur le serveur principal), celles du serveur exploré, mes invitations ouvertes. Sans compte,
// aucune : il n'y a pas d'En direct.
function useLiveCount(signedIn) {
    const { sessions, invites, chosenServer, explores } = useData();
    const federated = useFederatedSessions({ enabled: signedIn }).filter((session) => explores(session.peer));

    return (chosenServer ? 0 : sessions.length) + federated.length + invites.filter((invite) => !invite.endedAt).length;
}

// LE SERVEUR EXPLORÉ (chantier 107, libs/server-route.js) : celui que dit l'adresse, ou null au serveur principal.
// UN CODE INCONNU (le porteur, 2026-12-16 : « un code inconnu le dit et ramène à Mon GameFlex ») : un serveur retiré, une
// adresse mal recopiée. Le Retour n'y revient pas. GAMEFLEX FE N'A PAS DE SERVEUR PRINCIPAL (le même jour : « au démarrage, il
// montre le premier ami qui répond ») : sans code, ou avec un code inconnu, il mène au premier serveur rejoint qui répond —
// au premier tout court si aucun ne répond, qui le dira. Sans serveur rejoint, il reste à sa racine (index.js).
function useExplored() {
    const { t } = useTranslation();
    const { pathname } = useLocation();
    const { servers, serversRead, chosenServer, refreshServers } = useData();
    const explored = servers.find((server) => String(server.id) === federatedId(chosenServer)) || null;
    // UN CODE QUE L'ADRESSE DONNE SANS QUE LA LISTE LE TRADUISE ENCORE (data.jsx : « ?<code> ») : la liste se lit.
    const resolving = chosenServer.startsWith("?");

    useEffect(() => {
        // Mon compte et À propos (`/fe/account/…`) ne sont d'aucun serveur : ils ne mènent pas au premier.
        if (serversRead && resolving && !isGlobalPath()) {
            if (chosenServer.length > 1) {
                toast(t(CLIENT ? "brand.unknownClient" : "brand.unknown"), "warning");
            }
            goToServer(CLIENT ? (servers.find((server) => server.state === "online") || servers[0])?.code || "" : "", { replace: true });
        }
    }, [serversRead, resolving, pathname]);

    useEffect(() => {
        let cancelled = false;
        // LE SERVEUR CHOISI SE DEMANDE UNE FOIS : sa fiche, que le kernel va chercher chez lui (fetchServer) — il retient
        // ainsi son état, « En ligne » ou « Hors ligne ». Le client de la fédération, sans kernel, a lu chaque serveur chez
        // lui (libs/client.js) : il sait déjà.
        if (explored && !CLIENT) {
            fetchServer(explored.id).then(() => !cancelled && refreshServers());
        }

        return () => {
            cancelled = true;
        };
    }, [explored?.id]);

    return explored;
}

// QUITTER LES RÉGLAGES, vers l'écran d'où l'on vient : la même console, la même fiche. Il est autant de pas en arrière qu'on
// a ouvert de pages depuis la liste (`settingsDepth`, SettingsPage.jsx), plus un. Sans écran d'avant (un lien direct), le
// dernier onglet : du serveur exploré dont on administre les pages, sinon du serveur principal — les réglages ne sont d'aucun
// serveur (libs/server-route.js).
export const leaveSettings = (navigate, location) => {
    const prefix = prefixOf();

    if (location.state?.fromScreen) {
        navigate(-((location.state.settingsDepth || 0) + 1));
    } else {
        goToPath(prefix && prefix !== MINE ? prefix : "", lastTabPath());
    }
};

// OÙ L'ON EST, SOUS LE NOM (`#1092` ; le porteur, 2026-12-30 : « Quand on est sur une fédération, le header doit avoir un sous-titres avec le nom de la
// fédération. Et que c'est le serveur principal alors ça doit écrire "Principal". […] L'icône shield permet de savoir si le serveur est en ligne ou pas ») :
// le serveur exploré, sans le compte que son entrée porte dans son nom ; sinon « Principal ». APRÈS LUI, LA MARQUE DE TOUTE LISTE DE SERVEURS : le bouclier,
// il répond ; la croix, il ne répond plus. Elle suit le canal que la page garde ouvert chez chacun. Un code que la liste ne traduit pas encore ne dit
// rien, et garde la ligne ; GameFlex FE, sans serveur rejoint, n'est chez personne.
function Place({ explored }) {
    const { t } = useTranslation();
    const { chosenServer, reachable } = useData();
    const answers = useServerAnswers(explored);
    const elsewhere = Boolean(chosenServer) || CLIENT;
    const marks = !elsewhere ? { shielded: reachable, crossed: !reachable } : answers === null ? serverMarks(explored) : { shielded: answers, crossed: !answers };

    return <small className="gf-place"><span>{elsewhere ? serverOnly(explored) || "\u00a0" : t("brand.main")}</span><Marks {...marks} /></small>;
}

// LA BARRE D'UNE PAGE D'AVANT TOUT COMPTE : la marque seule — l'accueil d'un appareil (setup/), la création de
// l'administrateur (RootSetup.jsx), qui n'ont ni jeux, ni réglages, ni recherche derrière elles (#937).
export function BrandBar({ edition, staging = false }) {
    const { t } = useTranslation();

    return (
        <header className="topbar">
            <span className="brand"><span className="gf-name"><span>{brandName(edition)}</span>{staging && <span className="gf-staging">{t("brand.staging")}</span>}</span></span>
        </header>
    );
}

// `tab` : l'onglet où l'on est — une famille de consoles (libs/tabs.js), une liste des réglages (`account`, `admin`, `about`),
// ou `live`. `title` et `onBack` : une bibliothèque, qui n'a pas d'onglets.
export function Topbar({ tab = null, title = null, onBack = null, onSearch = null }) {
    const { t } = useTranslation();
    const button = useButton();
    const navigate = useNavigate();
    const location = useLocation();
    const { capabilities, devices } = useData();
    const { isAdmin, status } = useAuth();
    const signedIn = CLIENT || status === "in";
    const explored = useExplored();
    const count = useLiveCount(signedIn);
    const inSettings = ["account", "admin", "about"].includes(tab);
    const newVersion = useServerUpdate();
    // Chez un serveur exploré, ses réglages avancés s'ouvrent quand la connexion le permet (« Ce serveur peut m'administrer »).
    const there = Boolean(explored) && !CLIENT;
    const adminThere = useAdminThere(there && inSettings ? explored : null);
    const strip = useRef(null);

    // LES TROIS LISTES, celles du serveur exploré sous son code ; au client de la fédération, qui n'administre rien, l'appareil :
    // Mon compte et À propos ; sans compte, À propos seul. On passe de l'une à l'autre sans empiler l'historique : le retour
    // ramène toujours à l'écran d'où l'on vient.
    const openList = (list) => {
        const state = { fromScreen: inSettings ? location.state?.fromScreen : currentPath(), settingsDepth: inSettings ? location.state?.settingsDepth || 0 : 0 };

        if (there) {
            navigate(`/${list}`, { state, replace: inSettings });
        } else {
            goToGlobal(`/${list}`, { state, replace: inSettings });
        }
    };
    const lists = [
        signedIn && { id: "account", label: t(status === "in" ? "settings.groups.account" : "settings.title") },
        signedIn && !CLIENT && { id: "admin", label: t("settings.adminTitle"), off: there ? !adminThere : !isAdmin },
        { id: "about", label: t("settings.groups.about"), notice: !there && Boolean(newVersion) },
    ].filter(Boolean).map((item) => ({ ...item, open: () => openList(item.id) }));
    // L'ONGLET REMOTE PLAY SANS CONSOLE EST GRISÉ (le porteur, 2026-11-14, chantier 53, P12) : aucune console enregistrée, ici
    // ou chez un serveur fédéré — rien à y allumer ni à y jouer. L2 et R2 le sautent.
    const families = TABS.map((item) => ({ id: item.id, label: t(item.label), off: item.id === "remoteplay" && !devices.length, open: () => navigate(item.path) }));
    const tabs = onBack ? [] : inSettings ? lists : families;
    const openLive = () => {
        if (!signedIn) {
            goToGlobal("/auth/login");
        } else if (isGlobalPath()) {
            goToPath("", "/live");
        } else {
            navigate("/live");
        }
    };
    const toggleSettings = () => {
        if (inSettings) {
            leaveSettings(navigate, location);
        } else {
            openList(lists.some((item) => item.id === lastList() && !item.off) ? lastList() : lists[0].id);
        }
    };
    const search = onSearch || (() => goToGlobal(`/search?kind=${inSettings ? "settings" : "games"}`, { state: { fromScreen: inSettings ? location.state?.fromScreen : currentPath(), back: true } }));

    // LES GESTES QU'AUCUN ÉCRAN NE PREND (libs/input.js). L2 / R2 PARCOURENT LA BARRE (le porteur, 2026-11-12), dans l'ordre où
    // on la voit, sans boucler : le nom et un onglet s'ouvrent aussitôt ; la loupe et l'engrenage ne reçoivent que la lumière, A
    // les ouvre. Select ouvre et referme les réglages, Start ramène à En direct.
    useEffect(() => {
        const toTab = ({ detail }) => {
            if (onBack) {
                stepHeader(detail);

                return;
            }
            const stops = [{ id: "live", open: openLive }, ...tabs.filter((item) => !item.off), { id: "search" }, { id: "gear" }];
            const lit = document.activeElement?.closest?.(".topbar") ? document.activeElement : null;
            const from = ["search", "gear"].includes(lit?.dataset.key) ? lit.dataset.key : tab;
            const next = stops[stops.findIndex((stop) => stop.id === from) + detail];

            // De la loupe, vers la gauche : la lumière s'éteint, on reste où l'on est.
            if (!next || (from === "search" && detail < 0)) {
                next && lit.blur();
            } else if (next.open) {
                lit?.blur();
                next.open();
            } else {
                focusHeader(document.querySelector(`.topbar [data-key="${next.id}"]`));
            }
        };
        window.addEventListener(BAR_EVENTS.tab, toTab);
        window.addEventListener(BAR_EVENTS.menu, toggleSettings);
        window.addEventListener(BAR_EVENTS.home, openLive);

        return () => {
            window.removeEventListener(BAR_EVENTS.tab, toTab);
            window.removeEventListener(BAR_EVENTS.menu, toggleSettings);
            window.removeEventListener(BAR_EVENTS.home, openLive);
        };
    });

    // Sur un écran étroit, la rangée des onglets défile : celui où l'on est y reste visible.
    useEffect(() => {
        const current = strip.current?.querySelector("[aria-current]");

        if (current) {
            strip.current.scrollLeft = current.offsetLeft - (strip.current.clientWidth - current.offsetWidth) / 2;
        }
    }, [tab]);

    return (
        <header className="topbar">
            {onBack ? (
                <div className="gf-back">
                    <button type="button" className={`${ICON_BUTTON} ${button("round")}`} data-nav data-key="lb-back" data-sound="back" aria-label={`${t("back")} (${title})`} title={t("back")}
                        onClick={onBack}><i className="bi bi-chevron-left"></i></button>
                    <div><b>{title}</b><Place explored={explored} /></div>
                </div>
            ) : (
                <button type="button" className="brand" data-nav data-key="t-live" aria-current={tab === "live" ? "page" : undefined} title={t("tab.live")} onClick={openLive}>
                    <span className="gf-name">
                        <span>{brandName(capabilities.edition)}</span>
                        {signedIn && count > 0 && <span className="gf-count-badge" aria-label={t("menu.liveCount", { count })}>{count}</span>}
                        {!explored && can(capabilities, "staging") && <span className="gf-staging">{t("brand.staging")}</span>}
                    </span>
                    <Place explored={explored} />
                </button>
            )}
            {tabs.length > 0 ? (
                <nav className="tabs" ref={strip} aria-label={t(inSettings ? "settings.title" : "tab.families")}>
                    {tabs.map((item) => (
                        <button key={item.id} type="button" className="tab" data-nav data-key={`t-${item.id}`} disabled={item.off && tab !== item.id}
                            aria-current={tab === item.id ? "page" : undefined} onClick={item.open}>{item.label}<Marks notice={item.notice} /></button>
                    ))}
                </nav>
            ) : <span className="gf-bar-gap"></span>}
            <Clock />
            <div className="gf-bar-end">
                <button type="button" className={`${ICON_BUTTON} btn btn-outline`} data-nav data-key="search" aria-label={t("brand.search")} title={t("brand.search")}
                    onClick={search}><i className="bi bi-search"></i></button>
                {!onBack && (signedIn ? (
                    <button type="button" className={`${ICON_BUTTON} btn ${inSettings ? "btn-success" : "btn-outline"}`} data-nav data-key="gear" aria-label={t("settings.title")}
                        title={t("settings.title")} aria-pressed={inSettings} onClick={toggleSettings}><i className="bi bi-gear-fill"></i></button>
                ) : (
                    <button type="button" className={`${ICON_BUTTON} btn btn-success`} data-nav data-key="sign-in" aria-label={t("menu.signIn")} title={t("menu.signIn")}
                        onClick={() => goToGlobal("/auth/login")}><i className="bi bi-box-arrow-in-right"></i></button>
                ))}
            </div>
        </header>
    );
}
