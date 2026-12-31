import { useEffect, useRef } from "react";
import { playSound, wakeAudio } from "./sounds.js";
import { padKind, setInputKind } from "./glyphs.js";
import { padButtons } from "../engine/libs/gamepad-preferences.js";
import { connectedGamepads } from "../engine/libs/key-mapping.js";
import { isSessionPad } from "../engine/libs/standard-pad.js";

// UNE SEULE NAVIGATION, pour le clavier, la croix d'une manette (Gamepad API)
// et la télécommande d'un téléviseur — le doigt et la souris passent par les
// clics ordinaires.
//
// L'algorithme est celui de la maquette E (et de Skeleton.navigateFocus) :
// l'élément focalisable le plus proche dans la direction, rangée par rangée,
// avec des sauts déclarés (`data-up`, `data-down`, `data-left`, `data-right`)
// que l'écran résout. Chaque écran pose son gestionnaire (`useScreenInput`) :
// il voit la flèche (`direction`) et A (`activate`) avant l'algorithme — les
// consoles et la bibliothèque gardent HAUT et BAS pour changer de page — et dit
// ce que font Retour, X, Y, L2/R2, Select et Start. Un geste qu'aucun écran ne
// prend va à la barre du haut (Shell.jsx) : L2/R2 la parcourent, Select ouvre et
// referme les réglages, Start ramène à En direct — sur tous les écrans. Pendant une question (use-confirm.jsx), rien de tout cela : elle attend sa réponse.
//
// UNE TOUCHE PAR GESTE (le porteur, 2026-11-12, à la vraie manette). La manette suit
// la disposition standard de la Gamepad API ; le clavier a un équivalent pour chacune :
//
//   geste                 manette (indice)        clavier
//   ───────────────────   ─────────────────────   ──────────────────────────────
//   haut, bas, gauche,    croix (12, 13, 14, 15)  flèches
//   droite
//   OK / A                bouton sud (0) — Croix  Entrée, Espace
//   Retour / B            bouton est (1) — Rond   Échap, Retour arrière
//   X                     bouton ouest (2) —      X
//                         Carré
//   Y                     bouton nord (3) —       Y
//                         Triangle
//   parcourir la barre    L2, R2 (6, 7)           Q, E — PageUp, PageDown
//   du haut (le nom, les    et la croix dans la barre : gauche, droite
//   onglets, la loupe,
//   l'engrenage)
//   les réglages          Select (8)              M, Menu
//   (les ouvrir, les fermer)
//   En direct (l'accueil) Start (9)               S
//   la lettre d'avant,    L1, R1 (4, 5)           Maj + la lettre voulue
//   d'après (une biblio-
//   thèque, `#1040`)
//   le menu d'une partie  Home (16), ou le        Échap, ou la touche réglée
//   (la page de jeu ;     bouton qu'on lui donne  sur HOME
//   l'ouvrir, le refermer) (gamepad-preferences.js)
//
// Ce que font A, B, X et Y selon l'écran :
//   - les consoles : A ouvre la bibliothèque, où que soit la lumière (leurs réglages
//     sont dans Réglages › Administration › Consoles : Y n'y fait rien) ;
//   - la fiche d'un jeu : A lance le jeu (Jouer, Continuer, Reprendre — comme le
//     bouton), B ferme le panneau ouvert, sinon éteint la lumière, sinon revient
//     aux consoles ; Y ouvre les réglages du jeu, X la recherche ;
//   - un panneau : A active, B le referme ; dans celui de la recherche, une lettre tapée va dans son champ (`typeTo`) ;
//   - un réglage qui va s'enregistrer : X l'annule, le temps du décompte (`takeX`).
// Les notifications n'ont plus de touche : elles restent sur la cloche.
//
// Une croix tenue, L1 et R1 aussi, se répètent (380 ms, puis toutes les 110 ms). Chaque geste a son son (libs/sounds.js) : un déplacement, valider
// (A), annuler (B). L3 et R3 sont libres.

const stack = [];
const root = () => document.documentElement;

export function useScreenInput(handler) {
    const ref = useRef(handler);
    ref.current = handler;

    useEffect(() => {
        const entry = { get: () => ref.current };
        stack.push(entry);

        return () => {
            const index = stack.indexOf(entry);

            if (index >= 0) {
                stack.splice(index, 1);
            }
        };
    }, []);
}

// La même chose hors d'un composant : la fenêtre de confirmation de Skeleton (bricks/, useConfirm), posée par le
// code de Skeleton et non par React. Rend de quoi la retirer.
export function pushScreenInput(handler) {
    const entry = { get: () => handler };
    stack.push(entry);

    return () => {
        const index = stack.indexOf(entry);

        if (index >= 0) {
            stack.splice(index, 1);
        }
    };
}

// SEUL LE RETOUR CHANGE, le temps d'une ligne ouverte sur ses gestes (bricks/BandRow.jsx) : tout le reste va à l'écran du dessous. Rend de
// quoi le retirer.
export function pushScreenBack(back) {
    const below = stack[stack.length - 1];
    const entry = { get: () => ({ ...(below?.get() || {}), back }) };
    stack.push(entry);

    return () => {
        const index = stack.indexOf(entry);

        if (index >= 0) {
            stack.splice(index, 1);
        }
    };
}

const top = () => stack.length ? stack[stack.length - 1].get() : {};

// Ce qui se focalise : visible, actif, hors d'un calque inerte, et dans le
// calque du dessus quand il y en a un (« Toutes les consoles »).
export const navigable = () => {
    const layers = document.querySelectorAll("[data-nav-layer]");
    const scope = layers.length ? layers[layers.length - 1] : document.getElementById("root");

    return Array.from(scope.querySelectorAll("[data-nav]"))
        .filter((element) => !element.disabled && element.offsetParent !== null && !element.closest("[inert]"));
};

// Ce qu'un conteneur montre vraiment : sans ce que couvrent ses bords (`scroll-padding`).
const clearOf = (scroller, frame) => {
    const style = getComputedStyle(scroller);

    return { top: frame.top + (parseFloat(style.scrollPaddingTop) || 0), bottom: frame.bottom - (parseFloat(style.scrollPaddingBottom) || 0) };
};

// Faire défiler le conteneur (`data-scroller`) pour que l'élément choisi reste en vue.
const reveal = (element, instant) => {
    const file = element.closest("[data-slides]");
    const scroller = element.closest("[data-scroller]");

    // UNE CARTE D'UNE FILE QUI DÉFILE DE CÔTÉ (bricks/Slides.jsx) : la file la montre en entier.
    if (file) {
        const box = element.getBoundingClientRect(), frame = file.getBoundingClientRect();
        const left = box.left < frame.left + 4 ? box.left - frame.left - 4 : box.right > frame.right - 4 ? box.right - frame.right + 4 : 0;

        if (left) {
            file.scrollBy({ left, behavior: instant ? "auto" : "smooth" });
        }
    }

    if (!scroller) {
        return;
    }
    // Toute la ligne, pas seulement ce qui tient la lumière : l'interrupteur d'une SwitchRow ou le champ d'une TextRow
    // sont sous leur titre, que la ligne amenée par le haut laissait sous l'en-tête du panneau (`#892`). UNE LIGNE PLUS HAUTE QUE LA PLACE
    // (un calendrier, sur un téléphone couché) ne se montre pas en entier : c'est alors ce qui tient la lumière.
    const frame = scroller.getBoundingClientRect(), row = (element.closest(".gf-row") || element).getBoundingClientRect();
    const box = row.height > frame.height * 0.8 ? element.getBoundingClientRect() : row;
    const margin = Math.min(box.height * 0.6, frame.height * 0.2);
    const behavior = instant ? "auto" : "smooth";
    // Le haut de l'élément reste toujours visible : sur un écran bas, une
    // jaquette plus haute que la place n'est jamais coupée par le haut.
    const edge = Math.min(margin, 16);
    // CE QUI COUVRE LE HAUT DU CONTENEUR (`scroll-padding-top`) : la barre du haut, posée par-dessus une page — une ligne ne
    // s'arrête pas dessous ; ni sous ce qui en couvre le bas (le décompte d'un enregistrement, bricks/save-countdown.jsx).
    const { top, bottom } = clearOf(scroller, frame);

    if (box.top < top + edge) {
        scroller.scrollBy({ top: box.top - top - edge, behavior });
    } else if (box.bottom > bottom - margin) {
        scroller.scrollBy({ top: Math.min(box.bottom - bottom + margin, box.top - top - edge), behavior });
    }
};

// CE QUI VIENT DE S'OUVRIR À SA PLACE SE MONTRE EN ENTIER (bricks/BandRow.jsx, DropRow.jsx), au doigt aussi ; plus haut que l'écran, par son
// haut. `last` : son dernier morceau, quand il en a deux (la ligne d'un choix, puis sa liste).
export const revealWhole = (element) => {
    const scroller = element?.closest("[data-scroller]");

    if (!scroller) {
        return;
    }
    const frame = scroller.getBoundingClientRect();
    const whole = element.getBoundingClientRect();
    const { top, bottom } = clearOf(scroller, frame);
    const over = Math.min(whole.bottom - bottom + 16, whole.top - top - 8);

    if (over > 0) {
        scroller.scrollBy({ top: over, behavior: "smooth" });
    }
};
// Le temps qu'un Fold s'ouvre (pieces.css, `.gf-fold`).
export const FOLD_MS = 260;

// AU DOIGT ET À LA SOURIS, la lumière ne se voit pas (`pointing` : onPointerDown, keyInput).
export const pointing = () => root().classList.contains("pointing");

// `still` : la lumière se pose sans que le conteneur défile.
export const focusElement = (element, instant = false, still = false) => {
    if (!element) {
        return false;
    }
    element.focus({ preventScroll: true });
    if (!still) {
        reveal(element, instant);
    }

    return true;
};

// LA LUMIÈRE REVIENT D'OÙ ELLE VENAIT quand un panneau s'en va (`#1048`) : la ligne ou le bouton d'où il s'est ouvert. Elle
// s'éteignait, A n'ouvrait plus rien, et la croix repartait du haut de la page. Qui la pose ailleurs passe avant ; une page
// qu'on a quittée entre-temps a la sienne ; une partie n'en a pas (Entrée y cliquerait le bouton du menu).
let lastOpener = null;

// CE QUI PART DE SA LISTE LÈGUE LA LUMIÈRE À SA VOISINE (bricks/BandRow.jsx) : un élément qu'on vient de retirer emporte la ligne d'où sa
// question s'est ouverte. La lumière va à la voisine, tout de suite ou quand la question s'en va.
const heirs = new WeakMap();
export const bequeathLight = (leaving, heir) => {
    heirs.set(leaving, heir);

    if (leaving.contains(document.activeElement)) {
        requestAnimationFrame(() => document.activeElement === document.body && heir?.isConnected && focusElement(heir, true));
    }
};
const heirOf = (element) => {
    for (let node = element; node; node = node.parentElement) {
        if (heirs.has(node)) {
            return heirs.get(node);
        }
    }

    return null;
};

export function useLightBack() {
    useEffect(() => {
        // UNE QUESTION QUI EN SUIT UNE AUTRE s'ouvre quand rien n'a plus la lumière : elle revient d'où la première venait.
        const opener = document.activeElement === document.body && lastOpener?.isConnected ? lastOpener : document.activeElement;
        const { pathname } = window.location;
        lastOpener = opener;

        return () => {
            requestAnimationFrame(() => {
                const target = opener.isConnected ? opener : heirOf(opener);

                if (document.activeElement === document.body && window.location.pathname === pathname && !navigationSuspended && !writable(target)
                    && navigable().includes(target)) {
                    focusElement(target, true);
                }
            });
        };
    }, []);
}

const resolve = (override) => {
    const custom = top().resolve?.(override);

    if (custom !== undefined) {
        return custom;
    }

    return document.querySelector(`[data-key="${CSS.escape(override)}"]`);
};

// CHOISIR UNE OPTION D'UN SÉLECTEUR, comme au doigt : l'événement `change` part (le `onChange` de React).
export const chooseOption = (select, index) => {
    select.selectedIndex = index;
    select.dispatchEvent(new Event("change", { bubbles: true }));
};

// GAUCHE et DROITE passent à l'option suivante qui n'est pas grisée, sans ouvrir la liste ; A l'ouvre (`activate`).
export const cycleSelect = (select, step) => {
    const options = Array.from(select.options);
    let index = select.selectedIndex + step;

    while (index >= 0 && index < options.length && options[index].disabled) {
        index += step;
    }

    if (index < 0 || index >= options.length) {
        return false;
    }
    chooseOption(select, index);

    return true;
};

// Une glissière (`input[type=range]`) : GAUCHE et DROITE la déplacent d'un pas, comme les flèches du
// clavier (l'événement `input` part comme au doigt) ; à son bout, la croix sort vers le champ voisin.
export const stepRange = (range, step) => {
    const before = range.value;

    if (step > 0) {
        range.stepUp();
    } else {
        range.stepDown();
    }
    if (range.value === before) {
        return false;
    }
    const value = range.value;
    range.value = before;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(range, value);
    range.dispatchEvent(new Event("input", { bubbles: true }));

    return true;
};

// UNE LIGNE FERMÉE QUI PASSE D'UNE VALEUR À LA SUIVANTE (SelectRow, `data-steps`) : GAUCHE et DROITE le lui demandent ; elle
// l'annonce prise en l'arrêtant (`preventDefault`), sinon la croix en sort.
export const STEP_EVENT = "gameflex-edge:step";
const stepped = (element, step) => element?.dataset?.steps !== undefined && !element.dispatchEvent(new CustomEvent(STEP_EVENT, { detail: step, cancelable: true }));

// UN PANNEAU QUI DÉFILE À LA CROIX : quand la commande suivante est loin sous le
// bord (du texte entre les deux), ou qu'il n'y en a plus, HAUT et BAS font défiler
// le panneau d'un pas — le texte se lit — avant d'y mettre la lumière.
const scrollStep = (scroller, sign) => {
    const before = scroller.scrollTop;
    scroller.scrollBy({ top: sign * scroller.clientHeight * 0.6, behavior: "smooth" });

    return scroller.scrollHeight > scroller.clientHeight && (sign > 0 ? before + scroller.clientHeight < scroller.scrollHeight - 1 : before > 0);
};

const scopeScroller = () => {
    const layers = document.querySelectorAll("[data-nav-layer]");
    const scope = layers.length ? layers[layers.length - 1] : document.getElementById("root");

    return Array.from(scope.querySelectorAll("[data-scroller]")).find((element) => element.offsetParent !== null && element.scrollHeight > element.clientHeight + 1) || null;
};

// UN BOUTON DE L'EN-TÊTE ATTEINT PAR L2 / R2 (Shell.jsx) : il a la lumière, A l'ouvre ; B la rend à l'écran (le point
// neutre).
let headerFocus = null;

export const focusHeader = (element) => {
    headerFocus = element || null;
    focusElement(element);
};

// Quitter l'en-tête par B : le bouton atteint par L2 / R2.
const leaveHeader = () => {
    const current = document.activeElement;

    if (headerFocus && current === headerFocus) {
        current.blur();
        headerFocus = null;

        return true;
    }
    headerFocus = null;

    return false;
};

// LA CROIX DANS L'EN-TÊTE (le porteur, 2026-11-26 : « il faut réactiver la dPad navigation de gauche et droite pour
// permettre de naviguer sur le header. On garde le R2 et L2 mais on rajoute aussi la navigation par touches
// directionnelles ») : gauche et droite passent d'un élément au suivant (l'accueil, les onglets, les raccourcis, les
// réglages), sans boucler ; un onglet reçoit la lumière, A l'ouvre. Bas rend la lumière à l'écran ; on y entre par HAUT
// depuis le haut de l'écran (`enterHeader`), ou par L2 / R2. Les consoles et la bibliothèque, qui gardent HAUT et BAS
// pour changer de page, y entrent par HAUT depuis leur première page (`#858`).
// PAR LEUR CENTRE : la lumière grossit le bouton qui l'a (`.btn.is-focus`, autour de son centre) — par son bord gauche,
// un bouton allumé pourrait passer avant son voisin, et R2 reviendrait en arrière.
const HEADER = ".topbar [data-nav]";
const inHeader = (element) => Boolean(element?.closest?.(".topbar"));
const headerItems = () => Array.from(document.querySelectorAll(HEADER)).filter((element) => element.offsetParent !== null && !element.disabled)
    .map((element) => {
        const box = element.getBoundingClientRect();

        return { element, x: Math.round(box.left + box.width / 2), y: Math.round(box.top + box.height / 2) };
    })
    .sort((a, b) => (a.x - b.x) || (a.y - b.y))
    .map(({ element }) => element);

// L2 / R2 (Shell.jsx, Topbar) : le bouton suivant de l'en-tête, ou le précédent ; le premier (le dernier) en y entrant.
export const stepHeader = (delta) => {
    const items = headerItems();
    const index = items.indexOf(document.activeElement);
    const next = index < 0 ? items[delta > 0 ? 0 : items.length - 1] : items[index + delta];

    if (next) {
        focusHeader(next);
    }
};

export const enterHeader = () => {
    const items = headerItems();
    const target = items.find((element) => element.hasAttribute("aria-current") || element.getAttribute("aria-pressed") === "true") || items[0];

    if (target) {
        focusHeader(target);
    }
};

const moveInHeader = (direction, current) => {
    headerFocus = null;

    if (direction === "down") {
        current.blur();

        return;
    }
    if (direction === "left" || direction === "right") {
        const items = headerItems();
        const next = items[items.indexOf(current) + (direction === "right" ? 1 : -1)];

        if (next) {
            focusHeader(next);
        }
    }
};

export function move(direction) {
    const current = document.activeElement;

    if (inHeader(current)) {
        moveInHeader(direction, current);

        return;
    }
    headerFocus = null;

    if (top().direction?.(direction, current)) {
        return;
    }

    if ((direction === "left" || direction === "right") && stepped(current, direction === "right" ? 1 : -1)) {
        return;
    }

    // Au bout de ses options, la croix sort du sélecteur : vers la page suivante d'une liste — sinon elle resterait hors
    // d'atteinte. (Le bouton d'un champ, FieldButton, est dessous : la croix vers le bas y mène.) ENTRE DEUX BOUTONS (`data-passes` : l'année
    // d'un calendrier, entre le mois d'avant et celui d'après), elle passe de l'un à l'autre ; A l'ouvre.
    if (current?.tagName === "SELECT" && current.dataset.passes === undefined && (direction === "left" || direction === "right") && current.closest("[data-nav-layer]")
        && cycleSelect(current, direction === "right" ? 1 : -1)) {
        return;
    }

    if (current?.type === "range" && (direction === "left" || direction === "right") && stepRange(current, direction === "right" ? 1 : -1)) {
        return;
    }
    // L'en-tête a sa propre navigation (moveInHeader) : l'algorithme de l'écran ne le vise pas. EN HAUT ET EN BAS, ON RESTE DANS
    // SA COLONNE (`data-nav-zone` : le contenu d'une page, l'index de sa bande) ; on en change à gauche et à droite.
    const zone = direction === "up" || direction === "down" ? current?.closest?.("[data-nav-zone]") : null;
    const candidates = navigable().filter((element) => !inHeader(element) && (!zone || zone.contains(element)));

    if (!candidates.includes(current)) {
        focusElement(top().fallback?.() || candidates[0]);

        return;
    }
    const override = current.dataset[direction];

    if (override) {
        const element = resolve(override);

        if (element && !element.disabled) {
            focusElement(element);

            return;
        }
    }
    const from = current.getBoundingClientRect();
    const horizontal = direction === "left" || direction === "right";
    const sign = direction === "right" || direction === "down" ? 1 : -1;
    const options = [];

    for (const element of candidates) {
        if (element === current) {
            continue;
        }
        const to = element.getBoundingClientRect();
        const gap = horizontal ? (sign > 0 ? to.left - from.right : from.left - to.right) : (sign > 0 ? to.top - from.bottom : from.top - to.bottom);
        const centre = horizontal
            ? sign * ((to.left + to.width / 2) - (from.left + from.width / 2))
            : sign * ((to.top + to.height / 2) - (from.top + from.height / 2));

        if (centre <= 2 || gap < -Math.min(from.width, from.height) / 2) {
            continue;
        }
        const separation = horizontal
            ? Math.max(0, Math.max(to.top, from.top) - Math.min(to.bottom, from.bottom))
            : Math.max(0, Math.max(to.left, from.left) - Math.min(to.right, from.right));
        const offAxis = separation + (horizontal
            ? Math.abs((to.top + to.height / 2) - (from.top + from.height / 2))
            : Math.abs((to.left + to.width / 2) - (from.left + from.width / 2))) * 0.15;
        options.push({ element, gap: Math.max(0, gap), offAxis, aligned: separation === 0 });
    }

    // Le conteneur qui défile : celui de l'élément en lumière, sinon celui de l'écran (ou du panneau
    // du dessus) — depuis un onglet, BAS fait encore défiler une liste sans commande (En direct). De côté, sa file (`data-slides`).
    const own = current.closest(horizontal ? "[data-slides]" : "[data-scroller]");
    const scroller = horizontal ? null : own || scopeScroller();

    // ON RESTE DANS CE QUI DÉFILE tant qu'il y a quelque chose dans la direction ; ce qui est fixe à côté ne vient qu'au bout.
    // Sinon, il se retrouvait plus près que ce qui est passé hors de vue, et la croix y sautait : le bouton de fermeture d'un
    // panneau défilé (vu le 2026-12-06 dans l'engrenage d'un jeu Steam, dont la description est longue), le retour d'une page
    // sur un fil d'Ariane plus long que l'écran, dont le début n'était plus atteignable (2026-12-30).
    if (own && options.some((option) => own.contains(option.element))) {
        options.splice(0, options.length, ...options.filter((option) => own.contains(option.element)));
    }

    if (!options.length) {
        // Au haut de l'écran, HAUT entre dans l'en-tête — depuis une page (les Réglages en sont une couche), pas depuis
        // un panneau ou une fenêtre posés par-dessus.
        const layer = current.closest("[data-nav-layer]");
        if (!(scroller && scrollStep(scroller, sign)) && direction === "up" && (!layer || layer.matches("main.screen"))) {
            enterHeader();
        }

        return;
    }
    // À GAUCHE ET À DROITE, LA MÊME RANGÉE D'ABORD : à droite d'une jaquette, la voisine de la rangée — pas un onglet de
    // la barre qui déborde en diagonale (vu au téléviseur).
    // EN HAUT ET EN BAS, LA RANGÉE LA PLUS PROCHE D'ABORD, puis, dans cette rangée, ce qui est aligné (le porteur,
    // 2026-12-06 : « il faut vérifier les DPad navigation de tout les champs, selectbox, switch et bouton. […] dans le menu
    // du streaming, il y a des switches qui ne sont pas accessibles avec la manette »). Préférer l'aligné où qu'il soit
    // sautait ce qui ne l'était pas : la case d'un interrupteur est un point au bord droit, alignée seulement avec les
    // lignes pleine largeur — depuis « Retour », un choix segmenté ou un lien du pied de page, la croix filait à la
    // prochaine ligne pleine largeur, trois interrupteurs plus bas. Là où la croix va en haut et en bas, l'écran est une
    // colonne de lignes (les réglages, les panneaux, le menu de la partie) ; la bibliothèque et les consoles gardent ces
    // flèches pour changer de page.
    const sameRow = horizontal ? options.filter((option) => option.aligned) : [];
    const pool = sameRow.length ? sameRow : options;
    const nearest = Math.min(...pool.map((option) => option.gap));
    const band = pool.filter((option) => option.gap <= nearest + 24);
    band.sort((a, b) => Number(b.aligned) - Number(a.aligned) || a.offAxis - b.offAxis || a.gap - b.gap);

    if (scroller && scroller.closest("[data-nav-layer]")) {
        const frame = scroller.getBoundingClientRect();
        const to = band[0].element.getBoundingClientRect();
        const beyond = sign > 0 ? to.bottom - frame.bottom : frame.top - to.top;

        if (beyond > frame.height * 0.6 && scrollStep(scroller, sign)) {
            return;
        }
    }
    focusElement(band[0].element);
}

export const typing = (element) => element && (element.tagName === "TEXTAREA" || (element.tagName === "INPUT" && !["button", "checkbox", "radio"].includes(element.type)));

// LE CLAVIER À L'ÉCRAN (shell/Keyboard.jsx) : l'événement qui l'ouvre sur un champ, et les champs où il écrit — du texte,
// pas une case, une glissière ou un fichier. LA LISTE D'UN SÉLECTEUR (shell/SelectList.jsx) : le sien.
export const KEYBOARD_EVENT = "gameflex-edge:keyboard";
export const SELECT_EVENT = "gameflex-edge:select";
const WRITABLE_TYPES = ["text", "password", "email", "search", "url", "tel", "number"];

export const writable = (element) => Boolean(element) && !element.disabled && !element.readOnly
    && (element.tagName === "TEXTAREA" || (element.tagName === "INPUT" && WRITABLE_TYPES.includes(element.type)));

const activate = () => {
    const current = document.activeElement;
    playSound("enter");
    headerFocus = null;

    if (top().activate?.(current)) {
        return;
    }

    // UN CHAMP DE TEXTE S'ÉCRIT AU CLAVIER À L'ÉCRAN (shell/Keyboard.jsx, chantier 93) : A l'ouvre. Seule la manette
    // arrive ici dans un champ — un vrai clavier y écrit, et Entrée y garde son sens (onKeyDown).
    if (writable(current)) {
        window.dispatchEvent(new CustomEvent(KEYBOARD_EVENT, { detail: current }));

        return;
    }

    // UN SÉLECTEUR OUVRE SA LISTE, CELLE DE GAMEFLEX (shell/SelectList.jsx, `#1035`) : le navigateur n'ouvre la sienne qu'au
    // doigt et à la souris.
    if (current?.tagName === "SELECT" && !current.disabled) {
        window.dispatchEvent(new CustomEvent(SELECT_EVENT, { detail: current }));

        return;
    }

    // Un bouton, un lien, un interrupteur ou une case, le choix d'un fichier : comme au doigt.
    if (current && current.matches("button, a, [role=button], input[type=checkbox], input[type=radio], input[type=file]") && !current.disabled) {
        current.click();
    }
};

// Le gestionnaire de l'écran d'abord ; sinon la barre du haut (un événement).
const toScreenOr = (name, event, detail) => {
    const handler = top()[name];

    if (handler) {
        handler(detail);
    } else {
        window.dispatchEvent(new CustomEvent(event, { detail }));
    }
};

export const BAR_EVENTS = { tab: "gameflex-edge:tab", menu: "gameflex-edge:menu", home: "gameflex-edge:home" };

// RETOUR : la manette, le clavier, et le bouton d'Android sur l'accueil (setup/host.js). Faux : l'écran n'a rien derrière lui.
export const back = () => {
    const goBack = top().back;
    playSound("back");

    if (leaveHeader()) {
        return true;
    }
    goBack?.();

    return Boolean(goBack);
};
const switchTab = (delta) => {
    playSound("move");
    toScreenOr("switchTab", BAR_EVENTS.tab, delta);
};
const selectButton = () => {
    playSound("enter");
    toScreenOr("select", BAR_EVENTS.menu);
};
const startButton = () => {
    playSound("enter");
    toScreenOr("start", BAR_EVENTS.home);
};
const yButton = () => {
    if (top().y) {
        playSound("enter");
        top().y();
    }
};
// X, LE TEMPS D'UN DÉCOMPTE QUI S'ANNULE (bricks/save-countdown.jsx) : il l'emporte sur l'écran, qui garde tous ses autres gestes. Rend de quoi le lui rendre.
let takenX = null;
export const takeX = (gesture) => {
    takenX = gesture;

    return () => {
        takenX = takenX === gesture ? null : takenX;
    };
};
const xButton = () => {
    const gesture = takenX || top().x;

    if (gesture) {
        playSound(takenX ? "back" : "enter");
        gesture();
    }
};
const step = (direction) => {
    playSound("move");
    move(direction);
};
// L1 et R1 : la lettre d'avant ou d'après, là où une liste les a (la bibliothèque d'une console).
const letterButton = (delta) => {
    if (top().letter) {
        playSound("move");
        top().letter(delta);
    }
};

// LE CURSEUR DE LA SOURIS SE CACHE QUAND IL NE SERT PAS (le porteur, 2026-12-07, `#864`) : trois secondes sans bouger,
// ou dès qu'une touche ou la manette navigue ; il revient au premier mouvement. `cursor-idle` sur la racine
// (launcher.css). Sur toutes les plateformes : un navigateur, la fenêtre du PC et de GameFlex OS.
const CURSOR_IDLE_MS = 3000;
let cursorTimer = 0;
const hideCursor = () => {
    clearTimeout(cursorTimer);
    root().classList.add("cursor-idle");
};

function onPointerMove(event) {
    if (event.pointerType !== "mouse") {
        return;
    }
    root().classList.remove("cursor-idle");
    clearTimeout(cursorTimer);
    cursorTimer = setTimeout(hideCursor, CURSOR_IDLE_MS);
}

// Une touche ou la manette : les aides des boutons reviennent, et le focus se montre partout.
const keyInput = () => {
    root().classList.remove("touch", "pointing");
    hideCursor();
};


function onKeyDown(event) {
    if (event.altKey || event.ctrlKey || event.metaKey || navigationSuspended) {
        return;
    }
    wakeAudio();
    keyboardUsed = true;
    setNavigatingPad(null);
    setInputKind("keyboard");
    keyInput();
    const directions = { ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right" };
    const inField = typing(document.activeElement);

    // DANS UN CHAMP DE SAISIE, les lettres s'écrivent et gauche/droite
    // déplacent le curseur — jusqu'au bord du texte, d'où elles sortent du
    // champ ; haut/bas en sortent aussi, et Échap le quitte.
    if (inField) {
        const field = document.activeElement;
        const atStart = field.selectionStart === 0 && field.selectionEnd === 0;
        const atEnd = field.selectionStart === field.value.length;

        if (event.key === "ArrowUp" || event.key === "ArrowDown" || (event.key === "ArrowLeft" && atStart) || (event.key === "ArrowRight" && atEnd)) {
            event.preventDefault();
            step(directions[event.key]);
        } else if (event.key === "Escape") {
            event.preventDefault();
            field.blur();
        }

        return;
    }

    // UNE LETTRE TAPÉE OÙ UN CHAMP ATTEND (`typeTo` : le panneau de la recherche) S'Y ÉCRIT, au lieu d'être un raccourci —
    // « super mario » ouvrait En direct, et « metroid » le menu (`#1018`). C'est l'action qui y met le curseur (`#905`) : le
    // navigateur écrit la touche dans le champ qui vient de le prendre.
    const field = event.key.length === 1 && event.key !== " " ? top().typeTo?.() : null;

    if (field) {
        field.focus();
        field.setSelectionRange(field.value.length, field.value.length);

        return;
    }

    // MAJ + UNE LETTRE VA À ELLE, là où une liste les a : une lettre seule est déjà un raccourci (M, S, X, Y, Q, E).
    if (event.shiftKey && /^[a-z]$/i.test(event.key) && top().toLetter) {
        playSound("move");
        top().toLetter(event.key.toUpperCase());

        return;
    }

    if (directions[event.key]) {
        event.preventDefault();
        step(directions[event.key]);
    } else if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        activate();
    } else if (["Escape", "Backspace", "GoBack", "BrowserBack"].includes(event.key)) {
        event.preventDefault();
        back();
    } else if (event.key === "y" || event.key === "Y") {
        yButton();
    } else if (event.key === "x" || event.key === "X") {
        xButton();
    } else if (event.key === "q" || event.key === "Q" || event.key === "PageUp") {
        switchTab(-1);
    } else if (event.key === "e" || event.key === "E" || event.key === "PageDown") {
        switchTab(1);
    } else if (event.key === "m" || event.key === "M" || event.key === "ContextMenu") {
        selectButton();
    } else if (event.key === "s" || event.key === "S") {
        startButton();
    }
}

// LA MANETTE : la disposition standard de la Gamepad API (la table en tête de fichier).
const padState = new Map();
// Le clavier a-t-il servi ? Le bouton des raccourcis reste alors, même manette débranchée.
let keyboardUsed = false;
let padLoop = 0;
// LA MANETTE SUSPENDUE pendant qu'on écoute un accord (Réglages › Manettes) : ses boutons servent
// à l'accord, pas à la navigation. Un bouton encore tenu à la reprise ne déclenche rien.
let padsSuspended = false;
export const suspendPads = (on) => {
    padsSuspended = on;
};
export const padsListening = () => padsSuspended;
// LA NAVIGATION SUSPENDUE PENDANT QU'ON JOUE (la page de jeu, screens/play/PlayShell.jsx) : la
// manette ET le clavier vont au jeu, et plus rien n'a le focus — une touche Entrée du jeu
// n'actionnerait pas un bouton de la page. Le menu ouvert, elle reprend.
let navigationSuspended = false;

// LA MANETTE QUI NAVIGUE (chantier 84 ; le porteur, 2026-12-02 : « le pad 1 peut déconnecter le pad 2 […] un bug ») :
// la dernière manette dont un appui a servi à la navigation ; null à la souris, au doigt ou au clavier. Le menu de la
// partie ne laisse rendre que la place de cette manette.
let navigatingPad = null;
const navigatingListeners = new Set();
const setNavigatingPad = (index) => {
    if (navigatingPad !== index) {
        navigatingPad = index;
        navigatingListeners.forEach((listener) => listener());
    }
};
export const navigatingPadIndex = () => navigatingPad;
export const onNavigatingPad = (listener) => {
    navigatingListeners.add(listener);

    return () => navigatingListeners.delete(listener);
};
export const suspendNavigation = (on) => {
    navigationSuspended = on;
};

// LE STICK DROIT FAIT DÉFILER (le porteur, 2026-12-07 : « que le stick droit des manettes permettre les défilement de la
// page. Pour toute plateformes », `#866`) : le conteneur qui défile (`data-scroller`) de l'élément en lumière, sinon
// celui de l'écran ou du panneau du dessus — comme BAS au bout des commandes. Haut et bas (l'axe 3 de la disposition
// standard), gauche et droite (l'axe 2) quand ce conteneur déborde en largeur. La vitesse suit l'inclinaison, au-delà
// d'une zone morte qui ignore un stick au repos un peu décentré. Rien pendant une partie (`navigationSuspended`).
// Puis, aux questions (le porteur : « Oui, sur le front, ça change de consoles et de jeux », « Lumiere aussi », « le
// stick gauche reste sans rien à faire ») :
//   - LA LUMIÈRE SUIT : une commande en lumière qui sort de la vue la cède à la première commande visible dans le sens
//     du défilement (la dernière en remontant) ; sans lumière dans ce qui défile, elle y apparaît ;
//   - SANS RIEN QUI DÉFILE (les consoles, la bibliothèque, une page courte), le stick fait HAUT et BAS, comme la croix
//     et avec sa répétition : il change de console ou de jeu.
const STICK_DEADZONE = 0.3;
const STICK_SPEED = 1.4;
const STICK_STEP = 0.5;
let stickAt = 0;
let stickStep = null;

// La commande en lumière est-elle encore en vue dans ce conteneur ? Sinon, la première visible dans le sens du défilement.
const followStick = (scroller, sign) => {
    const frame = scroller.getBoundingClientRect();
    const seen = (element) => {
        const box = element.getBoundingClientRect();

        return box.top >= frame.top - 1 && box.bottom <= frame.bottom + 1;
    };
    const current = document.activeElement;
    const inside = current && current !== document.body && scroller.contains(current);

    if ((inside && seen(current)) || (current && current !== document.body && !inside && current.closest("[data-nav]"))) {
        return;
    }
    const visible = navigable().filter((element) => scroller.contains(element) && seen(element));
    const next = sign > 0 ? visible[0] : visible[visible.length - 1];

    if (next) {
        next.focus({ preventScroll: true });
    }
};

const stickScroll = (pads, now) => {
    const elapsed = stickAt ? Math.min(now - stickAt, 50) : 16;
    stickAt = now;
    let x = 0;
    let y = 0;
    let used = null;

    for (const pad of pads) {
        const [, , padX = 0, padY = 0] = pad.axes || [];

        if (Math.abs(padX) > Math.abs(x)) {
            x = padX;
            used = pad;
        }
        if (Math.abs(padY) > Math.abs(y)) {
            y = padY;
            used = pad;
        }
    }
    const tilt = (value) => (Math.abs(value) < STICK_DEADZONE ? 0 : Math.sign(value) * ((Math.abs(value) - STICK_DEADZONE) / (1 - STICK_DEADZONE)) ** 2);
    const [dx, dy] = [tilt(x), tilt(y)];

    if (!dx && !dy) {
        stickStep = null;

        return false;
    }
    keyInput();
    setInputKind(padKind(used));
    const scroller = document.activeElement?.closest?.("[data-scroller]") || scopeScroller();

    if (!scroller) {
        // HAUT et BAS de la croix, répétés comme elle (380 ms, puis toutes les 110 ms).
        const direction = Math.abs(y) < STICK_STEP ? null : y > 0 ? "down" : "up";

        if (!direction) {
            stickStep = null;
        } else if (stickStep?.direction !== direction) {
            stickStep = { direction, next: now + 380 };
            setNavigatingPad(used.index);
            step(direction);
        } else if (now >= stickStep.next) {
            stickStep.next = now + 110;
            step(direction);
        }

        return true;
    }
    stickStep = null;
    const pixels = STICK_SPEED * elapsed;
    scroller.scrollBy({ left: scroller.scrollWidth > scroller.clientWidth + 1 ? dx * pixels : 0, top: dy * pixels, behavior: "instant" });

    if (dy) {
        followStick(scroller, Math.sign(dy));
    }

    return true;
};

const padTick = () => {
    const pads = connectedGamepads();
    const now = performance.now();

    if (padsSuspended || navigationSuspended || !stickScroll(pads, now)) {
        stickAt = 0;
    }
    const actions = { 0: activate, 1: back, 2: xButton, 3: yButton, 4: () => letterButton(-1), 5: () => letterButton(1), 6: () => switchTab(-1), 7: () => switchTab(1),
        8: selectButton, 9: startButton, 12: () => step("up"), 13: () => step("down"), 14: () => step("left"), 15: () => step("right") };

    for (const pad of pads) {
        // Lus comme partout (padButtons) : le bouton d'un rôle (Home, M1, M2) ne navigue pas.
        const buttons = padButtons(pad);

        for (const index of Object.keys(actions)) {
            const id = pad.index + ":" + index;
            const down = buttons[index] && buttons[index].pressed;
            const held = padState.get(id);

            if (!down) {
                padState.delete(id);
                continue;
            }

            if (padsSuspended || navigationSuspended) {
                padState.set(id, Infinity);
                continue;
            }
            keyInput();
            setInputKind(padKind(pad));

            if (!held) {
                padState.set(id, now + 380);
                setNavigatingPad(pad.index);
                actions[index]();
            } else if ((Number(index) >= 12 || index === "4" || index === "5") && now >= held) {
                padState.set(id, now + 110);
                actions[index]();
            }
        }
    }
    padLoop = pads.length ? requestAnimationFrame(padTick) : 0;
};

// Une manette branchée fait paraître le bouton des raccourcis (Shell.jsx), à sa famille ;
// la dernière débranchée le retire, si rien d'autre n'a servi depuis.
const onPadConnected = (event) => {
    if (!isSessionPad(event.gamepad)) {
        setInputKind(padKind(event.gamepad));
        startPads();
    }
};

const onPadDisconnected = () => {
    const pads = connectedGamepads();

    if (!pads.length && document.documentElement.dataset.input !== "keyboard") {
        setInputKind(keyboardUsed ? "keyboard" : null);
    }
};

const startPads = () => {
    if (!padLoop) {
        padLoop = requestAnimationFrame(padTick);
    }
};

// Au doigt ou à la souris, le focus ne reste pas affiché sur ce qu'on a touché
// (styles : `pointing`) ; au doigt, les aides des boutons disparaissent.
function onPointerDown(event) {
    wakeAudio();
    setNavigatingPad(null);
    root().classList.add("pointing");

    if (event.pointerType === "touch" && !root().classList.contains("tv")) {
        root().classList.add("touch");
    }
}

// LES SONS AU DOIGT ET À LA SOURIS (le porteur, 2026-11-14 : « les sound effects doivent être jouables même si on
// n'utilise pas de manette/clavier physique ») : toucher ce que la croix atteint (`data-nav` : un bouton, une ligne,
// une tuile, un onglet, un lien du fil d'Ariane, un interrupteur) sonne comme A, et un retour (`data-sound="back"` : le
// rond de Retour, la croix d'un panneau ; Annuler d'une fenêtre de confirmation) comme B. Écrit ICI une fois, pour
// tout le launcher. Le clic qu'Entrée, Espace ou A produisent (`detail` 0) a déjà sonné ; un champ qu'on touche pour
// écrire ne sonne pas ; la partie en cours non plus (la manette à l'écran n'est pas une navigation). L'interrupteur
// des sons décide comme pour la manette (libs/sounds.js).
const BACK_CONTROLS = '[data-sound="back"]';

function onPointerClick(event) {
    const target = event.detail > 0 && !navigationSuspended && event.target instanceof Element ? event.target : null;
    const control = target?.closest("[data-nav]");

    if (!control || control.disabled || control.getAttribute("aria-disabled") === "true" || typing(control) || control.tagName === "SELECT") {
        return;
    }
    playSound(control.matches(BACK_CONTROLS) ? "back" : "enter");
}

// Le focus visible : la classe `is-focus`, une seule forme pour le clavier, la croix et le doigt.
function onFocusIn(event) {
    document.querySelectorAll(".is-focus").forEach((node) => node.classList.remove("is-focus"));
    const element = event.target.closest("[data-nav]");

    if (element) {
        element.classList.add("is-focus");
        // Un élément qui se redessine en prenant la lumière (son `onFocus` change son état, React
        // réécrit son `className`) perdait la classe aussitôt posée : on la remet après le rendu.
        requestAnimationFrame(() => {
            if (element.contains(document.activeElement)) {
                element.classList.add("is-focus");
            }
        });
    }
}

function onFocusOut(event) {
    event.target.closest?.("[data-nav]")?.classList.remove("is-focus");
}

// CE QU'UN CHAMP A OUVERT (le clavier à l'écran, la liste d'un sélecteur) S'EN VA AVEC LUI : Home referme tout le menu d'une
// partie (PlayShell.jsx), le panneau de ce champ compris.
export function useGone(element, onGone) {
    const ref = useRef(onGone);
    ref.current = onGone;

    useEffect(() => {
        if (!element) {
            return undefined;
        }
        const observer = new MutationObserver(() => !element.isConnected && ref.current());
        observer.observe(document.body, { childList: true, subtree: true });

        return () => observer.disconnect();
    }, [element]);
}

export function installInput() {
    // UN ÉCRAN TACTILE COMMENCE AU DOIGT (`#859`) : la lumière, inversée, ne s'allume pas avant le premier geste sur
    // l'élément que la page a choisi (son bouton Retour) ; la croix, une manette ou une touche la ramènent.
    if (window.matchMedia?.("(pointer: coarse)").matches) {
        root().classList.add("pointing");
    }
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("pointermove", onPointerMove, { capture: true, passive: true });
    document.addEventListener("click", onPointerClick, true);
    document.addEventListener("focusin", onFocusIn);
    document.addEventListener("focusout", onFocusOut);
    window.addEventListener("gamepadconnected", onPadConnected);
    window.addEventListener("gamepaddisconnected", onPadDisconnected);
    startPads();
}
