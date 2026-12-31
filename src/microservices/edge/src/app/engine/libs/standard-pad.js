// UNE MANETTE QUE LE NAVIGATEUR NE CONNAÎT PAS, DANS L'ORDRE STANDARD (`#1032`).
//
// Toute la page lit une manette dans l'ordre standard de l'API Gamepad : 0 à 3 les faces, 4 à 7 les gâchettes, 8 Select,
// 9 Start, 12 à 15 la croix, 16 Home. Le navigateur n'y met que les modèles de sa liste. Une manette d'une autre marque
// (GameSir, 8BitDo en Bluetooth…) arrive, sur un PC et sur GameFlex OS, telle que le système la numérote : la croix sur deux
// axes, Select à la place de L2, Home à celle de Select. Rien ne se parcourait, et le jeu recevait les boutons d'une autre.
// (Android, lui, range toutes les manettes : elles n'ont pas de croix sur un axe, et passent ici telles quelles.)
//
// DEUX NUMÉROTATIONS SUFFISENT à presque toutes, et leur nombre de boutons et d'axes les dit :
//   - celle d'une manette Xbox en USB (le pilote xpad de Linux) : onze boutons, les gâchettes parmi les axes ;
//   - celle d'une manette Bluetooth (HID) : quinze boutons, dont deux qu'aucune n'a (C et Z) ; sous Windows et macOS, sa croix
//     est un seul axe, le dixième, dont la valeur est une direction.
// Une manette qui n'a ni l'une ni l'autre reste telle quelle : ses touches se règlent à la main (Réglages › Manettes).
//
// LA MANETTE D'UNE PARTIE N'EST CELLE DE PERSONNE. Une partie d'une console récente (streamex) crée la sienne dans le noyau de la
// machine qui l'héberge : c'est elle que l'émulateur lit. Un navigateur ouvert sur cette machine la voit comme une manette
// branchée : la manette à l'écran se rangeait, une place lui revenait, et ce que le jeu recevait repartait dans la partie et dans
// les menus. Elle porte toujours ce nom (`streamex pad <console>`), au début de son identifiant pour Chrome, à la fin pour Firefox.
//
// POSÉ UNE FOIS, SUR `navigator.getGamepads` : aucun lecteur n'a à le savoir. Seuls les événements du navigateur portent la
// manette telle quelle (`isSessionPad`).

// Où est chaque bouton standard, de 0 à 11, dans la numérotation du système ; `null` : une gâchette, lue sur son axe.
const XPAD = { buttons: [0, 1, 2, 3, 4, 5, null, null, 6, 7, 9, 10], home: 8, triggers: [2, 5], right: [3, 4], cross: [6, 7] };
const HID = { buttons: [0, 1, 3, 4, 6, 7, 8, 9, 10, 11, 13, 14], home: 12, right: [2, 3], cross: [6, 7] };
// Le même, son stick droit sur les axes 2 et 5 : ses gâchettes sont entre les deux.
const HID_APART = { ...HID, right: [2, 5] };
const HID_NO_TRIGGERS = { ...HID, cross: [4, 5] };
const HID_ONE_AXIS = { ...HID_APART, cross: [9] };

// Une gâchette au repos est au bout de son axe, un stick en son milieu. MAIS CHROME DONNE 0 à un axe tant qu'il ne l'a pas vu
// passer par son milieu : une gâchette qu'on n'a pas encore tirée vaut 0, pas -1 (Firefox donne -1). Attendre -1 laissait la
// manette USB telle quelle, sa croix et Select compris (vu par une vraie manette du noyau, tools/recette/real-pads.js).
const RESTS = -0.9;
const atRest = (value) => value <= RESTS || value === 0;

function layoutOf({ buttons: { length: buttons }, axes }) {
    if (axes.length === 8 && (buttons === 11 || buttons === 12)) {
        return atRest(axes[2]) && atRest(axes[5]) ? XPAD : null;
    }
    if (buttons < 15) {
        return null;
    }
    if (axes.length === 8) {
        return axes[3] <= RESTS && axes[5] > RESTS ? HID_APART : HID;
    }

    return axes.length === 6 ? HID_NO_TRIGGERS : axes.length === 10 ? HID_ONE_AXIS : null;
}

// LA CROIX SUR UN SEUL AXE : ses huit directions, de haut (-1) à haut-gauche (1) dans le sens des aiguilles ; au repos elle
// sort de l'axe, et elle vaut 0 tant qu'on n'y a pas touché.
const DIRECTIONS = [["up"], ["up", "right"], ["right"], ["down", "right"], ["down"], ["down", "left"], ["left"], ["up", "left"]];

function crossOf(axes, cross) {
    if (cross.length === 1) {
        const value = axes[cross[0]] ?? 2;

        return Math.abs(value) > 1.05 || Math.abs(value) < 0.05 ? [] : DIRECTIONS[Math.round((value + 1) * 3.5)] || [];
    }
    const [x, y] = cross.map((axis) => axes[axis] || 0);

    return [y < -0.5 && "up", y > 0.5 && "down", x < -0.5 && "left", x > 0.5 && "right"];
}

const button = (value) => ({ pressed: value > 0.12, touched: value > 0, value });
const RELEASED = button(0);

function arranged(pad, layout) {
    const { buttons, axes } = pad;
    const cross = crossOf(axes, layout.cross);
    const pulled = (axis) => (axes[axis] === 0 ? 0 : Math.min(1, Math.max(0, (axes[axis] + 1) / 2)));
    const places = layout.buttons.map((at, index) => (at === null ? button(pulled(layout.triggers[index - 6])) : buttons[at] || RELEASED));

    return {
        id: pad.id, index: pad.index, connected: pad.connected, timestamp: pad.timestamp, vibrationActuator: pad.vibrationActuator, mapping: "standard",
        buttons: [...places, ...["up", "down", "left", "right"].map((direction) => button(cross.includes(direction) ? 1 : 0)), buttons[layout.home] || RELEASED],
        axes: [axes[0] || 0, axes[1] || 0, axes[layout.right[0]] || 0, axes[layout.right[1]] || 0],
    };
}

// La numérotation d'une manette, reconnue une fois au repos : ensuite, ce qu'on y appuie ne la change plus.
const layouts = new Map();

export function standardPad(pad) {
    if (!pad || pad.mapping === "standard") {
        return pad;
    }
    const key = `${pad.index}:${pad.id}:${pad.buttons.length}:${pad.axes.length}`;

    if (!layouts.get(key)) {
        layouts.set(key, layoutOf(pad));
    }
    const layout = layouts.get(key);

    return layout ? arranged(pad, layout) : pad;
}

// Cette manette se lit-elle dans l'ordre standard ? Android range aussi celles qu'il ne connaît pas (dix-sept boutons, deux
// sticks) sans le dire.
export const isArranged = (pad) => pad.mapping === "standard" || (pad.buttons.length >= 16 && pad.axes.length === 4);

export const isSessionPad = (pad) => String(pad?.id || "").toLowerCase().includes("streamex pad");

if (typeof navigator !== "undefined" && navigator.getGamepads) {
    const native = navigator.getGamepads.bind(navigator);
    navigator.getGamepads = () => Array.from(native(), (pad) => (isSessionPad(pad) ? null : standardPad(pad)));
}
