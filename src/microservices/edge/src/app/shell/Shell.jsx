import React, { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLocation, useNavigate } from "react-router-dom";
import { brandName } from "../libs/capabilities.js";
import { can, useData } from "../libs/data.jsx";
import { lastTabPath, tabById, TABS } from "../libs/tabs.js";
import { BAR_EVENTS, focusHeader } from "../libs/input.js";
import { ICON_BUTTON, toastTone, useBarToggle } from "../libs/ui.js";
import { useFederatedSessions } from "../libs/session-pool.js";
import { timeOf } from "../libs/format.js";
import { useBattery } from "../libs/battery.js";
import { SUBTITLES } from "../globals/subtitles.jsx";

// LA BARRE DU HAUT, la même sur chaque écran : les quatre onglets (L2 / R2), la
// marque « Beta », les aides des boutons, la cloche, l'engrenage, l'heure.
// Aucun écran ne dessine la sienne.

const TOAST_EVENT = "gameflex-edge:toast";

// `toast(texte, ton)` : `success`, `warning`, `danger`, `info` ; sans ton, un avis neutre (libs/ui.js, `toastTone`).
export const toast = (text, tone = "") => window.dispatchEvent(new CustomEvent(TOAST_EVENT, { detail: { text, tone } }));

export function Toast() {
    const [state, setState] = useState({ text: "", tone: "", on: false });

    useEffect(() => {
        let timer = 0;
        const show = (event) => {
            setState({ text: event.detail.text, tone: event.detail.tone, on: true });
            clearTimeout(timer);
            timer = setTimeout(() => setState((previous) => ({ ...previous, on: false })), 3200);
        };
        window.addEventListener(TOAST_EVENT, show);

        return () => {
            clearTimeout(timer);
            window.removeEventListener(TOAST_EVENT, show);
        };
    }, []);

    // Le toast de Bootstrap, posé en haut au centre ; caché tant qu'il n'a rien à dire. Il DESCEND jusqu'à sa place et
    // y remonte (le porteur, 2026-11-14 : « les toasts avec slide down vers le middle-top » ; `.gf-toast`, launcher.css).
    // SA COULEUR DIT CE QU'IL ANNONCE (`#901`, `toastTone`) ; neutre, BLANC, LE TEXTE SOMBRE (`#848`). UNE MARGE PLUS LARGE
    // (le porteur, 2026-12-07 : « rendre les toast sur fond blanc avec padding plus large (p-3) ») : des couleurs fixes,
    // qui ne suivent pas le thème — le fond et le texte ensemble, jamais blanc sur blanc (l'exception est écrite dans
    // CODE_CONVENTIONS.md, § Couleurs et thème).
    return (
        <div className="toast-container position-fixed top-0 start-50 translate-middle-x mt-5 p-3">
            <div className={`toast gf-toast ${toastTone(state.tone)} ${state.on ? "show" : ""}`} role="status" aria-live="polite"><div className="toast-body p-3">{state.text}</div></div>
        </div>
    );
}

// L'HEURE, ET SUR UN TÉLÉPHONE OU UNE TABLETTE LA CHARGE DEVANT (`#887` ; le porteur, 2026-12-07 : « Par exemple : 80% •
// 23:55 ») : jointes par le séparateur des sous-titres ; rien devant tant que l'appareil ne la donne pas (libs/battery.js).
function Clock() {
    const { t, i18n } = useTranslation();
    const battery = useBattery();
    const [now, setNow] = useState(() => new Date());

    useEffect(() => {
        const timer = setInterval(() => setNow(new Date()), 20000);

        return () => clearInterval(timer);
    }, []);

    return (
        <span className="clock small fw-semibold text-body-secondary">
            {battery !== null && <span title={t("play.stats.battery")}>{`${battery}% ${SUBTITLES.separator} `}</span>}
            {timeOf(now, i18n.language)}
        </span>
    );
}

// L'EN-TÊTE : « GameFlex » — suivi de l'édition de l'hôte, GameFlex OS, MB, DK ou FE (`brandName`, #951) —, et la pastille « staging » quand l'hôte se déclare banc
// d'essai (capacité `staging`, comme l'étiquette de la webapp) ; rien d'autre. PLUS DE
// VERSION (le porteur, 2026-11-16 : « Dans le header, pas de version. Juste le pastille
// staging quand c'est du staging. ») : elle est dans le pied des Réglages (Settings.jsx).
// Plus de « bêta » : edge est l'interface depuis la bascule (chantier 56, P5), une
// interface principale qui se dirait en essai mentirait.
// LA MARQUE MÈNE À EN DIRECT (chantier 68 ; le porteur, 2026-11-19 : « enlève dans le menu le lien "Live", la page sera
// sous le lien "Gameflex (0)" — le brand name devient cliquable ») : l'onglet En direct n'a plus de lien à lui, c'est le
// nom, avec le compte de l'onglet (les parties en direct et les invitations). Il reste une étape de L2 / R2, la première.
function Brand({ active, count, onOpen }) {
    const { t } = useTranslation();
    const { capabilities } = useData();

    return (
        <button type="button" className="brand btn btn-link p-0 border-0 text-reset text-decoration-none" data-nav data-key="t-live" aria-label={t("tab.live")} title={t("tab.live")}
            aria-current={active ? "page" : undefined} onClick={onOpen}>
            {brandName(capabilities.edition)}
            <span className="badge rounded-pill text-bg-danger">{count}</span>
            {can(capabilities, "staging") && <span className="badge text-bg-warning text-uppercase">{t("brand.staging")}</span>}
        </button>
    );
}

// L'ENGRENAGE DU HAUT EST UNE BASCULE (le porteur, 2026-11-12) : il ouvre les
// réglages en retenant d'où l'on vient, et les referme vers cet écran — la même
// console, la même fiche avec sa recherche et ses filtres (dans l'adresse). Select
// fait de même ; B, depuis les réglages, aussi.
// Depuis une page des réglages, l'écran d'avant est autant de pas en arrière qu'on en a ouvert depuis la
// liste (`settingsDepth`, SettingsPage.jsx), plus un.
export const leaveSettings = (navigate, location) => {
    if (location.state?.fromScreen) {
        navigate(-((location.state.settingsDepth || 0) + 1));
    } else {
        navigate(lastTabPath());
    }
};

const toggleSettings = (navigate, location, tab) => {
    if (tab === "settings") {
        leaveSettings(navigate, location);
    } else {
        navigate("/settings", { state: { fromScreen: `${location.pathname}${location.search}` } });
    }
};

export function Topbar({ tab }) {
    const { t } = useTranslation();
    const toggle = useBarToggle();
    const navigate = useNavigate();
    const location = useLocation();
    const { sessions, invites, devices } = useData();
    // L'ONGLET REMOTE PLAY SANS CONSOLE EST GRISÉ (le porteur, 2026-11-14, chantier 53, P12 : « quand il n'y a pas de
    // console, le lien "Remote Play" dans le header devient disabled ») : aucune console enregistrée, ici ou chez un
    // serveur fédéré — rien à y allumer ni à y jouer. Il ne se touche plus, ne prend plus la lumière, et L2 / R2 le
    // sautent ; une console s'enregistre dans Réglages › Remote Play.
    const off = (id) => id === "remoteplay" && !devices.length;
    // PLUS DE CLOCHE (le porteur, 2026-11-12) : son compte — les parties en direct et les
    // invitations, comme avant — est sur l'onglet En direct, qui porte la section Notifications.
    // Les parties des serveurs fédérés comptent aussi (`#747`) : En direct les montre (useFederatedSessions).
    const federatedSessions = useFederatedSessions();
    const count = sessions.length + federatedSessions.length + invites.filter((invite) => !invite.endedAt).length;
    const stripRef = useRef(null);
    // Sur un écran étroit, la bande des onglets défile : l'onglet actif, puis
    // celui qui reçoit le focus, y restent visibles.
    const revealTab = (element) => {
        const strip = stripRef.current;

        if (strip && element) {
            strip.scrollTo({ left: element.offsetLeft - (strip.clientWidth - element.offsetWidth) / 2, behavior: "smooth" });
        }
    };

    // Les gestes qu'aucun écran ne prend (libs/input.js) : L2/R2 parcourent
    // l'en-tête, Select ouvre et referme les réglages, Start ramène à En direct.
    useEffect(() => {
        // L2 / R2 PARCOURENT L'EN-TÊTE (le porteur, 2026-11-12), dans l'ordre où on le voit : les onglets, puis
        // l'engrenage — sans boucler. Un onglet s'ouvre ; l'engrenage ne reçoit que la lumière (A l'ouvre). D'où l'on
        // part : l'engrenage en lumière, sinon l'écran ouvert (les réglages : l'engrenage ; sinon son onglet).
        const toTab = (event) => {
            const stops = [...TABS.map((item) => item.id).filter((id) => !off(id)), "gear"];
            const active = document.activeElement;
            const focused = active?.closest?.(".topbar") ? active.dataset.key : null;
            const from = focused === "gear" || tab === "settings" ? "gear" : tab;
            const next = stops[stops.indexOf(from) + event.detail];

            if (!next) {
                return;
            }

            if (next === "gear") {
                focusHeader(document.querySelector(`.topbar [data-key="${next}"]`));
            } else {
                // L'onglet s'ouvre, et le bouton de l'en-tête rend la lumière : la suite part de l'onglet.
                if (focused) {
                    active.blur();
                }
                navigate(TABS.find((item) => item.id === next).path);
            }
        };
        const toSettings = () => toggleSettings(navigate, location, tab);
        const toHome = () => navigate("/live");
        window.addEventListener(BAR_EVENTS.tab, toTab);
        window.addEventListener(BAR_EVENTS.settings, toSettings);
        window.addEventListener(BAR_EVENTS.home, toHome);

        return () => {
            window.removeEventListener(BAR_EVENTS.tab, toTab);
            window.removeEventListener(BAR_EVENTS.settings, toSettings);
            window.removeEventListener(BAR_EVENTS.home, toHome);
        };
    }, [tab, navigate, location, devices]);

    useEffect(() => {
        const strip = stripRef.current;
        const active = strip?.querySelector(".nav-link.active");

        if (strip && active) {
            strip.scrollLeft = active.offsetLeft - (strip.clientWidth - active.offsetWidth) / 2;
        }
    }, [tab]);

    // L'en-tête se parcourt à L2 / R2 et à la croix (gauche, droite : libs/input.js, moveInHeader) ; le doigt, la souris
    // et Tab y vont toujours.
    return (
        <header className="topbar">
            <Brand active={tab === "live"} count={count} onOpen={() => navigate(tabById("live").path)} />
            {/* Les onglets : la navigation soulignée de Bootstrap ; sur un écran étroit, la rangée défile. */}
            <nav className="tabs nav nav-underline flex-nowrap overflow-x-auto" ref={stripRef}>
                {TABS.filter((item) => item.id !== "live").map((item) => (
                    <button key={item.id} type="button" className={`nav-link text-nowrap d-inline-flex align-items-center gap-2 ${tab === item.id ? "active" : ""}`} data-nav data-key={`t-${item.id}`}
                        disabled={off(item.id) && tab !== item.id} aria-current={tab === item.id ? "page" : undefined} onFocus={(event) => revealTab(event.currentTarget)}
                            onClick={() => navigate(item.path)}>
                        {t(item.label)}
                    </button>
                ))}
            </nav>
            <div className="spacer"></div>
            {/* L'EN-TÊTE : L'HEURE (ET LA BATTERIE D'UN TÉLÉPHONE), PUIS L'ENGRENAGE, ET RIEN D'AUTRE (`#894` ; le porteur,
                2026-12-08 : « dans le header, on n'aura que l'icône settings, avec le pourcentage batterie (sur téléphone)
                et heure. Les deux autres boutons shortcuts et federation disparaît », puis « C'est supprimer, le raccourci
                pour la manette on en a plus » et « Juste les deux boutons qu'on retire les autres y restent ») : le panneau
                des raccourcis est supprimé ; « Rejoindre un serveur » reste dans Réglages › Fédération (en tête des
                Réglages du FE). L'engrenage est une bascule (libs/ui.js, useBarToggle) : plein quand les Réglages sont
                ouverts. */}
            <Clock />
            <button type="button" className={`${ICON_BUTTON} ${toggle(tab === "settings")}`} data-nav data-key="gear" aria-label={t("settings.title")} aria-pressed={tab === "settings"}
                onClick={() => toggleSettings(navigate, location, tab)}>
                <i className="bi bi-gear"></i>
            </button>
        </header>
    );
}
