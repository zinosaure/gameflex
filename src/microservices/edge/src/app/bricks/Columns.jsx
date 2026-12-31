import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { RowText } from "./RowText.jsx";
import { Rows } from "./Rows.jsx";

// UN GRAPHIQUE EN COLONNES (la charte des bandes, « Chiffres et graphique » : « les nombres d'abord, leur dessin ensuite, et le
// tableau pour qui le préfère ») : une grandeur dans le temps, une colonne par jour, par semaine ou par mois (libs/usage-columns.js),
// sur quelques traits qui la mesurent. La plus haute dit sa valeur ; les autres, au doigt, à la souris ou à la manette
// (`data-nav`), dans une bulle au-dessus d'elles. LE TABLEAU, sous un lien, dit les mêmes nombres : un lecteur d'écran, ou qui
// veut les recopier.
//
// `columns` : [{ key, name, long, value, told }], le nom court sous la colonne (vide : aucun, quand ils se toucheraient), le nom
// entier et la valeur écrite dans la bulle. `ticks` : [{ at, label }], la hauteur de chaque trait, de 0 à 1. `top` : la valeur du
// haut du graphique.
export function Columns({ id, columns, ticks, top }) {
    const { t } = useTranslation();
    const [table, setTable] = useState(false);
    const best = columns.reduce((found, column, index) => (column.value > columns[found].value ? index : found), 0);
    // La bulle d'une colonne du bord s'aligne sur lui, pour ne pas sortir de l'écran.
    const side = (index) => (index < columns.length * .3 ? "start" : index >= columns.length * .7 ? "end" : "middle");

    return (
        <>
            {table ? (
                <Rows>
                    {columns.filter((column) => column.value > 0).map((column) => <div key={column.key} className="gf-row"><RowText label={column.long} value={column.told} /></div>)}
                </Rows>
            ) : (
                <div className="gf-columns" style={{ "--n": columns.length }}>
                    <div className="gf-plot">
                        {ticks.map(({ at, label }) => <span key={at} className="gf-tick" style={{ bottom: `${at * 100}%` }} aria-hidden="true"><small>{label}</small></span>)}
                        <div className="gf-plot-row">
                            {columns.map((column, index) => (
                                <button key={column.key} type="button" className={`gf-column ${index === best ? "best" : ""}`} data-nav data-key={`${id}-${column.key}`}
                                    aria-label={`${column.long} : ${column.told}`}
                                    style={{ "--v": `${top ? column.value / top * 100 : 0}%` }}>
                                    <i></i>
                                    {column.value > 0 && index === best && <b>{column.told}</b>}
                                    {column.name && <small>{column.name}</small>}
                                    <span className={`gf-bubble ${side(index)}`}><b>{column.told}</b>{column.long}</span>
                                </button>
                            ))}
                        </div>
                    </div>
                </div>
            )}
            <button type="button" className="gf-link" data-nav data-key={`${id}-table`} onClick={() => setTable(!table)}>{t(table ? "chart.draw" : "chart.table")}</button>
        </>
    );
}
