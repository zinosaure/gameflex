import { useSyncExternalStore } from "react";
import { fullscreenElement, keepFullscreen } from "./orientation.js";

// LE PLEIN ÉCRAN, GARDÉ OU POUR LA PARTIE SEULEMENT (`#906` ; le porteur, 2026-12-08 : « une rotation d'écran/fullscreen
// qui se fait dans une session/partie doit être temporaire que pour la partie. Une fois quitter la partie on retourne
// comme avant. Par contre, si on a changé le fullscreen et/ou la rotation dans settings/application. Alors ça doit
// rester permanent jusqu'à changement. »).
//
//   - Celui de Réglages › Application est GARDÉ dans ce navigateur, et revient à chaque ouverture de la page. Un
//     navigateur ne l'accorde qu'à un geste : il revient au premier toucher, au premier clic ou à la première touche du
//     clavier. Le quitter autrement (Échap, le geste Retour d'Android) ne change pas le réglage : il revient à la
//     prochaine ouverture.
//   - Celui d'une partie ne vaut que pour elle : la partie quittée, l'écran revient comme avant elle
//     (`restoreFullscreen`, PlayShell.jsx).
// L'application Android et GameFlex OS sont toujours en plein écran (`can("fullscreen")` faux) : l'interrupteur n'y est
// pas, rien ne s'y garde.
const KEY = "gameflex_fullscreen";

let kept = read();
const listeners = new Set();
keepFullscreen(kept);

function read() {
    try {
        return typeof window !== "undefined" && window.localStorage.getItem(KEY) === "on";
    } catch {
        return false;
    }
}

export const getKeptFullscreen = () => kept;

function subscribe(listener) {
    listeners.add(listener);

    return () => listeners.delete(listener);
}

export function useKeptFullscreen() {
    return useSyncExternalStore(subscribe, getKeptFullscreen);
}

// Toute la page, l'API Fullscreen préfixée webkit en repli. Un navigateur qui refuse rejette la promesse.
const enter = async () => {
    const root = document.documentElement;
    const request = root.requestFullscreen || root.webkitRequestFullscreen;

    if (!fullscreenElement() && request) {
        await request.call(root);
    }
};

const leave = async () => {
    if (fullscreenElement()) {
        await (document.exitFullscreen || document.webkitExitFullscreen)?.call(document);
    }
};

// AU PREMIER GESTE : le plein écran que le navigateur n'accorde pas sans lui. Le relâché d'un toucher ou d'un clic, une
// touche du clavier (Échap sert à le quitter) ; une seule fois. `wanted` : le dit encore à ce moment-là.
let armed = null;

function disarm() {
    if (armed) {
        window.removeEventListener("pointerup", armed, true);
        window.removeEventListener("keydown", armed, true);
        armed = null;
    }
}

function armAtFirstGesture(wanted = getKeptFullscreen) {
    if (armed || !wanted()) {
        return;
    }
    armed = (event) => {
        if (event.type === "keydown" && event.key === "Escape") {
            return;
        }
        disarm();

        if (wanted()) {
            enter().catch(() => {});
        }
    };
    window.addEventListener("pointerup", armed, true);
    window.addEventListener("keydown", armed, true);
}

// L'INTERRUPTEUR DE RÉGLAGES › APPLICATION : gardé, et appliqué tout de suite, dans son geste.
export async function setKeptFullscreen(on) {
    try {
        window.localStorage.setItem(KEY, on ? "on" : "off");
    } catch {
        /* stockage indisponible — la valeur en mémoire vaut pour cette visite */
    }
    kept = on;
    disarm();

    // Allumé ici, il est gardé : un retour au portrait ne l'éteint pas (libs/orientation.js).
    keepFullscreen(on);
    listeners.forEach((listener) => listener());

    try {
        await (on ? enter() : leave());
    } catch {
        // Refusé : il reviendra au prochain geste.
        armAtFirstGesture();
    }
}

// LA PARTIE QUITTÉE : le plein écran d'avant elle (`wasOn`). Le rallumer demande un geste ; quitter la partie en est un
// d'habitude, sinon il revient au suivant.
export function restoreFullscreen(wasOn) {
    if (wasOn && !fullscreenElement()) {
        enter().catch(() => armAtFirstGesture(() => true));
    } else if (!wasOn && fullscreenElement()) {
        leave().catch(() => {});
    }
}

// À L'OUVERTURE DE LA PAGE : le plein écran gardé attend le premier geste.
if (typeof window !== "undefined" && kept && !fullscreenElement()) {
    armAtFirstGesture();
}
