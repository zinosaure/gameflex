import React, { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLocation, useNavigate } from "react-router-dom";
import { useLook } from "../libs/appearance.js";
import { enterHeader, focusElement, useScreenInput } from "../libs/input.js";
import { useLayoutKind } from "../libs/layout.js";
import { rememberList } from "../libs/tabs.js";
import { useRemoteAdmin } from "../libs/remote-admin.js";
import { AccountName } from "../bricks/AccountName.jsx";
import NavRow from "../bricks/NavRow.jsx";
import { Rows } from "../bricks/Rows.jsx";
import { BandArt, BandFacts } from "../shell/Page.jsx";
import { leaveSettings, Topbar } from "../shell/Shell.jsx";
import { openerOf, useListTitle, useSearchParam, useSettingsNavigation } from "./SettingsPage.jsx";

// Routes : /account, /admin, /about — LES BANDES D'UNE LISTE (chantier 114, `#1066` ; styles/bands.css), à la place des
// sections et de leurs lignes : une bande par groupe, sa couleur et son icône ; ouverte, elle prend la place et montre ses
// lignes ; fermée, elle dit son nom et ses faits. Sur un écran large ou couché, un mur ; sur un téléphone debout, une pile.
// « Grands titres », l'autre dessin au choix (libs/appearance.js), pose les mêmes lignes autrement : la structure est ici, la
// forme dans le style.
//
// LA BANDE OUVERTE EST DANS L'ADRESSE (`?band=`) : le retour d'une page, un rechargement et un lien la retrouvent.
//
// À LA MANETTE, SUR UN MUR : GAUCHE et DROITE passent d'une bande à l'autre, la lumière avec elles quand elle est dans les
// lignes ; BAS ou A y entrent ; HAUT, à la première, monte à la barre du haut. Les grands titres se suivent de haut en bas :
// HAUT et BAS y changent de titre, DROITE ou A entrent dans ses lignes, GAUCHE en sort. DEBOUT, tout se suit de haut en bas :
// le titre d'une bande fermée est un bouton comme les lignes ; A l'ouvre et entre dans les siennes. B quitte les réglages. À la souris, la bande qu'on survole s'ouvre ;
// une souris immobile n'ouvre rien : une bande qui s'élargit passerait sous elle.

// LA PLACE D'UNE BANDE FERMÉE sur un mur : la bande ouverte en vaut `OPEN`, l'écart et la marge du titre sont en rem — les
// valeurs de bands.css (.gf-wall, .gf-band-head).
const OPEN = 4.4;
const GAP = .56;
const MARGIN = 1.8;
const NAME_SIZE = 1.32;

// LES GRANDS TITRES S'ÉLOIGNENT DU CHOISI, plus petits et plus pâles : en rem, le premier écart, les suivants, l'échelle.
const WHEEL = { short: [2.4, 1.7, .6], other: [4.4, 2.9, .52] };
const wheelOf = (distance, layout) => {
    const [first, step, size] = WHEEL[layout] || WHEEL.other;
    const far = Math.abs(distance);

    return {
        "--shift": `${distance ? Math.sign(distance) * (first + (far - 1) * step) : 0}rem`,
        "--size": distance ? size : 1,
        "--fade": distance ? Math.max(.26, .64 - far * .07) : 1,
    };
};

// UN TITRE TIENT-IL DANS UNE BANDE FERMÉE ? Mesuré sur les trois listes à la fois (`lists`, les titres de chacune) : la forme ne
// change pas quand on passe de l'une à l'autre. Un nom de joueur n'y compte pas, il se coupe.
const ruler = document.createElement("canvas").getContext("2d");
function namesFit(lists) {
    const style = getComputedStyle(document.documentElement);
    const read = (name) => style.getPropertyValue(name).trim();
    const rem = parseFloat(style.fontSize);
    const room = (count) => (window.innerWidth - GAP * rem * (count - 1)) / (count - 1 + OPEN) - MARGIN * rem;
    ruler.font = `${read("--title-style") || "normal"} ${read("--title-weight")} ${NAME_SIZE * rem * (Number(read("--title-scale")) || 1)}px ${read("--font-title")}, sans-serif`;

    return lists.every((names) => names.flatMap((name) => name.split(/\s+/)).every((word) => ruler.measureText(word).width <= room(names.length)));
}

// Les bandes fermées écrites sur la tranche : un téléphone couché, un choix du joueur, ou des titres trop longs.
function useEdges(lists, look, layout) {
    const [tight, setTight] = useState(() => !namesFit(lists));

    useEffect(() => {
        let current = true;
        const measure = () => current && setTight(!namesFit(lists));
        measure();
        // La police d'un titre arrive après coup, et la mesure en dépend.
        document.fonts?.ready.then(measure);
        window.addEventListener("resize", measure);

        return () => {
            current = false;
            window.removeEventListener("resize", measure);
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [JSON.stringify(lists), look]);

    return layout === "short" || look.closed === "edge" || tight;
}

// `bands` : celles de la liste, prêtes à se montrer (Settings.jsx, useBands). `lists` : les titres des trois listes, à mesurer.
export default function Bands({ root, bands, lists }) {
    const navigate = useNavigate();
    const location = useLocation();
    const layout = useLayoutKind();
    const look = useLook();
    const remote = useRemoteAdmin();
    const title = useListTitle(`/${root}`);
    const { open } = useSettingsNavigation();
    const edges = useEdges(lists, look, layout);
    const [chosen, setChosen] = useSearchParam("band", bands[0]?.key);
    const wall = useRef(null);
    const mouse = useRef({ x: -1, y: -1 });
    // La lumière suit dans les lignes de la bande qu'on ouvre, depuis celles d'une autre ou, debout, depuis son titre.
    const follow = useRef(false);
    const at = Math.max(0, bands.findIndex((band) => band.key === chosen));
    const upright = layout === "portrait";
    const titles = look.menus === "titles" && !upright;

    const rows = () => Array.from(wall.current?.querySelectorAll(".gf-band.open .gf-band-rows [data-nav]") || []).filter((row) => !row.disabled);
    const inRows = (element) => Boolean(element?.closest?.(".gf-band-rows"));
    const go = (index) => {
        if (index === at || !bands[index]) {
            return false;
        }
        follow.current = inRows(document.activeElement) || (upright && Boolean(document.activeElement?.closest?.(".gf-band-head")));
        document.activeElement?.blur?.();
        setChosen(bands[index].key);

        return true;
    };

    useEffect(() => {
        document.title = `${title} · GameFlex`;

        return () => {
            document.title = "GameFlex";
        };
    }, [title]);

    // La liste que l'engrenage rouvrira ; celle d'un serveur exploré n'est pas la nôtre.
    useEffect(() => {
        if (!remote) {
            rememberList(root);
        }
    }, [root, remote]);

    // LA LUMIÈRE REVIENT À LA LIGNE QUI A OUVERT LA PAGE d'où l'on revient.
    useEffect(() => {
        const key = openerOf(location.pathname);

        focusElement(key && rows().find((row) => row.dataset.key === key), true);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [root]);

    useEffect(() => {
        if (upright) {
            wall.current?.querySelector(".gf-band.open")?.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
        }
        if (follow.current) {
            follow.current = false;
            focusElement(rows()[0], true, upright);
        }
    }, [at, upright]);

    useScreenInput({
        back: () => leaveSettings(navigate, location),
        direction: (direction, current) => {
            const lit = inRows(current);

            if (upright) {
                const step = { left: -1, right: 1 }[direction];

                return Boolean(step) && (go(at + step) || true);
            }
            const step = (titles ? { up: -1, down: 1 } : { left: -1, right: 1 })[direction];

            if (titles && lit) {
                // Dans les lignes d'un grand titre, HAUT et BAS les parcourent.
                if (direction === "left") {
                    current.blur();
                }

                return direction === "left" || direction === "right";
            }
            if (step) {
                if (!go(at + step) && titles && step < 0) {
                    enterHeader();
                }

                return true;
            }
            if (lit) {
                return false;
            }
            if (direction === (titles ? "right" : "down")) {
                focusElement(rows()[0]);
            } else if (direction === "up") {
                enterHeader();
            }

            return true;
        },
        activate: (current) => {
            if (upright || inRows(current) || current?.closest?.(".gf-band-head, .topbar")) {
                return false;
            }
            focusElement(rows()[0]);

            return true;
        },
    });

    const hover = (event, index) => {
        const moved = event.clientX !== mouse.current.x || event.clientY !== mouse.current.y;
        mouse.current = { x: event.clientX, y: event.clientY };

        if (event.pointerType === "mouse" && moved && !upright) {
            go(index);
        }
    };

    return (
        <main className="screen gf-settings" data-nav-layer>
            <div className={`gf-backs tone-${bands[at]?.tone}`} aria-hidden="true">
                {[1, .72, .9, .6, .8].map((light) => <div key={light} className="gf-band-art" style={{ filter: `brightness(${light})` }}><i className={`bi ${bands[at]?.icon}`}></i></div>)}
            </div>
            <div ref={wall} className={`gf-wall ${edges && !upright && !titles ? "gf-edges" : ""}`} data-scroller={upright || undefined}
                style={{ "--rows": Math.max(0, ...bands.map((band) => band.entries.length)) }}>
                {bands.map((band, index) => (
                    <Band key={band.key} band={band} open={index === at} upright={upright} style={titles ? wheelOf(index - at, layout) : undefined}
                        onOpen={() => go(index)} onHover={(event) => hover(event, index)} onEntry={open} />
                ))}
            </div>
            <Topbar tab={root} />
        </main>
    );
}

// UNE BANDE : son art, son titre et ses faits, ses lignes. Fermée, ses lignes ne se touchent pas (`inert`).
function Band({ band, open, upright, style, onOpen, onHover, onEntry }) {
    const { t } = useTranslation();

    return (
        <section className={`gf-band tone-${band.tone} ${open ? "open" : ""}`} style={style} onPointerMove={onHover}>
            <BandArt band={band} />
            <div className="gf-band-in">
                <button type="button" className="gf-band-head" data-nav={(upright && !open) || undefined} data-key={`b-${band.key}`} aria-expanded={open} aria-controls={`band-${band.key}`}
                    onClick={onOpen}>
                    <i className={`bi ${band.icon}`} aria-hidden="true"></i>
                    <span><span className="gf-band-name"><AccountName name={band.name} admin={band.admin} /></span><BandFacts list={band.facts} waiting={band.waiting} /></span>
                </button>
                <div id={`band-${band.key}`} className="gf-band-rows" data-scroller={(open && !upright) || undefined} inert={open ? undefined : ""}
                    aria-label={t("settings.bandRows", { name: band.name })} role="group">
                    <Rows>
                        {band.entries.map((entry) => (
                            <NavRow key={entry.key} id={`s-${entry.key}`} label={entry.label} value={entry.value} opens={entry.opens} disabled={entry.disabled} notice={entry.notice}
                                onOpen={() => (entry.path ? onEntry(entry.path, `s-${entry.key}`) : entry.open())} />
                        ))}
                    </Rows>
                </div>
            </div>
        </section>
    );
}
