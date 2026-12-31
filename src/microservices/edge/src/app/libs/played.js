import { useEffect, useMemo, useState } from "react";
import { playedAt } from "./api.js";

// LE TEMPS DE JEU QU'ON AVAIT À CHAQUE SAUVEGARDE (chantier 114 ; le porteur, 2026-12-29 : une sauvegarde dit son temps de jeu, puis sa date) :
// le service des comptes le compte depuis l'historique des parties, jusqu'à la date du fichier (`GET /history/played`,
// history_played.go) — chez le serveur de la partie, où sont l'une et l'autre. `states` : [{ timestamp, … }] ; les mêmes, avec
// `playedSeconds` dès qu'il se sait. Un serveur qui ne le retient pas, ou d'une version d'avant, n'en donne pas : la date seule.
//
// UN MOMENT PASSÉ NE CHANGE PLUS : ce qu'on a lu une fois se garde le temps de la page, et la carte suivante naît avec le sien.
const known = new Map();
// La date d'une sauvegarde, en texte chez un serveur, en millisecondes sur un téléphone : toujours en texte pour l'historique.
const momentOf = ({ timestamp }) => {
    const date = new Date(timestamp || NaN);

    return Number.isNaN(date.getTime()) ? "" : date.toISOString();
};

export function usePlayedStates(consoleId, reference, states, host = null) {
    const [, setRead] = useState(0);
    const place = `${host?.origin || ""}|${consoleId}|${reference}`;
    const moments = (states || []).map(momentOf).filter(Boolean);
    const missing = consoleId && reference ? moments.filter((moment) => !known.has(`${place}|${moment}`)) : [];
    const wanted = missing.join("|");

    useEffect(() => {
        if (!missing.length) {
            return undefined;
        }
        let cancelled = false;
        playedAt(consoleId, reference, missing, host).then((answer) => {
            missing.forEach((moment, index) => known.set(`${place}|${moment}`, answer.ok ? answer.item?.seconds?.[index] || 0 : 0));

            if (!cancelled) {
                setRead((count) => count + 1);
            }
        });

        return () => {
            cancelled = true;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [place, wanted]);

    return useMemo(() => states && states.map((state) => (momentOf(state) ? { ...state, playedSeconds: known.get(`${place}|${momentOf(state)}`) || 0 } : state)),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [states, place, wanted]);
}
