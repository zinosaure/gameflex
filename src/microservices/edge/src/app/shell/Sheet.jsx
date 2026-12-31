import React, { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { useOverlayRoot } from "../libs/fullscreen.js";
import { focusElement, navigable, useLightBack, useScreenInput, writable } from "../libs/input.js";
import { InListing } from "../globals/listing.js";
import { SenseTone } from "../globals/sections.js";

// LA FEUILLE DU BAS (chantier 114 ; le porteur, 2026-12-29 : « Au lieu de mettre des modal, le mieux est de mettre de faire
// comme sur portrait. Ça prend le bas de l'écran. Le .container sera max 1200px […] mais le background lui sera 100% ») :
// une question, un choix, un renseignement, la liste d'un sélecteur, le clavier à l'écran. LA SEULE CHOSE QUI SE POSE
// PAR-DESSUS UNE PAGE : jamais une fenêtre au milieu, jamais un panneau sur le côté.
//
// Son fond d'un bord à l'autre, son contenu à 1200 points au plus, qui défile s'il est plus haut que l'écran ; `foot`, ses
// boutons, ne bougent pas. ELLE ATTEND SA RÉPONSE : L2, R2, Select et Start n'y font rien (`#1036`). Toucher à côté, ou B, la
// referme (`onClose`) ; elle redescend, puis s'en va. `tone` : le trait de sa couleur (globals/sections.js). À LA MANETTE,
// c'est le calque du dessus : la lumière y entre sur `focusKey`, sinon sur la première commande qui ne s'écrit pas ; partie,
// la lumière revient d'où elle venait. `input` : ce que ses boutons font de plus (le clavier).
//
// Une page de jeu ouverte dessous sait qu'il y en a une (`useSheetCount`) : le jeu n'entend rien tant qu'elle est là.
const LEAVE_MS = 180;

let open = 0;
const listeners = new Set();
const count = (delta) => {
    open += delta;
    listeners.forEach((listener) => listener());
};
const subscribe = (listener) => {
    listeners.add(listener);

    return () => listeners.delete(listener);
};
export const sheetCount = () => open;
export const useSheetCount = () => useSyncExternalStore(subscribe, sheetCount);
// LES REFERMER TOUTES, sans y répondre : le bouton Home referme le menu d'une partie et la question qu'il a ouverte (`#1031`).
const closers = new Set();
export const closeSheets = () => [...closers].forEach((close) => close());

export function Sheet({ label, title = null, tone = "sky", foot = null, focusKey = null, input = {}, className = "", onClose, children }) {
    const root = useOverlayRoot();
    const box = useRef(null);
    const leaves = useRef(null);
    const [leaving, setLeaving] = useState(false);
    useLightBack();

    useEffect(() => {
        count(1);

        return () => {
            clearTimeout(leaves.current);
            count(-1);
        };
    }, []);

    const close = useCallback(() => {
        if (!leaves.current) {
            setLeaving(true);
            leaves.current = setTimeout(onClose, LEAVE_MS);
        }
    }, [onClose]);

    useEffect(() => {
        closers.add(close);

        return () => closers.delete(close);
    }, [close]);

    useEffect(() => {
        const commands = navigable().filter((element) => box.current?.contains(element));

        focusElement(commands.find((element) => focusKey && element.dataset.key === focusKey) || commands.find((element) => !writable(element)) || null, true);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    useScreenInput({ back: close, switchTab: () => {}, select: () => {}, start: () => {}, ...input });

    return createPortal(
        <SenseTone.Provider value={null}>
            <InListing.Provider value={false}>
                <div className={`gf-veil tone-${tone}`} data-nav-layer onPointerDown={(event) => event.target === event.currentTarget && close()}>
                    <section ref={box} className={`gf-sheet ${leaving ? "gf-leaving" : ""} ${className}`} role="dialog" aria-modal="true"
                        aria-label={label || (typeof title === "string" ? title : undefined)}>
                        <div data-scroller>
                            {title && <h2 className="gf-sheet-title">{title}</h2>}
                            {typeof children === "function" ? children(close) : children}
                        </div>
                        {foot && <div className="gf-sheet-foot">{typeof foot === "function" ? foot(close) : foot}</div>}
                    </section>
                </div>
            </InListing.Provider>
        </SenseTone.Provider>,
        root,
    );
}

// CELLES QU'UN GESTE OUVRE D'UN APPEL (bricks/use-confirm.jsx), l'une après l'autre : `openSheet({ render })`, où `render(leave)`
// rend une Sheet et `leave()` la retire. Montées une fois, au bout de l'application (index.js, SheetHost), dans ses
// fournisseurs.
let asked = [];
let counter = 0;
const askers = new Set();
const ask = (next) => {
    asked = next;
    askers.forEach((listener) => listener());
};

export function openSheet(render) {
    counter += 1;
    const id = counter;

    ask([...asked, { id, render }]);

    return () => ask(asked.filter((entry) => entry.id !== id));
}

export function SheetHost() {
    const shown = useSyncExternalStore((listener) => {
        askers.add(listener);

        return () => askers.delete(listener);
    }, () => asked);

    return shown.map((entry) => <React.Fragment key={entry.id}>{entry.render(() => ask(asked.filter((other) => other.id !== entry.id)))}</React.Fragment>);
}
