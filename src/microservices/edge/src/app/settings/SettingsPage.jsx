import React, { createContext, useContext, useEffect, useRef } from "react";
import { IndexedRoute } from "../globals/settings-index.js";
import { useTranslation } from "react-i18next";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { useRemoteAdmin } from "../libs/remote-admin.js";
import { useAuth, useData } from "../libs/data.jsx";
import { FOLD_MS, focusElement, revealWhole, useScreenInput } from "../libs/input.js";
import { ButtonPlace } from "../libs/ui.js";
import NavRow from "../bricks/NavRow.jsx";
import { Rows } from "../bricks/Rows.jsx";
import { Section } from "../bricks/Section.jsx";
import { usePadReach } from "../ui/Forms.jsx";
import { Page } from "../shell/Page.jsx";
import { leaveSettings } from "../shell/Shell.jsx";
import { Footer } from "../bricks/Footer.jsx";
import { GuideSection } from "../bricks/GuideSection.jsx";
import { titleKeyOf } from "./Settings.jsx";

// UNE PAGE DES RÉGLAGES : une ROUTE, jamais un panneau (le porteur, 2026-11-13 : « dans Settings, chaque lien doit ouvrir une
// ROUTE, plus un offcanvas »), dans le cadre commun (shell/Page.jsx) : la bande d'où elle s'ouvre à gauche, avec ses autres
// pages, et son contenu, des sections, à droite.
//
// LE RETOUR (B, le bouton de la page, celui du navigateur) remonte d'un niveau : vers l'entrée d'où l'on est
// venu (l'historique), ou vers la page parente quand on est arrivé par un lien direct ; la liste rend alors la
// lumière à l'entrée qui avait ouvert la page. Select et l'engrenage quittent les réglages d'un geste, d'aussi
// loin qu'on y soit (Shell.jsx : `settingsDepth` compte les pages ouvertes depuis la liste).

// L'entrée qui a ouvert chaque page, par page : celle à qui rendre la lumière au retour.
const openedFrom = new Map();
export const openerOf = (pathname) => openedFrom.get(pathname) || null;

// LE FIL D'ARIANE D'UNE PAGE (le porteur, 2026-11-13 : « rajouter des fils d'Ariane dans les titres ») : les pages entre sa
// bande et elle, sa page parente (`parent`) la dernière. UN NIVEAU PORTE LE NOM DE SA PAGE, un lien direct compris : une page
// sans paramètre, le titre de sa route (titleKeyOf) ; une console, le sien. Une page dont le nom vient de ce qu'elle montre
// (un membre, un jeu) le retient à son adresse (`titles`) quand on la traverse, et celles qui s'ouvrent sous elle le lui
// donnent (`levels` de SettingsPage). La page parente qu'on ne sait pas encore nommer dit « … », jamais un mot de son
// adresse ; un niveau qui n'est pas une page se saute.
const titles = new Map();

// MON COMPTE ET SES PAGES (chantier 107 ; le porteur, 2026-12-21) : la liste `/account`, ses lignes juste dessous.
export const ACCOUNT = "/account";
export const ADMIN = "/admin";
// À PROPOS DU SERVEUR (le porteur, 2026-12-21) : la liste `/about`, ses pages juste dessous.
export const ABOUT = "/about";
// LA PAGE D'UNE CONSOLE est `/admin/consoles/<console>`, la même sous ses deux listes : son fil d'Ariane nomme la liste de
// sa famille, Rétro gaming ou Streamex.
export const CONSOLES = `${ADMIN}/consoles`;
export const familyListOf = (entry) => `${ADMIN}/${entry?.method === "streamex" ? "streamex" : "retrogaming"}`;

// LES BANDES DE LA LISTE OÙ L'ON EST (Settings.jsx, SettingsRoutes) : leurs entrées, prêtes à s'ouvrir. Une page y trouve la
// sienne, et les pages qui l'accompagnent.
export const SettingsBands = createContext([]);

// Le titre d'une page, et l'aide de son entrée dans la liste (une page d'un seul geste la reprend en tête) : celles
// du compte, d'Application et d'À propos.
export const usePageText = (key) => {
    const { t } = useTranslation();

    return { title: t(`settings.items.${key}.label`), help: t(`settings.items.${key}.help`) };
};

// Le nom d'une liste : celui de son onglet, et ce que la recherche montre au-dessus d'une page.
export const useListTitle = (root) => {
    const { t } = useTranslation();
    const { user } = useAuth();

    return root === ADMIN ? t("settings.adminTitle") : root === ABOUT ? t("settings.groups.about") : user ? t("settings.groups.account") : t("settings.title");
};

const consoleAt = (path, consoles) => {
    const [, root, folder, id] = path.split("/");

    return root === "admin" && folder === "consoles" ? (consoles || []).find((entry) => entry.id === decodeURIComponent(id || "")) || null : null;
};

function useTrail(parent) {
    const { t } = useTranslation();
    const { consoles } = useData();
    const [parentPath] = parent.split("?");
    const segments = parentPath.split("/").filter(Boolean);
    const shown = consoleAt(parentPath, consoles);
    const nameOf = (path) => {
        const title = titleKeyOf(path);

        return title ? t(title) : shown && path === `${CONSOLES}/${segments[2]}` ? shown.name : titles.get(path);
    };
    const trail = [];
    const row = parent !== parentPath && titles.get(parent);

    for (let depth = 2; depth <= segments.length; depth += 1) {
        const path = `/${segments.slice(0, depth).join("/")}`;
        const last = path === parentPath;

        // `/admin/consoles` n'est pas une page : à sa place, la liste de la famille de la console qui suit.
        if (path === CONSOLES) {
            trail.push({ label: nameOf(familyListOf(shown)), to: familyListOf(shown) });
            continue;
        }
        const label = nameOf(path) || (last ? "…" : null);

        if (label) {
            trail.push({ label, to: last && !row ? parent : path });
        }
    }
    if (row) {
        trail.push({ label: row, to: parent });
    }

    return trail;
}

// L'ENTRÉE DONT UNE PAGE DÉPEND, celle que l'index de sa bande éclaire : la sienne ; celle d'une console, la liste de sa
// famille ; les fournisseurs de métadonnées et Google Cast, les Plug-ins ; Tout rescanner, les Réglages du serveur.
const OWNERS = { metadata: "plugins", cast: "plugins", rescan: "serverConfig", templates: "logs" };

function useBand() {
    const bands = useContext(SettingsBands);
    const route = useContext(IndexedRoute);
    const { pathname } = useLocation();
    const { consoles } = useData();
    const key = route?.entry === "consoles" ? familyListOf(consoleAt(pathname, consoles)).split("/").pop() : OWNERS[route?.entry] || route?.entry;

    return { band: bands.find((group) => group.entries.some((entry) => entry.key === key)) || bands[0] || null, current: key };
}

export function useSettingsNavigation() {
    const navigate = useNavigate();
    const location = useLocation();
    const depth = location.state?.settingsDepth || 0;
    return {
        // Ouvrir une page : retenir l'entrée (`key`, son data-key), garder l'écran d'où l'on est venu aux réglages.
        open: (path, key = null, state = {}) => {
            if (key) {
                openedFrom.set(location.pathname, key);
            }
            navigate(path, { state: { ...state, fromScreen: location.state?.fromScreen, settingsDepth: depth + 1 } });
        },
        // Passer d'une page de la bande à une autre, sans empiler l'historique : le retour ramène toujours à la bande.
        swap: (path) => navigate(path, { replace: depth > 0, state: { fromScreen: location.state?.fromScreen, settingsDepth: Math.max(1, Math.min(depth, 1)) } }),
        back: (parent) => (depth > 0
            ? navigate(-1)
            : navigate(parent, { replace: true, state: { fromScreen: location.state?.fromScreen } })),
    };
}

// L'ÉTAT D'UNE PAGE DANS SON ADRESSE (une recherche, un filtre, une page, une source) : rechargée, ou
// retrouvée au retour d'une page qu'elle a ouverte, elle est telle qu'on l'a laissée. Remplacé, jamais empilé :
// le retour ne repasse pas par chaque lettre tapée. Chaque mise à jour part de l'adresse du moment
// (`window.location`), pas de celle du dernier rendu : deux mises à jour d'un même geste (une recherche, et la
// page qu'elle ramène à 1) s'additionnent au lieu que la seconde efface la première. Une valeur vide, ou celle
// par défaut (`defaults`), sort de l'adresse.
export function useQueryState(defaults = {}) {
    const [params, setParams] = useSearchParams();
    const location = useLocation();
    const read = (name) => params.get(name) ?? defaults[name] ?? "";

    const update = (patch) => {
        const next = new URLSearchParams(window.location.search);

        for (const [name, value] of Object.entries(patch)) {
            if (value === null || value === undefined || value === "" || String(value) === String(defaults[name] ?? "")) {
                next.delete(name);
            } else {
                next.set(name, String(value));
            }
        }
        setParams(next, { replace: true, state: location.state });
    };

    return [read, update];
}

// LA LIGNE OUVERTE D'UNE LISTE (bricks/BandRow.jsx), DANS L'ADRESSE (`?open=`) : une seule à la fois, encore ouverte en revenant d'un de ses
// liens, et qu'une autre page peut ouvrir d'avance (openPath). `row(id)` : ce que la ligne attend, `{ open, onToggle }` ; `shows(id)` : c'est
// elle, pour que la liste montre sa page (Listing, `opened`). Tourner la page referme la ligne : `turn(page)` ; `close` : retirée de la liste.
export function useOpenRow() {
    const [read, update] = useQueryState();
    const opened = read("open");
    const shows = (id) => opened !== "" && opened === String(id);

    return {
        shows,
        row: (id) => ({ open: shows(id), onToggle: () => update({ open: shows(id) ? null : String(id) }) }),
        turn: (page) => update({ page, open: null }),
        close: () => update({ open: null }),
    };
}

// L'adresse d'une liste, la ligne `id` ouverte : ce qu'une page ouverte d'une ligne a pour parente. Une ligne qui n'a pas de page à elle est
// un niveau du fil d'Ariane quand la page le nomme (`levels`, à cette adresse).
export const openPath = (list, id) => `${list}?${new URLSearchParams({ open: String(id) })}`;

// Un seul de ces états.
export function useSearchParam(name, fallback = "") {
    const [read, update] = useQueryState({ [name]: fallback });

    return [read(name), (value) => update({ [name]: value })];
}

// LA PREMIÈRE COMMANDE D'UNE PAGE, celle qui reçoit la lumière à l'ouverture : ni un champ, qui ferait surgir le clavier d'un
// téléphone, ni un lien de texte, loin en bas (le guide, le pied de page), ni ce qu'il faudrait faire défiler pour voir : une page
// commence en haut.
export const firstCommand = (root) => {
    const found = Array.from(root.querySelectorAll("[data-nav]:not(input):not(textarea):not(a)")).find((element) => !element.disabled && element.offsetParent !== null && !element.closest("[inert]"));

    return found && found.getBoundingClientRect().bottom < window.innerHeight ? found : null;
};

// LA LUMIÈRE À L'OUVERTURE : l'entrée d'où l'on revient, sinon la ligne que l'adresse ouvre (`?open=`), sinon la première commande de la
// page, sinon son retour. Une page se lit après coup : la lumière va sur l'une ou l'autre quand elles paraissent, tant qu'on n'a pas bougé.
export function useInitialFocus(box) {
    const location = useLocation();

    useEffect(() => {
        const root = box.current;
        const key = openedFrom.get(location.pathname);
        const opened = new URLSearchParams(location.search).has("open");
        const left = () => key && root.querySelector(`[data-key="${CSS.escape(key)}"]`);
        const wanted = () => left() || (opened && root.querySelector(".gf-band-row.open > .gf-row"));
        // Une ligne d'où l'on revient peut arriver après celle qui la tient (les liens d'une console se lisent).
        const found = () => Boolean(key ? left() : wanted());
        const first = () => firstCommand(root);

        if (!root) {
            return undefined;
        }
        // La page défile jusqu'à la ligne d'où l'on revient, ou montre celle que l'adresse ouvre ; pour une autre, elle reste en haut.
        const light = (element) => {
            focusElement(element, true, element !== wanted());

            if (element?.matches(".gf-band-row.open > .gf-row")) {
                setTimeout(() => revealWhole(element.parentElement), FOLD_MS);
            }
        };
        let lit = wanted() || first() || document.querySelector('[data-key="sp-back"]');
        light(lit);

        const settle = () => {
            // Seulement si la lumière n'a pas bougé entre-temps.
            if (document.activeElement !== lit && document.activeElement !== document.body) {
                return true;
            }
            const next = wanted() || (root.contains(lit) && lit.isConnected ? lit : first());

            if (next && next !== lit) {
                lit = next;
                light(lit);
            }

            return found();
        };

        if (key || opened ? found() : root.contains(lit)) {
            return undefined;
        }
        const observer = new MutationObserver(() => settle() && observer.disconnect());
        observer.observe(root, { childList: true, subtree: true });
        const timer = setTimeout(() => observer.disconnect(), 10000);

        return () => {
            observer.disconnect();
            clearTimeout(timer);
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [location.pathname]);
}

// LA PAGE ET L'INDEX DE LA RECHERCHE (`#895`, globals/routes.js) : hors de la version publiée, une page sans paramètre
// dont la route n'a pas de titre, ou dont le titre affiché n'est plus celui de l'index, le dit dans la console
// (`[recherche]`, comme `[section]` pour une description oubliée) : la recherche la montrerait sous un autre nom, ou pas.
const reportIndex = process.env.NODE_ENV !== "production";
// L'ouverture déjà comparée : une page peut prendre ensuite le nom de ce qu'elle a créé (un membre et son lien).
let comparedOpening = null;

function useIndexedTitle(title) {
    const { t } = useTranslation();
    const { key: opening } = useLocation();
    const route = useContext(IndexedRoute);
    const indexed = route?.title ? t(route.title) : null;

    useEffect(() => {
        if (!reportIndex || comparedOpening === opening || !route || route.search === false || /[:*]/.test(route.path)) {
            return;
        }
        comparedOpening = opening;

        if (!indexed) {
            console.warn(`[recherche] page absente de l'index : /${route.path}`);
        } else if (typeof title === "string" && title !== indexed) {
            console.warn(`[recherche] titre « ${title} », l'index dit « ${indexed} » : /${route.path}`);
        }
    }, [route, title, indexed, opening]);
}

// `title` : le titre de la page. `parent` : la page que B rouvre, la liste de sa racine s'il n'est pas dit.
// `badge` : une marque à côté du titre. `lead` : ce que la page permet, sous son titre — l'aide de son entrée quand la page est
// celle de l'entrée ; `null`, rien. `levels` : `{ adresse: nom }`, les niveaux au-dessus d'elle qu'elle seule sait nommer (un
// membre, un jeu, un serveur) : le fil d'Ariane les dit même quand on ne les a pas traversés. Une page sans paramètre et une
// console se nomment seules.
// `band` : la bande d'une page qui n'est d'aucune liste (les informations d'un serveur exploré), `{ tone, icon, name, facts }` ; `tab`, avec
// elle, l'onglet de l'en-tête quand la page n'a pas d'adresse à elle (l'écran verrouillé des Réglages avancés d'un serveur exploré).
// `guides` : le guide de la page (GuideSection), posé ici, après son contenu et avant le pied de page (le porteur,
// 2026-11-25 : « n'oublie pas de mettre le guide et footer dans chaque page ») — une page qui l'écrit elle-même dans son
// contenu ne le donne pas ici.
// `stage` : ce que la page pose au bas de l'écran (shell/Page.jsx).
export default function SettingsPage({ title, parent, levels = {}, guides = null, badge = null, lead = undefined, band = null, stage = null, children }) {
    useIndexedTitle(title);
    const { t, i18n } = useTranslation();
    const navigate = useNavigate();
    const location = useLocation();
    const { back, swap } = useSettingsNavigation();
    const box = useRef(null);
    const route = useContext(IndexedRoute);
    const own = useBand();
    // SANS PARENT DIT, LA LISTE DE SA RACINE (`/account`, `/admin`, `/about`), sur sa bande.
    const root = route ? route.path.split("/")[0] : null;
    const list = ["account", "admin", "about"].includes(root) ? `/${root}` : root === "auth" ? ACCOUNT : null;
    const home = list && own.band && !band ? `${list}?band=${own.band.key}` : list;
    // Une page qu'un écran a ouverte (`state.back` : « Pour commencer », la page du compte d'un serveur ami) se quitte vers lui.
    const above = location.state?.back ? null : (parent === undefined ? home : parent) || null;
    const goBack = () => (above ? back(above) : leaveSettings(navigate, location));

    for (const [path, label] of Object.entries(levels)) {
        if (label) {
            titles.set(path, label);
        }
    }
    // Chez un serveur fédéré, le même fil : le routeur a son code pour base (`/<code>/admin/…`), ses niveaux restent chez
    // lui ; la pastille dit lequel.
    const remote = useRemoteAdmin();
    const trail = useTrail(above || "");

    if (above) {
        titles.set(location.pathname, title);
    }

    usePadReach(box);
    useInitialFocus(box);
    useScreenInput({ back: goBack });

    const shown = band || (own.band ? { tone: own.band.tone, icon: own.band.icon, name: own.band.name, facts: own.band.facts } : { tone: "slate", icon: "bi-gear", name: t("settings.title") });
    const helpKey = `settings.items.${route?.entry}.help`;
    const isEntryPage = Boolean(route) && own.band?.entries.some((entry) => entry.path === `/${route.path}`);
    const index = !band && own.band?.entries.length > 1 && (
        <Rows>
            {own.band.entries.map((entry) => (
                <NavRow key={entry.key} id={`i-${entry.key}`} label={entry.label} current={entry.key === own.current} disabled={entry.disabled} opens="action"
                    onOpen={() => (entry.path ? swap(entry.path) : entry.open())} />
            ))}
        </Rows>
    );

    return (
        <ButtonPlace.Provider value="settings">
            <Page band={shown} title={title} badge={badge} remote={remote?.name || ""} lead={lead === undefined ? (isEntryPage && i18n.exists(helpKey) ? t(helpKey) : null) : lead}
                trail={trail} onBack={goBack} index={index} tab={band?.tab || (root === "auth" ? "account" : root || "about")} stage={stage} buttonPlace="settings" boxRef={box}>
                {children}
                {guides && <GuideSection guides={guides} />}
                <Footer />
            </Page>
        </ButtonPlace.Provider>
    );
}

// Ce qu'une page montre quand son adresse ne désigne plus rien (une console retirée, un lien périmé).
export function NotFound() {
    const { t } = useTranslation();

    return <Section><p className="gf-note">{t("settings.notFound")}</p></Section>;
}
