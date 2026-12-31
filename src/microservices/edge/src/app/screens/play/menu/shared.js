import { createContext, useContext } from "react";

// CE QUE LES PANNEAUX DU MENU D'UNE PARTIE PARTAGENT (Menu.jsx le pose, une fois) : la partie et ce qu'on y peut, ce que le moteur sait
// faire (`extra`, use-*-input.js), les interrupteurs (`switches`, `set`), et la façon d'agir — `act(geste)` et `then(geste)`, qui rendent
// la partie juste après.
export const PlayMenuContext = createContext(null);
export const usePlayMenu = () => useContext(PlayMenuContext);
