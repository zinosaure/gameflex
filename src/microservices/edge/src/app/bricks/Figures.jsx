import React from "react";

// LES GRANDS NOMBRES D'UNE PAGE (la charte des bandes, « Chiffres et graphique ») : trois au plus, côte à côte, chacun sur ce qu'il
// compte. `figures` : [{ label, value }], une valeur courte (« 7 h 40 », « 308 »).
export function Figures({ figures }) {
    return (
        <div className="gf-figures">
            {figures.map(({ label, value }) => <div key={label} className="gf-figure"><b>{value}</b><small>{label}</small></div>)}
        </div>
    );
}
