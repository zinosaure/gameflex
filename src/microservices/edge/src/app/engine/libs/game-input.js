// LES ENTRÉES DU JEU, SUSPENDUES PENDANT QU'UN PANNEAU EST OUVERT (#408).
//
// Le menu d'une partie s'ouvre à la manette (Home, #880) et se parcourt à la
// croix (#407). Tant qu'il est ouvert, la croix, A et B servent
// le menu — et ne doivent pas atteindre le jeu : un « A » qui coche un
// interrupteur ne doit pas aussi sauter dans la partie. Les trois plateformes
// lisent leurs manettes et leur clavier chacune à sa façon (une boucle par
// image pour le rétro, un sondage toutes les 50 ms pour streamex, un service
// pour le jeu à distance) ; elles lisent toutes CET interrupteur, posé par la
// page de jeu quand un panneau s'ouvre ou se ferme.
//
// En se suspendant, chacune RELÂCHE ce qu'elle tenait : ce qu'on tenait en
// ouvrant le menu, sinon, resterait enfoncé dans le jeu jusqu'à la fermeture.

let suspended = false;
const listeners = new Set();

export function isGameInputSuspended() {
    return suspended;
}

export function setGameInputSuspended(value) {
    const next = !!value;
    if (next === suspended) {
        return;
    }
    suspended = next;
    listeners.forEach((listener) => listener(suspended));
}

// Être prévenu du changement — pour relâcher, au moment même, ce qu'on tenait.
export function onGameInputSuspension(listener) {
    listeners.add(listener);

    return () => listeners.delete(listener);
}
