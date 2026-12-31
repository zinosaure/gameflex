import { useSyncExternalStore } from "react";
import { can } from "./capabilities.js";
import { chooseOrientation, fullscreenElement, keepFullscreen, restoreKeptOrientation, straighten, wantsTurn } from "./orientation.js";
import { getScreenOrientation } from "./screen-orientation.js";

// LE PLEIN ÉCRAN, LE TEMPS DE L'ONGLET OU D'UNE PARTIE (`#906`, `#1090`).
//
//   - Celui de Réglages › Application vaut pour cet onglet, tant qu'il est ouvert (`sessionStorage` ; le porteur, 2026-12-30 :
//     « ça ne doit pas être stocké permanent dans le navigateur ça doit rester que pour la session et pour l'onglet. Car quand
//     on revient sur le site, les paramètres restent mais ça ne change rien »). LE RÉGLAGE DIT CE QUI EST : quitté par la
//     personne (Échap, le geste Retour d'Android), il s'éteint, et le paysage qu'il portait avec lui (`straighten`).
//   - Un navigateur ne l'accorde qu'à un geste, et le reprend quand la page est rechargée ou passe derrière (une autre
//     application, un autre onglet) : là, il revient de lui-même au premier toucher, au premier clic ou à la première touche.
//   - Celui d'une partie ne vaut que pour elle (le porteur, 2026-12-08 : « Une fois quitter la partie on retourne comme
//     avant ») : `lendScreen`, que tient sa page (Play.jsx), et `gameFullscreen`. Demandé à la manette, qu'un navigateur ne
//     tient pas pour un geste, il vient au premier toucher (`#1094`).
// L'application Android et GameFlex OS sont toujours en plein écran (`can("fullscreen")` faux) : l'interrupteur n'y est
// pas, rien ne s'y garde.
// UN NAVIGATEUR PEUT AUSSI LE REFUSER À UNE PAGE (`#1022`) : un iPhone ne l'accorde qu'à ses vidéos, et l'interrupteur s'y
// allumait sans rien faire. `fullscreenState` : « offered » ; « already », l'écran est déjà à nous (l'hôte le dit, ou la
// page est ouverte depuis l'écran d'accueil d'un iPhone) ; « refused », et la ligne dit comment faire (`play.fullscreen`).
export function fullscreenState() {
    if (!can("fullscreen")) {
        return "already";
    }
    if (document.fullscreenEnabled || document.webkitFullscreenEnabled) {
        return "offered";
    }

    return navigator.standalone || matchMedia("(display-mode: standalone)").matches ? "already" : "refused";
}
export const offersFullscreen = () => fullscreenState() === "offered";

// OÙ SE POSE CE QUI VIENT PAR-DESSUS LA PAGE (la feuille du bas, le clavier à l'écran, les avis) : dans l'élément en plein
// écran quand il y en a un (une partie), le navigateur ne peint que lui ; sinon au bout de la page. Ce qui reste monté suit
// l'écran quand il change (useOverlayRoot).
export const overlayRoot = () => fullscreenElement() || document.body;
const onFullscreenChange = (listener) => {
    ["fullscreenchange", "webkitfullscreenchange"].forEach((name) => document.addEventListener(name, listener));

    return () => ["fullscreenchange", "webkitfullscreenchange"].forEach((name) => document.removeEventListener(name, listener));
};
export const useOverlayRoot = () => useSyncExternalStore(onFullscreenChange, overlayRoot);

const KEY = "gameflex_fullscreen";

let kept = read();
const listeners = new Set();
keepFullscreen(kept);

function read() {
    try {
        return window.sessionStorage.getItem(KEY) === "on";
    } catch {
        return false;
    }
}

function keep(on) {
    try {
        window.sessionStorage.setItem(KEY, on ? "on" : "off");
    } catch {
        /* stockage indisponible — la valeur en mémoire vaut pour cette visite */
    }
    kept = on;
    keepFullscreen(on);
    listeners.forEach((listener) => listener());
}

export const getKeptFullscreen = () => kept;

function subscribe(listener) {
    listeners.add(listener);

    return () => listeners.delete(listener);
}

export function useKeptFullscreen() {
    return useSyncExternalStore(subscribe, getKeptFullscreen);
}

// Toute la page (`element` : une partie, l'image et ce qui est posé dessus), l'API Fullscreen préfixée webkit en repli. Un navigateur
// qui refuse rejette la promesse.
const enter = async (element = document.documentElement) => {
    const request = element.requestFullscreen || element.webkitRequestFullscreen;

    if (!fullscreenElement() && request) {
        await request.call(element);
    }
};

const leave = async () => {
    if (fullscreenElement()) {
        await (document.exitFullscreen || document.webkitExitFullscreen)?.call(document);
    }
};

// AU PREMIER GESTE : ce que le navigateur n'accorde pas sans lui. Le relâché d'un toucher ou d'un clic, une touche du
// clavier (Échap sert à quitter le plein écran) ; une seule fois. `forGame` : c'est une partie qui l'attend, elle seule y renonce.
let armed = null;
let gameWaits = false;

function disarm() {
    if (armed) {
        window.removeEventListener("pointerup", armed, true);
        window.removeEventListener("keydown", armed, true);
        armed = null;
    }
    gameWaits = false;
}

function atFirstGesture(act, forGame = false) {
    disarm();
    gameWaits = forGame;
    armed = (event) => {
        if (event.type === "keydown" && event.key === "Escape") {
            return;
        }
        disarm();
        act().catch(() => {});
    };
    window.addEventListener("pointerup", armed, true);
    window.addEventListener("keydown", armed, true);
}

// REPRENDRE L'ÉCRAN DES RÉGLAGES que le navigateur a repris : le plein écran, et le paysage choisi.
function reclaim() {
    if (!fullscreenElement() && (kept || wantsTurn())) {
        atFirstGesture(() => (wantsTurn() ? chooseOrientation(getScreenOrientation(), false) : enter()));
    }
}

// L'INTERRUPTEUR DE RÉGLAGES › APPLICATION : retenu pour l'onglet, et appliqué tout de suite, dans son geste.
export async function setKeptFullscreen(on) {
    disarm();
    keep(on);

    try {
        await (on ? enter() : leave());
    } catch {
        // Refusé : il reviendra au prochain geste.
        reclaim();
    }
}

// QUITTÉ PAR LA PERSONNE, OU REPRIS PAR LE NAVIGATEUR ? La page passée derrière, il le reprend de lui-même, et ne le dit parfois qu'à son
// retour : on laisse passer un instant avant de juger, et l'on ne compte pas ce qui arrive juste après un retour.
const SETTLE_MS = 300;
const RETURN_MS = 1500;
const settle = () => new Promise((resolve) => setTimeout(resolve, SETTLE_MS));

// L'ÉCRAN PRÊTÉ À UNE PARTIE (`#906`) : ce qu'on y change ne vaut que pour elle. Rend de quoi le reprendre, la page de la partie quittée,
// quelle qu'en soit la façon : l'orientation des réglages, puis le plein écran d'avant elle. Le rallumer demande un geste ; quitter
// la partie en est un d'habitude, sinon il revient au suivant. CELUI DE LA PARTIE S'EN VA AVEC SA PAGE, un instant après elle : ce départ n'est pas
// celui de la personne, l'écran reste prêté jusque-là (`lent`, la partie à qui il l'est : une autre a pu s'ouvrir entre-temps).
let lent = null;

export function lendScreen() {
    const wasOn = Boolean(fullscreenElement());
    const game = {};
    lent = game;

    return async () => {
        gameWaits && disarm();
        await restoreKeptOrientation().catch(() => {});
        await settle();

        if (lent !== game) {
            return;
        }
        if (wasOn && !fullscreenElement()) {
            await enter().catch(() => atFirstGesture(enter));
        } else if (!wasOn && fullscreenElement()) {
            await leave().catch(() => {});
        }
        await settle();
        await settle();
        lent = lent === game ? null : lent;
    };
}

// LE PLEIN ÉCRAN D'UNE PARTIE, allumé ou éteint : `element`, sa page. Refusé faute d'un geste (une manette), il vient au premier ; refusé pendant un
// geste, ou à ce premier, le navigateur a une autre raison. `say` le dit à la personne : « needsTouch », ou « failed » et cette raison (`#1094`).
export async function gameFullscreen(on, element, say) {
    gameWaits && disarm();
    const touched = navigator.userActivation?.isActive;
    const failed = (error) => say("failed", error?.message || String(error));

    try {
        await (on ? enter(element) : leave());
    } catch (error) {
        if (on && touched) {
            failed(error);
        } else if (on) {
            atFirstGesture(() => enter(element).catch(failed), true);
            say("needsTouch");
        }
    }
}
let returnedAt = -RETURN_MS;

if (typeof document !== "undefined") {
    let last = fullscreenElement();
    onFullscreenChange(() => {
        const before = last;
        last = fullscreenElement();
        setTimeout(() => {
            if (fullscreenElement()) {
                return;
            }
            const taken = document.hidden || performance.now() - returnedAt < RETURN_MS;

            // EN PARTIE AUSSI, repris par le navigateur, il revient au premier toucher ; quitté par le joueur, il reste éteint.
            if (lent) {
                taken && before?.isConnected && atFirstGesture(() => enter(before), true);
            } else if (taken) {
                reclaim();
            } else {
                keep(false);
                straighten();
            }
        }, SETTLE_MS);
    });
    document.addEventListener("visibilitychange", () => {
        if (!document.hidden) {
            returnedAt = performance.now();
            !lent && reclaim();
        }
    });
    // À L'OUVERTURE DE LA PAGE : un rechargement garde l'onglet, pas le plein écran.
    reclaim();
}
