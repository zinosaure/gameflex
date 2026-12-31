import { createContext, useContext, useEffect, useState } from "react";

// UNE VALEUR QUI SE POSE UN INSTANT APRÈS SA DERNIÈRE MODIFICATION — une recherche part un instant après la dernière lettre :
// la même attente partout (300 ms), plus longue quand chaque recherche coûte (les fournisseurs d'images).
export function useDebounced(value, delay = 300) {
    const [settled, setSettled] = useState(value);

    useEffect(() => {
        const timer = setTimeout(() => setSettled(value), delay);

        return () => clearTimeout(timer);
    }, [value, delay]);

    return settled;
}

// LES BOUTONS, PLEINS (le porteur, 2026-11-14 : « Malheureusement faudra remettre le background dans les boutons car sur
// certaines images on ne verra pas les boutons sinon ») : LEUR COULEUR DIT CE QU'ILS FONT (la charte des bandes, 2026-12-29).
// Vert pour jouer et pour revenir, la couleur de GameFlex pour valider, gris pour le geste d'à côté, jaune pour avertir, rouge
// pour détruire — et pour un bouton de formulaire au repos (« ••• »).
//                écrans      réglages
//   main         success     primary    le geste principal du lieu : Jouer, Bibliothèque, Rejoindre, Allumer ; valider
//   round        success     success    un bouton à icône : Retour, l'engrenage d'un jeu, l'étoile d'un favori
//   other        secondary   secondary  le geste d'à côté : Plus tard, Annuler, Regarder près de Rejoindre, Détecter
//   warning      warning     warning    ce qui avertit : Signaler une panne
//   danger       danger      danger     ce qui détruit : arrêter une partie, supprimer
//
// UN BOUTON ENFONCÉ NE CHANGE PAS DE COULEUR (la recherche qui restreint) : `aria-pressed` dit son état, la pastille du
// compte suffit. UN BOUTON NE CHOISIT JAMAIS SON JEU : il lit son lieu (ButtonPlace), que SettingsPage pose une fois autour de
// ses pages ; tout le reste est un écran. `useButton()` rend `button(sorte)`, les classes du bouton ; `useButtonSet()` rend le
// jeu lui-même, pour un composant qui prend une variante (la Pagination de Skeleton). Les couleurs elles-mêmes viennent de
// l'apparence (styles/appearance.css).
export const BUTTON_SETS = {
    screens: { main: "success", round: "success", other: "secondary", warning: "warning", danger: "danger" },
    settings: { main: "primary", round: "success", other: "secondary", warning: "warning", danger: "danger" },
};
export const ButtonPlace = createContext("screens");

export const useButtonSet = () => BUTTON_SETS[useContext(ButtonPlace)];

// LA MÊME FONCTION D'UN RENDU À L'AUTRE : useConfirm en dépend, et ce qui écoute les touches d'une partie avec lui (PlayShell.jsx) — neuve à
// chaque rendu, l'écoute se reposait sans cesse, et l'appui qui faisait changer la page se perdait.
const CLASSES = Object.fromEntries(Object.entries(BUTTON_SETS).map(([place, set]) => [place, (kind = "other") => `btn btn-${set[kind]}`]));
export const useButton = () => CLASSES[useContext(ButtonPlace)];

// UN BOUTON QUI NE PORTE QU'UNE ICÔNE (retour, recherche, réglages, l'arrêt d'une partie) : un carré à l'arrondi des
// boutons (`#882`). Sa couleur vient de `button(sorte)` (`${ICON_BUTTON} ${button("round")}`). Un bouton porte un texte OU une
// icône, jamais les deux (le porteur, 2026-11-13).
export const ICON_BUTTON = "btn-icon";

// La pastille d'un état (une partie, un appareil) : un petit rond de couleur, sans texte.
export const STATUS_DOT = "d-inline-block p-1 rounded-circle";
