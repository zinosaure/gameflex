import React, { useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { useOverlayRoot } from "../libs/fullscreen.js";

// LES AVIS, UNE SEULE PILE POUR TOUTE L'INTERFACE, une partie comprise (la charte des bandes, 2026-12-29) : ils descendent du
// haut de l'écran, disent une chose et repartent. Le dernier arrivé en haut, quatre à la fois ; un trait qui se vide dit le
// temps qui leur reste ; les toucher les renvoie. LA COULEUR D'UN AVIS DIT CE QU'IL ANNONCE (`#901` ; le porteur,
// 2026-12-08 : « les toasts, doivent avoir des couleurs de fond […] dépendant de l'info ») : une réussite en vert, un refus ou
// une panne en rouge, un avertissement en jaune, une information en bleu ; sans ton, il est clair (`#848`).
//
// `toast(texte, ton)` : `success`, `warning`, `danger`, `info` ; sans ton, un avis neutre. `openToast(contenu, options)` rend
// son numéro, pour `closeToast` : `tone`, `duration` (4 s ; 0, il reste). UN AVIS NE POSE PAS DE QUESTION : c'est la feuille du bas (Sheet.jsx),
// ou, devant un jeu, une bande (screens/play/Bands.jsx).
const SHOWN_MS = 4000;
const LEAVE_MS = 240;
const AT_ONCE = 4;
const ICONS = { success: "bi-check-circle", danger: "bi-x-circle", warning: "bi-exclamation-triangle", info: "bi-info-circle" };

let list = [];
let counter = 0;
const listeners = new Set();
const change = (next) => {
    list = next;
    listeners.forEach((listener) => listener());
};
const subscribe = (listener) => {
    listeners.add(listener);

    return () => listeners.delete(listener);
};

export function closeToast(id) {
    if (!list.some((entry) => entry.id === id && !entry.leaving)) {
        return;
    }
    change(list.map((entry) => (entry.id === id ? { ...entry, leaving: true } : entry)));
    setTimeout(() => change(list.filter((entry) => entry.id !== id)), LEAVE_MS);
}

export function openToast(content, { tone = "", duration = SHOWN_MS } = {}) {
    counter += 1;
    const id = counter;

    change([{ id, content, tone, duration }, ...list].slice(0, AT_ONCE));

    if (duration > 0) {
        setTimeout(() => closeToast(id), duration);
    }

    return id;
}

export const toast = (text, tone = "") => openToast(text, { tone });

// CE QUE LE MOTEUR D'UNE PARTIE ATTEND (`context.toast.open`, `variant` : error, warning, success, info) : la même pile, ses mots à lui.
export const gameNotices = {
    toast: {
        open: (content, { variant = "", ...options } = {}) => openToast(content, { ...options, tone: variant === "error" ? "danger" : variant }),
        close: closeToast,
    },
};

const ToastView = ({ entry }) => (
    <div className={`gf-toast ${entry.leaving ? "gf-leaving" : ""}`} data-tone={entry.tone || "neutral"} role="status" style={{ "--time": `${entry.duration}ms` }} onClick={() => closeToast(entry.id)}>
        <i className={`bi ${ICONS[entry.tone] || "bi-bell"}`} aria-hidden="true"></i>
        <span>{entry.content}</span>
        {entry.duration > 0 && <i aria-hidden="true"></i>}
    </div>
);

export function Toasts() {
    const shown = useSyncExternalStore(subscribe, () => list);
    const root = useOverlayRoot();

    return createPortal(<div className="gf-toasts" aria-live="polite">{shown.map((entry) => <ToastView key={entry.id} entry={entry} />)}</div>, root);
}
