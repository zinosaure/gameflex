import { createContext, useEffect, useRef } from "react";
import { STEP_EVENT } from "../libs/input.js";

// UN RÉGLAGE REPLIÉ CHANGE-T-IL À GAUCHE ET À DROITE ? Oui, partout (DropRow) ; non dans le menu d'une partie (Frame.jsx), où changer un réglage
// rend la partie : il faut l'ouvrir.
export const FoldedSteps = createContext(true);

// GAUCHE ET DROITE, À LA MANETTE, SUR UNE LIGNE QUI LES PREND (`data-steps`, libs/input.js) : `take(pas)`, -1 ou 1, dit si elle l'a pris ; sinon la
// croix en sort, vers ce qui est à côté.
export function useSteps(row, take) {
    const latest = useRef(null);
    latest.current = take;

    useEffect(() => {
        const element = row.current;
        const onPress = (event) => latest.current(event.detail) && event.preventDefault();
        element.addEventListener(STEP_EVENT, onPress);

        return () => element.removeEventListener(STEP_EVENT, onPress);
    }, [row]);
}
