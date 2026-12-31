import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useHref, useNavigate } from "react-router-dom";
import { useLayoutKind } from "../libs/layout.js";
import { ICON_BUTTON, useButton } from "../libs/ui.js";
import { PageHeading } from "../globals/sections.js";
import { AccountName } from "../bricks/AccountName.jsx";
import { Topbar } from "./Shell.jsx";

// UNE PAGE OUVERTE, ET SA BANDE (chantier 114, `#1066` ; styles/bands.css) : la bande reste à gauche — sa couleur, son icône
// (ou l'image d'un jeu), le retour et son nom sur une même ligne, puis ses pages (`index`) —, et la page prend la place des
// autres. Sur un téléphone debout, la bande est en tête, le titre dessus ; elle part avec ce qui défile, et une barre garde le
// retour et d'où l'on vient, LE TITRE EN SOUS-TITRE (le porteur, 2026-12-30 : « quand on scroll, pourquoi ne pas faire en sorte que
// le titre devenir un sous-titres dans le header ») : « Clair Obscur Expedition 33 », puis « Informations et réglages ». Le même
// cadre partout : les réglages (settings/SettingsPage.jsx), En direct, la recherche, l'engrenage d'un jeu.
//
// `band` : { tone, icon, name, admin, facts, waiting, image } — `admin`, l'insigne de l'administration après un nom de compte ;
// `waiting`, ses faits sont en route. `title` : celui de la page ; `badge`, une marque après lui ; `remote`, le nom du serveur ami
// qu'on administre d'ici (chantier 73), pour ne jamais confondre ses réglages avec les nôtres. `lead` : ce que la page permet.
// `trail` : [{ label, to }], les pages d'où elle s'ouvre, le plus haut d'abord (Crumbs). `onBack` : le retour — sans lui, une page
// qu'on quitte par la barre du haut.
// UNE PAGE QUI EST TOUTE SA BANDE, du même nom et sans autre page (l'accueil de la machine, En direct), ne l'écrit qu'une fois.
// `home` : un écran d'où l'on part, sans page au-dessus de lui (En direct, « Pour commencer ») : sur un téléphone debout, la barre
// du haut reste, à la place de celle du retour.
// `bar` : la barre du haut d'une page d'avant tout compte (BrandBar) ; sans elle, celle de tout écran.
// `stage` : CE QUE LA PAGE POSE AU BAS DE L'ÉCRAN, D'UN BORD À L'AUTRE, COMME EN PARTIE (chantier 103 : la manette de l'éditeur
// de disposition) — `{ height, full, content }`. `height`, une longueur CSS : la page défile au-dessus d'elle ; `full` : elle a
// tout l'écran, et la page dessous n'a plus ni barre du haut ni contenu.
//
// À LA MANETTE : une page est un calque de la croix (`data-nav-layer`) ; HAUT et BAS restent dans sa colonne (`data-nav-zone`),
// GAUCHE va à sa bande, DROITE en revient.
const facts = (list) => (list || []).filter(Boolean);

export function BandArt({ band }) {
    return (
        <div className="gf-band-art" aria-hidden="true">
            {band.image ? <div className="gf-art-image">{band.image}</div> : <i className={`bi ${band.icon}`}></i>}
        </div>
    );
}

// Ce qu'une bande dit sous son nom ; `waiting` : ses faits arrivent, leur ligne tient déjà sa place.
export function BandFacts({ list, waiting = false }) {
    const told = facts(list);

    if (!told.length) {
        return waiting && <span className="gf-band-facts gf-ghost" aria-hidden="true"><u></u></span>;
    }

    return <span className="gf-band-facts">{told.map((fact, index) => <span key={index}>{fact}</span>)}</span>;
}

// LE NOM D'UNE BANDE TIENT DANS SA LARGEUR : un mot trop long (« Téléchargements », sur un téléphone couché) se dessine plus petit
// au lieu de se couper ; à moins des deux tiers de sa taille, il se coupe (le nom d'un joueur).
const SMALLEST = .66;

function BandName({ name, admin }) {
    const ref = useRef(null);

    useLayoutEffect(() => {
        const box = ref.current;
        const fit = () => {
            box.style.removeProperty("--fit");
            box.style.overflowWrap = "";
            const ratio = box.clientWidth / box.scrollWidth;

            if (ratio < 1) {
                box.style.setProperty("--fit", Math.max(SMALLEST, ratio * .98).toFixed(3));
                box.style.overflowWrap = ratio < SMALLEST ? "anywhere" : "";
            }
        };
        fit();
        document.fonts?.ready.then(() => box.isConnected && fit());
        window.addEventListener("resize", fit);

        return () => window.removeEventListener("resize", fit);
    }, [name, admin]);

    return <span ref={ref} className="gf-band-name"><AccountName name={name} admin={admin} /></span>;
}

export function Page({ band, title, badge = null, remote = "", lead = null, trail = [], onBack = null, index = null, tab = null, bar = null, home = false, stage = null, buttonPlace = undefined,
    boxRef = undefined, children }) {
    const { t } = useTranslation();
    const button = useButton();
    const upright = useLayoutKind() === "portrait";
    const [passed, setPassed] = useState(false);
    const main = useRef(null);
    const side = useRef(null);

    // L'ONGLET DU NAVIGATEUR DIT LA PAGE (`#1022`), et son historique avec lui : « Membres · GameFlex ».
    useEffect(() => {
        if (typeof title === "string" && title) {
            document.title = `${title} · GameFlex`;
        }

        return () => {
            document.title = "GameFlex";
        };
    }, [title]);

    // UNE PAGE COMMENCE EN HAUT : le même cadre sert à la suivante.
    useEffect(() => {
        (upright ? main.current : main.current?.querySelector(".gf-content"))?.scrollTo?.(0, 0);
        setPassed(false);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [title]);

    const back = onBack && (
        <button type="button" className={`${ICON_BUTTON} ${button("round")}`} data-nav data-key="sp-back" data-sound="back" aria-label={t("back")} title={t("back")} onClick={onBack}>
            <i className="bi bi-chevron-left"></i>
        </button>
    );
    const alone = title === band.name && !index;
    const heading = (
        <h1 className={`gf-page-title ${alone && !upright && !badge && !remote ? "visually-hidden" : ""}`}>{title}{badge}{remote && <span className="badge text-bg-warning">{remote}</span>}</h1>
    );
    // Sur un téléphone debout, la bande dit déjà d'où l'on vient quand la page est juste sous elle.
    const crumbs = trail.length > 0 ? <Crumbs trail={trail} /> : null;

    return (
        <main ref={main} className={`screen gf-settings gf-page tone-${band.tone} ${passed ? "gf-passed" : ""} ${stage ? "gf-staged" : ""} ${home ? "gf-home" : ""}`}
            style={stage ? { "--stage-h": stage.height } : undefined}
            data-nav-layer data-scroller={upright || undefined} onScroll={upright ? (event) => event.target === event.currentTarget
                && setPassed(event.currentTarget.scrollTop > (side.current?.offsetHeight || 0) * .4) : undefined}>
            {!stage?.full && (bar || <Topbar tab={tab} />)}
            {!stage?.full && (
                <>
                    {upright && !home && (
                        <div className="gf-bar">
                            <div>
                                {back}
                                <div className={alone ? "gf-alone" : undefined}>
                                    {crumbs || (!alone && <span className="gf-crumbs">{band.name}</span>)}
                                    <b>{title}</b>
                                </div>
                            </div>
                        </div>
                    )}
                    <aside ref={side} className={`gf-side ${band.image ? "gf-pictured" : ""}`}>
                        <BandArt band={band} />
                        {upright ? heading : (
                            <>
                                <div className="gf-side-head">
                                    {back}
                                    <div><BandName name={band.name} admin={band.admin} /><BandFacts list={band.facts} waiting={band.waiting} /></div>
                                </div>
                                {index && <nav className="gf-index" data-scroller data-nav-zone aria-label={typeof band.name === "string" ? band.name : undefined}>{index}</nav>}
                            </>
                        )}
                    </aside>
                    <div className="gf-content" data-scroller={!upright || undefined} data-nav-zone data-button-place={buttonPlace} ref={boxRef}>
                        {!upright && crumbs}
                        {!upright && heading}
                        {lead && <p className="gf-page-lead">{lead}</p>}
                        <PageHeading.Provider value={{ title, told: Boolean(lead) }}>{children}</PageHeading.Provider>
                    </div>
                </>
            )}
            {stage && <div className={`settings-stage ${stage.full ? "full" : ""}`} data-button-place={buttonPlace}>{stage.content}</div>}
        </main>
    );
}

// LE FIL D'ARIANE (le porteur, 2026-11-13 : « rajouter des fils d'Ariane dans les titres pour ne pas se perdre ») : les pages
// AU-DESSUS de celle-ci, chacune un lien, séparées par « / » ; la page elle-même est le titre, le fil ne la répète pas, ni le
// nom de sa bande. Il passe à la ligne quand il le faut, jamais coupé ; SUR UN TÉLÉPHONE DEBOUT, il tient sur la ligne du
// retour : trop long, il défile (`data-slides`, libs/input.js), posé sur sa fin (les pages les plus proches) ; un bord s'estompe quand
// il en reste derrière (`gf-before`, `gf-after`, styles/bands.css). À la manette, B remonte d'un niveau comme toujours.
// `onOpen` : un niveau qui n'est pas une adresse de cette page — l'accueil de GameFlex OS au-dessus de la création de
// l'administrateur, sur une autre origine (RootSetup.jsx).
const fadeEnds = (box) => {
    box.classList.toggle("gf-before", box.scrollLeft > 1);
    box.classList.toggle("gf-after", box.scrollWidth - box.clientWidth - box.scrollLeft > 1);
};

export function Crumbs({ trail }) {
    const { t } = useTranslation();
    const navigate = useNavigate();
    const line = useRef(null);
    const levels = trail.map((crumb) => crumb.label).join("/");

    useLayoutEffect(() => {
        const box = line.current;
        const settle = () => {
            box.scrollLeft = box.scrollWidth;
            fadeEnds(box);
        };
        settle();
        document.fonts?.ready.then(() => box.isConnected && settle());
        window.addEventListener("resize", settle);

        return () => window.removeEventListener("resize", settle);
    }, [levels]);

    return (
        <nav ref={line} className="gf-trail" data-slides aria-label={t("breadcrumb")} onScroll={(event) => fadeEnds(event.currentTarget)}>
            <ol className="gf-crumbs">
                {trail.map((crumb, index) => (
                    <li key={crumb.to}><CrumbLink crumb={crumb} index={index} onOpen={() => (crumb.onOpen ? crumb.onOpen() : navigate(crumb.to))} /></li>
                ))}
            </ol>
        </nav>
    );
}

// UN NIVEAU DU FIL : son adresse dans le routeur (`useHref`), sous le préfixe qui lui sert de base — `/<code>/admin` chez
// un serveur exploré, `/fe/account` sur le client —, pour ce qui ouvre le lien ailleurs (un nouvel onglet).
function CrumbLink({ crumb, index, onOpen }) {
    const href = useHref(crumb.to);

    return (
        <a href={href} data-nav data-key={`crumb-${index}`} onClick={(event) => {
            event.preventDefault();
            onOpen();
        }}>{crumb.label}</a>
    );
}
