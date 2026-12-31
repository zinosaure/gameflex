import React from "react";
import { subtitleLines, valueLine } from "../globals/subtitles.jsx";

// LA PART D'UN ÉLÉMENT DANS UN TOUT (la charte des bandes, « Chiffres et graphique » : les consoles, la plus jouée d'abord) : son
// nom, sa valeur dessous, une barre de la longueur de sa part (`share`, de 0 à 1, sur la plus grande), puis ce qu'on en sait d'autre.
// La barre ne dit rien que la valeur ne dise.
export function ShareRow({ label, value, share, help = null }) {
    return (
        <div className="gf-row gf-share">
            <span className="gf-row-text">
                <span className="gf-row-label">{label}</span>
                {valueLine(value)}
                <i style={{ "--v": `${Math.max(0, Math.min(1, share)) * 100}%` }} aria-hidden="true"></i>
                {subtitleLines(help)}
            </span>
        </div>
    );
}
