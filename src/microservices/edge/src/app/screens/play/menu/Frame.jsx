import React, { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { FoldedSteps } from "../../../bricks/use-steps.js";
import { focusElement, useScreenInput, writable } from "../../../libs/input.js";
import { useLayoutKind } from "../../../libs/layout.js";
import { PageHeading } from "../../../globals/sections.js";
import { BandFacts } from "../../../shell/Page.jsx";
import { Clock } from "../../../shell/Shell.jsx";

// LE CADRE DU MENU D'UNE PARTIE (chantier 114, #218 ; le porteur, 2026-12-28 : « On laissera tomber le menu flottant et les
// offcanvas », puis le 2026-12-29) : CINQ ICÔNES NUES en bas de l'image, puis le panneau de celle où l'on appuie. Deux étages qui ne
// se mêlent jamais (« quand on joue avec une manette, le focus sera difficile. Tandis que si on insiste à cliquer avant d'entrer
// dans un menu ce sera plus gérable ») :
//
//                  sur les icônes                 dans un panneau
//   gauche, droite d'une icône à l'autre          d'un choix à l'autre, sur la même ligne
//   haut, bas      rien                           d'une ligne à l'autre, sans jamais sortir du panneau
//   A              entre                          appuie
//   B              rend la partie                 revient à la page d'avant, puis aux icônes, sur la même
//   L1, R1 (L2, R2) l'icône voisine               le panneau voisin
//
// Au doigt : toucher une icône ouvre son panneau, la toucher de nouveau le referme, toucher l'image rend la partie. LE MÊME MENU DEBOUT ET
// COUCHÉ, une seule colonne (« ne pas mettre 2 colonnes pour les éléments ») : le panneau se pose au-dessus de la rangée, une pointe
// vers son icône. Debout, il prend la largeur et reste sous l'image du jeu — ses lignes se serrent s'il le faut (`--tight`) ; couché,
// ses lignes sont aussi aérées et ce qui dépasse défile sous son en-tête, un chevron en bas le dit.
//
// SON EN-TÊTE NE SE CONFOND PAS AVEC SES LIGNES (le porteur, 2026-12-30 : « mettre un border bottom avec shadow dans le header pour distinguer
// que c'est le titre et aussi mettre les sous-titres (des valeurs) sur une autre ligne et changer l'icône flèche bas pour un icone de close ») :
// un trait et une ombre dessous, ses valeurs sous son titre, une croix pour le refermer ; la flèche vers le bas est celle d'un choix.
//
// `menu` : `{ icon, path }` — l'icône, et ce qu'on y a ouvert : `null`, on est sur les icônes ; `[]`, dans son panneau ; `["players",
// "invite"]`, une page ouverte de là. CE QU'ON A QUITTÉ RESTE DESSOUS, tel quel (sa recherche, sa page, où l'on en était).
// `icons` : [{ key, icon, name, short, tone, badge, facts, page(path) }], où `page` rend `{ title, facts, body, focusKey }`.
const Nav = createContext(null);

// Ce que les pages du menu en attendent : ouvrir une page (`open`), revenir (`back`), rendre la partie (`close`).
export const useMenuNav = () => useContext(Nav);

export function useGameMenu() {
    const [menu, setMenu] = useState(null);
    const last = useRef("session");
    const go = useCallback((next) => {
        last.current = next.icon;
        setMenu(next);
    }, []);
    // Les icônes, sur celle qu'on avait choisie, ou sur celle qui attend une réponse (`icon`).
    const open = useCallback((icon = null) => setMenu((current) => current || { icon: icon || last.current, path: null }), []);
    const close = useCallback(() => setMenu(null), []);

    return { menu, go, open, close };
}

// LES LIGNES D'UN PANNEAU DEBOUT SE SERRENT, du plus aéré au plus serré, jusqu'à tenir sous l'image du jeu.
const TIGHT = [1, .94, .88, .82, .76, .7, .64];

// La première commande d'une page, jamais un champ : il ferait surgir le clavier d'un téléphone.
const firstOf = (lines) => Array.from(lines?.querySelectorAll("[data-nav]") || []).find((element) => !element.disabled && element.offsetParent !== null && !writable(element)) || null;

export function GameMenu({ menu, onGo, onClose, icons, title, line }) {
    const { t } = useTranslation();
    const layout = useLayoutKind();
    const upright = layout === "portrait";
    const at = Math.max(0, icons.findIndex((entry) => entry.key === menu.icon));
    const icon = icons[at];
    const inside = menu.path !== null;
    const path = menu.path || [];
    const place = `${icon.key}/${path.join("/")}`;
    const root = useRef(null);
    const panel = useRef(null);
    const lines = useRef(null);
    // D'où chaque page s'est ouverte : la lumière y revient.
    const openers = useRef([]);
    const back = useRef(null);

    // Chaque page du chemin, de la racine à celle qu'on lit.
    const pages = inside ? [[], ...path.map((_, index) => path.slice(0, index + 1))].map((steps) => ({ steps, ...icon.page(steps) })) : [];
    const top = pages[pages.length - 1];

    const enter = useCallback((key) => {
        openers.current = [];
        back.current = null;
        onGo({ icon: key, path: [] });
    }, [onGo]);
    const fold = () => {
        openers.current = [];
        onGo({ icon: icon.key, path: null });
    };
    const nav = {
        open: (name) => {
            openers.current.push(document.activeElement?.dataset?.key || null);
            back.current = null;
            onGo({ icon: icon.key, path: [...path, name] });
        },
        back: () => {
            back.current = openers.current.pop() || null;
            onGo({ icon: icon.key, path: path.slice(0, -1) });
        },
        close: onClose,
    };
    const neighbour = (delta) => {
        const next = icons[inside ? (at + delta + icons.length) % icons.length : Math.min(icons.length - 1, Math.max(0, at + delta))];

        inside ? enter(next.key) : onGo({ icon: next.key, path: null });
    };

    // LA LUMIÈRE : sur l'icône ; dans un panneau, sur la ligne d'où l'on revient, celle que la page désigne, ou la première.
    useLayoutEffect(() => {
        if (!inside) {
            focusElement(root.current.querySelector(`[data-key="gm-${icon.key}"]`), true);

            return;
        }
        const wanted = back.current || top.focusKey;
        const found = wanted ? lines.current.querySelector(`[data-key="${CSS.escape(wanted)}"]`) : null;
        focusElement(found && !found.disabled ? found : firstOf(lines.current), true);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [place, inside]);

    useScreenInput({
        back: () => (path.length ? nav.back() : inside ? fold() : onClose()),
        switchTab: neighbour,
        letter: neighbour,
        select: () => {},
        start: () => {},
        fallback: () => (inside ? firstOf(lines.current) : root.current.querySelector(`[data-key="gm-${icon.key}"]`)),
    });

    // LA PLACE DU PANNEAU. Debout, jusqu'à l'image du jeu : ses lignes se serrent pour y tenir ; s'il en a encore trop, il défile. Couché,
    // jusqu'en haut de l'écran. CE QU'IL ATTEINT S'EFFACE (`data-covered`, play.css), jamais coupé en deux : debout, les mesures et la marque
    // sous l'image ; couché, le titre du jeu et l'heure.
    useLayoutEffect(() => {
        if (!inside) {
            return undefined;
        }
        const stage = root.current.parentElement;
        const fit = () => {
            const box = panel.current;
            const foot = box.getBoundingClientRect().bottom;
            const picture = upright ? stage.querySelector("video")?.getBoundingClientRect().bottom || 0 : 0;
            const ceiling = root.current.getBoundingClientRect().top + 10;
            const room = foot - (upright && picture < foot ? picture + 8 : ceiling);
            const height = () => box.offsetHeight - lines.current.clientHeight + lines.current.scrollHeight;

            box.style.maxHeight = "none";
            for (const tight of upright ? TIGHT : [1]) {
                box.style.setProperty("--tight", tight);

                if (height() <= room) {
                    break;
                }
            }
            // Un panneau garde de quoi se lire, quitte à passer sur l'image d'un écran très court.
            box.style.maxHeight = `${Math.round(Math.max(room, Math.min(foot - ceiling, root.current.clientHeight * .5)))}px`;
            const reached = stage.querySelector(upright ? ".play-under" : ".play-sign");
            stage.toggleAttribute("data-covered", Boolean(reached) && box.getBoundingClientRect().top < reached.getBoundingClientRect().bottom);
        };
        fit();
        document.fonts?.ready.then(() => panel.current && fit());
        window.addEventListener("resize", fit);

        return () => {
            window.removeEventListener("resize", fit);
            stage.removeAttribute("data-covered");
        };
    }, [place, inside, upright]);

    // CE QUI SUIT SE DEVINE : le bas de la liste s'efface, et un chevron dit qu'il en reste. Ce qui précède passe sous l'en-tête.
    const hint = useCallback(() => {
        const list = lines.current;

        if (list) {
            list.classList.toggle("gf-below", list.scrollHeight - list.clientHeight - list.scrollTop > 3);
        }
    }, []);
    useEffect(() => {
        if (!inside || typeof ResizeObserver === "undefined") {
            hint();

            return undefined;
        }
        const observer = new ResizeObserver(hint);
        observer.observe(lines.current);
        observer.observe(lines.current.firstElementChild);

        return () => observer.disconnect();
    }, [place, inside, hint]);

    return (
        <div ref={root} className={`play-menu ${inside ? "gf-inside" : ""}`} data-nav-layer onClick={(event) => event.target === event.currentTarget && onClose()}>
            <div className="play-floor" aria-hidden="true"></div>
            {!upright && (
                <div className="play-sign">
                    <div><b>{title}</b><small>{line}</small></div>
                    <Clock />
                </div>
            )}
            {inside && (
                <section ref={panel} className={`play-panel tone-${icon.tone}`} role="dialog" aria-label={top.title} style={{ "--at": at }}>
                    <header className="play-panel-head">
                        {path.length > 0 && (
                            <button type="button" className="play-panel-turn" tabIndex={-1} data-key="gm-back" data-sound="back" aria-label={t("back")} title={t("back")}
                                onClick={nav.back}><i className="bi bi-chevron-left"></i></button>
                        )}
                        <div>
                            <b>{top.title}</b>
                            <BandFacts list={top.facts} />
                        </div>
                        <button type="button" className="play-panel-turn" tabIndex={-1} data-key="gm-fold" data-sound="back" aria-label={t("play.menu.fold")} title={t("play.menu.fold")}
                            onClick={fold}><i className="bi bi-x-lg"></i></button>
                    </header>
                    <Nav.Provider value={nav}><FoldedSteps.Provider value={false}>
                        {pages.map((page, index) => {
                            const last = index === pages.length - 1;

                            return (
                                <div key={`${icon.key}/${page.steps.join("/")}`} ref={last ? lines : undefined} className="play-lines" hidden={!last} data-scroller={last || undefined}
                                    data-nav-zone onScroll={last ? hint : undefined}>
                                    <div><PageHeading.Provider value={{ title: page.title, told: false }}>{page.body}</PageHeading.Provider></div>
                                </div>
                            );
                        })}
                    </FoldedSteps.Provider></Nav.Provider>
                    <i className="play-panel-more bi bi-chevron-down" aria-hidden="true"></i>
                </section>
            )}
            <nav className="play-row" aria-label={t("play.menu.title")}>
                {icons.map((entry, index) => {
                    const current = inside && index === at;

                    return (
                        <button key={entry.key} type="button" className={`play-icon tone-${entry.tone}`} data-nav={inside ? undefined : ""} data-key={`gm-${entry.key}`} aria-expanded={current}
                            title={entry.name} aria-label={entry.name}
                            onFocus={() => !inside && entry.key !== icon.key && onGo({ icon: entry.key, path: null })} onClick={() => (current ? fold() : enter(entry.key))}>
                            <i className={`bi ${entry.icon}`} aria-hidden="true"></i>
                            <span>{entry.short || entry.name}</span>
                            {entry.badge > 0 && <em className="gf-badge">{entry.badge}</em>}
                        </button>
                    );
                })}
            </nav>
        </div>
    );
}
