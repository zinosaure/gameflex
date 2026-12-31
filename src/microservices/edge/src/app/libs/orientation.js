import { can } from "./capabilities.js";
import { endGameOrientation, getScreenOrientation, setScreenOrientation } from "./screen-orientation.js";

// L'ORIENTATION DANS UN NAVIGATEUR (le porteur, 2026-11-14 : « pour info les orientations ne fonctionnent pas encore,
// du moins pas sur navigateur du téléphone »).
//
// Le réglage est celui de la webapp (libs/screen-orientation.js) : une valeur que l'application Android garde et applique
// à toute son activité (`can("screenOrientation")`), et que cet onglet garde dans un navigateur. Dans un
// navigateur, il ne faisait RIEN hors d'une partie : rien ne demandait à l'écran de tourner. Et dans une partie, la
// page de jeu demandait le plein écran au montage, longtemps après le geste qui avait lancé le jeu : Chrome le refuse
// sans geste récent, refuse alors aussi le verrou (`screen.orientation.lock()` n'est permis qu'en plein écran), et
// seule l'image du jeu tournait, en CSS (use-screen-rotation.js).
//
// Ce que fait le launcher, désormais, dans un navigateur :
//   - CHOISIR un paysage, du geste de la personne, allume le plein écran PUIS verrouille l'écran dans ce sens : tout
//     le launcher tourne, et une partie lancée ensuite le trouve déjà tourné ;
//   - allumer le plein écran par un autre geste (la tuile d'Application, le menu d'une partie) verrouille aussi ;
//   - « Suivre le téléphone » et le demi-écran déverrouillent, et éteignent le plein écran qu'un paysage de Réglages
//     avait allumé pour tourner (le porteur, 2026-12-09, en recette de `#906` : « je ne peux pas revenir en arrière ») ;
//     il reste quand l'interrupteur de Réglages › Application l'a allumé (`keepFullscreen`), et dans une partie, à qui il est ;
//   - OUVRIR UNE PARTIE NE TOURNE RIEN (le porteur, 2026-11-14, chantier 53, P12 : « le jeu ne doit pas basculer
//     automatiquement sur landscape […] C'est à l'utilisateur de décider l'orientation dans settings / application ») :
//     la page de jeu ne demande plus ni plein écran ni verrou à son montage (use-screen-rotation.js) ;
//   - quitter le plein écran rend l'écran au téléphone (le navigateur lève le verrou de lui-même) : quitté par la personne,
//     le choix s'en va avec lui (`straighten`, `#1090`) ; repris par le navigateur, la page passée derrière, il revient au
//     premier geste (libs/fullscreen.js) ;
//   - un navigateur qui ne sait pas tourner l'écran (Safari sur iPhone, un ordinateur) ou qui refuse : la page le
//     dit (`canLockOrientation`, et le `false` rendu par `chooseOrientation`), le plein écran allumé pour tourner
//     s'éteint — seule l'image d'une partie tournera.
// L'application Android n'est pas concernée : son activité tourne d'elle-même.
const LOCKS = { landscape: "landscape-primary", "landscape-reverse": "landscape-secondary" };

export const fullscreenElement = () => document.fullscreenElement || document.webkitFullscreenElement || null;
// Un choix en cours verrouille lui-même (il lui faut la réponse) : le plein écran qu'il allume ne verrouille pas deux fois.
let choosing = false;
// Ce que le navigateur a fait du dernier paysage demandé : l'écran tourné, ou refusé.
let turned = false;
let refused = false;
let kept = false;

const exitFullscreen = () => Promise.resolve((document.exitFullscreen || document.webkitExitFullscreen)?.call(document)).catch(() => {});

// L'interrupteur du plein écran de Réglages (libs/fullscreen.js, à son chargement et à chaque bascule) : allumé, un retour
// au portrait n'éteint pas le plein écran.
export function keepFullscreen(on) {
    kept = on;
}

// Ce navigateur peut-il tourner l'écran ? Il lui faut le verrou ET le plein écran.
export const canLockOrientation = () => {
    const root = document.documentElement;

    return Boolean(window.screen?.orientation?.lock) && Boolean(root.requestFullscreen || root.webkitRequestFullscreen);
};
// Un paysage choisi, à redemander au premier geste (libs/fullscreen.js) ; refusé, il ne se redemande pas.
export const wantsTurn = () => !can("screenOrientation") && !refused && canLockOrientation() && Boolean(LOCKS[getScreenOrientation()]);

// LE PLEIN ÉCRAN QUITTÉ PAR LA PERSONNE : le paysage qu'il portait s'en va, et le réglage le dit. Un paysage que le navigateur
// n'avait pas pris reste : l'image d'une partie tourne sans lui.
export function straighten() {
    if (turned) {
        turned = false;
        setScreenOrientation("auto");
    }
}

// L'ÉCRAN RENDU DROIT AVANT D'ÊTRE RENDU AU TÉLÉPHONE (le porteur, 2026-12-10, en recette de `#906`, depuis Chrome sur
// son téléphone : « La rotation ne fonctionne pas, ça ne veut pas retourner en arrière. Et même quand c'est écrit non sur
// les deux pivoter ») : chez lui, déverrouiller laissait l'écran en paysage, et sortir du plein écran aussi — la page
// en paysage, la barre d'adresse revenue, les deux interrupteurs éteints. Le Chrome de l'émulateur Android, lui,
// revenait droit. L'écran passe donc d'abord par son sens naturel (debout, pour un téléphone), puis il est rendu au
// téléphone, qui le tourne de nouveau si on le tient en travers. Hors du plein écran, le verrou est refusé : l'écran
// est seulement rendu. Le verrou attend que l'écran ait tourné ; un navigateur qui ne répond pas ne retient pas la page.
const NATURAL_WAIT_MS = 1500;

async function turnNatural(orientation) {
    if (!orientation?.lock) {
        return;
    }
    await Promise.race([orientation.lock("natural").catch(() => {}), new Promise((resolve) => setTimeout(resolve, NATURAL_WAIT_MS))]);
}

// Verrouiller dans le sens choisi, ou rendre l'écran au téléphone ; vrai si le navigateur l'a fait.
async function lockTo(mode) {
    const target = LOCKS[mode];
    const orientation = window.screen?.orientation;

    try {
        if (!target) {
            turned = false;
            await turnNatural(orientation);
            orientation?.unlock?.();

            return true;
        }
        await orientation.lock(target);
        turned = true;
        refused = false;

        return true;
    } catch {
        refused = true;

        return false;
    }
}

// CHOISIR L'ORIENTATION, du geste de la personne (le plein écran d'un navigateur n'est permis que juste après un geste) :
// le réglage retenu et dit à l'application ; dans un navigateur, le plein écran puis le verrou. `turnsTheApp` : l'hôte
// est l'application (sa capacité `screenOrientation`). `forGame` : pour la partie seulement, rien n'est gardé (`#906`,
// les tuiles de son menu). Rend vrai quand l'écran a pris le choix.
export async function chooseOrientation(mode, turnsTheApp, { forGame = false } = {}) {
    if (turnsTheApp) {
        return setScreenOrientation(mode, { forGame });
    }
    const root = document.documentElement;
    const request = root.requestFullscreen || root.webkitRequestFullscreen;
    const enters = Boolean(LOCKS[mode] && !fullscreenElement() && request);
    choosing = true;

    try {
        // Le plein écran se demande AVANT toute attente : le geste qui le permet ne dure pas.
        const entering = enters ? Promise.resolve(request.call(root)).then(() => true, () => false) : Promise.resolve(true);
        await setScreenOrientation(mode, { forGame });

        if (!(await entering)) {
            return false;
        }
        const locked = await lockTo(mode);

        // Le plein écran allumé pour tourner n'a plus de raison d'être : le navigateur a refusé (la page ne fait pas croire à
        // un écran tourné), ou l'écran revient droit.
        if (fullscreenElement() && !kept && (LOCKS[mode] ? !locked && enters : !forGame)) {
            await exitFullscreen();
        }

        return locked;
    } finally {
        choosing = false;
    }
}

// LA PARTIE QUITTÉE (`#906`) : l'orientation des réglages revient. Dans un navigateur encore en plein écran, le verrou la suit
// (« Suivre le téléphone » remet l'écran droit et le rend) ; hors du plein écran, le navigateur a déjà rendu l'écran au
// téléphone. Rendu : la promesse de ce changement, que la page attend avant de quitter le plein écran — le verrou ne
// vaut qu'en plein écran.
export function restoreKeptOrientation() {
    if (endGameOrientation() && !can("screenOrientation") && fullscreenElement()) {
        return lockTo(getScreenOrientation());
    }

    return Promise.resolve(true);
}

// LE PLEIN ÉCRAN ALLUMÉ PAR UN AUTRE GESTE : le paysage choisi le suit.
if (typeof document !== "undefined") {
    const follow = () => {
        if (!choosing && fullscreenElement() && !can("screenOrientation") && LOCKS[getScreenOrientation()]) {
            lockTo(getScreenOrientation());
        }
    };
    document.addEventListener("fullscreenchange", follow);
    document.addEventListener("webkitfullscreenchange", follow);
}
