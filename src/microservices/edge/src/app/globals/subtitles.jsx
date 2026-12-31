import React from "react";
import { Pill } from "../bricks/Pill.jsx";

// LE SOUS-TITRE D'UNE LIGNE (le porteur, 2026-11-23 : « On garde comme définitif avec le • ») : ce qu'on lui passe — un
// texte, un renseignement (`fact`), une valeur colorée (`pill`), ou une liste de tout cela, dont ce qui est vide s'en va —
// tient sur une ligne, joint par « • » : « PlayStation 1 • 711 Mo ». UNE PHRASE GARDE SA LIGNE (« les textes info tu les
// mets toujours en retour de la ligne ») : une aide, une raison, tout texte de plus de quarante lettres. Un seul endroit,
// pour toutes les briques qui portent un sous-titre (RowText, InfoRow, RadioRow, DownloadRow).
export const SEPARATOR = "•";
const PHRASE = 40;

// DEUX RENSEIGNEMENTS AU PLUS SOUS UNE LIGNE QUI MÈNE À UNE PAGE (le porteur, 2026-11-23 : « pour tous les sous-titres, mets
// que 2 sous-titres max », puis « Si pas de page ou de fiche après alors tu fais l'exception ») : la page les range du plus
// utile au moins utile, le reste est dans la fiche. Une ligne qui ne mène nulle part les montre tous.
export const MAX_FACTS = 2;

// UN RENSEIGNEMENT, `fact(clé, valeur)` (libs/format.js) : seule sa valeur se montre ; sa clé se lit au survol, et par un
// lecteur d'écran.
export const isFact = (item) => item !== null && typeof item === "object" && !Array.isArray(item) && item.$$typeof === undefined && "label" in item && "value" in item;

const isEmpty = (item) => item === null || item === undefined || item === false || item === "";
export const partsOf = (items) => (Array.isArray(items) ? items.flat(Infinity) : [items]).filter((item) => !isEmpty(isFact(item) ? item.value : item));

const isPhrase = (item) => typeof item === "string" && item.length > PHRASE;
// Un compte à zéro y est en rouge, comme partout (Pill).
const countable = (item) => ((typeof item === "string" && !isPhrase(item)) || typeof item === "number" ? <Pill>{item}</Pill> : item);
const Part = ({ item }) => (isFact(item) ? <span className="gf-fact" title={typeof item.label === "string" ? item.label : undefined}>{countable(item.value)}</span> : countable(item));

// Ses lignes, prêtes à poser ; aucune quand il n'y a rien à dire.
export function subtitleLines(items, max = Infinity) {
    const lines = [];

    for (const item of partsOf(items).slice(0, max)) {
        const last = lines[lines.length - 1];

        if (isPhrase(item)) {
            lines.push({ phrase: true, parts: [item] });
        } else if (last && !last.phrase) {
            last.parts.push(item);
        } else {
            lines.push({ phrase: false, parts: [item] });
        }
    }

    return lines.map((line, index) => (
        <small key={index} className="gf-row-help">
            {line.parts.map((item, at) => <React.Fragment key={at}>{at > 0 && ` ${SEPARATOR} `}<Part item={item} /></React.Fragment>)}
        </small>
    ));
}

// LA VALEUR D'UNE LIGNE, sous son titre et au-dessus de son sous-titre : ses morceaux joints par « • » ; rien quand il n'y en a pas.
export function valueLine(items) {
    const parts = partsOf(items);

    return parts.length > 0 && <span className="gf-row-value">{parts.map((item, at) => <React.Fragment key={at}>{at > 0 && ` ${SEPARATOR} `}<Part item={item} /></React.Fragment>)}</span>;
}
