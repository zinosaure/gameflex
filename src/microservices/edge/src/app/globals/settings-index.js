import { createContext } from "react";

// LA ROUTE D'UNE PAGE DES RÉGLAGES, DONNÉE À SA PAGE (`#895`) : Settings.jsx l'y pose, SettingsPage.jsx compare le titre
// qu'elle affiche à celui de l'index de la recherche (`title`, globals/routes.js). À part : globals/routes.js importe les
// pages, qui importent SettingsPage.
export const IndexedRoute = createContext(null);
