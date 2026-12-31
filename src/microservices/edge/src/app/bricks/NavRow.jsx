import React from "react";
import { MAX_FACTS } from "../globals/subtitles.jsx";
import { DEFAULT_PILL } from "./Pill.jsx";
import { RowText } from "./RowText.jsx";
import { SENSES, SenseTone } from "../globals/sections.js";

// CE QU'UNE LIGNE FAIT, DIT À SON BORD DROIT (le porteur, 2026-11-14 : « liens qui vont nulle part ou qui ouvrent des
// modal ne doivent pas avoir la flèche droite ">". Remplace par un icône […] "i" si c'est une information, ou une icône
// adéquate à la demande, ou sinon rien. ») — défini ICI une fois, par ce que la ligne fait (`opens`) :
//   page     elle ouvre une page ou un sous-panneau : le chevron ;
//   confirm  elle pose une question, au bas de l'écran (useConfirm) : « ? » (le porteur, 2026-12-30 : « pour les liens de
//            suppression ou confirmation, rajoute les icônes à côté (à droite) ») ;
//   info     elle montre un renseignement : « i » ;
//   link     elle ouvre une adresse d'un autre site, dans un autre onglet : la flèche qui sort ;
//   action   elle agit sur place (copier, relire, basculer, lancer, télécharger dans GameFlex) : l'icône de ce geste, que la
//            ligne donne (`icon`) ; sans elle, elle se lirait comme du texte (le porteur, 2026-12-30). SEULE DANS SA
//            SECTION, ce n'est pas une ligne : un bouton (ActionButton).
//   download elle télécharge un fichier sur cet appareil (le navigateur le range dans ses téléchargements) : la flèche
//            vers le bas (le porteur, 2026-12-08, sur la page Téléchargements : « Penses à rajouter l'icône download à
//            droite »).
//   delete   elle supprime (après sa confirmation) : la poubelle rouge (le porteur, 2026-11-25, puis 2026-12-30).
export const ROW_ENDS = { page: "bi-chevron-right", confirm: "bi-question-circle", info: "bi-info-circle", link: "bi-box-arrow-up-right", action: null, download: "bi-download",
    delete: "bi-trash gf-state-danger" };

// UNE LIGNE QUI OUVRE (une page, un sous-panneau) — ou, parmi d'autres, qui AGIT ; seul dans sa section, un geste est un
// bouton (ActionButton) : toute la ligne se touche. Son texte et sa valeur : RowText.
// `state` : l'état que dit sa valeur (Pill : success, danger, warning…).
// PAS D'ICÔNE À GAUCHE (la charte des bandes) : la bande a la sienne ; `lead` est une IMAGE — une pochette, une vignette, un
// avatar — ou le signe d'un avis (Sign).
// `pending` : le geste est en cours — la roue au bord droit, la ligne ne se touche plus. `disabled` : grisée (sa raison en
// `help`), sans rien à son bord droit. `danger` : rouge — toute ligne d'une section « Danger » l'est (le porteur, 2026-11-25).
// `blocked` : une action qui ne peut pas se faire (le porteur, 2026-11-25) — orange quand il lui manque ce qu'on peut donner
// (`warning`), rouge quand elle est impossible (`danger`). `obsolete` : une ancienne version, toute la ligne grisée (elle se
// touche encore : la supprimer). `current` : la page où l'on est (l'index d'une bande). Les marques après son titre
// (`checked`, `crossed`, `shielded`, `outgoing`, `incoming`, `notice`) : RowText, Marks.
//
// `progress` (0 à 100) : UN TÉLÉCHARGEMENT EN COURS depuis cette ligne (le porteur, 2026-11-13 : « Les téléchargements
// doivent aussi afficher la progression, pas juste le spinner ») — le pourcentage est sa valeur, « reçu sur total » son `help`, une barre
// dessous, la roue au bord droit ; -1 tant que le total n'est pas connu. La ligne ne se touche plus, mais garde la lumière de
// la croix (elle n'est pas grisée : c'est elle qui travaille).
export default function NavRow({ id, label, help = null, value = null, state = DEFAULT_PILL, lead = null, danger = false, disabled = false, pending = false, progress = null, obsolete = false,
    blocked = null, opens = "page", icon = null, current = false, onOpen, checked = false, crossed = false, shielded = false, outgoing = false, incoming = false, notice = false }) {
    // Le contexte se lit à chaque rendu, la ligne fût-elle déjà rouge : derrière un `||`, un hook sauté change l'ordre des
    // hooks d'un rendu à l'autre.
    const sense = React.useContext(SenseTone);
    const red = danger || (sense === SENSES.danger && opens !== "page");
    const busy = progress !== null;
    const known = busy && progress >= 0;
    const end = disabled ? null : icon || ROW_ENDS[opens];

    return (
        <button type="button" className={`gf-row ${red ? "danger" : ""} ${obsolete ? "gf-row-obsolete" : ""}`} data-nav data-key={id} data-opens={opens} disabled={disabled || pending}
            aria-current={current ? "page" : undefined} aria-busy={pending || busy || undefined} aria-disabled={busy || undefined} onClick={busy ? undefined : onOpen}>
            {lead}
            <RowText label={blocked ? <span className={`gf-state-${blocked}`}>{label}</span> : label} value={known ? `${progress}\u00a0%` : value} state={state} help={help}
                max={opens === "page" ? MAX_FACTS : Infinity} checked={checked} crossed={crossed} shielded={shielded} outgoing={outgoing} incoming={incoming} notice={notice}>
                {busy && (
                    <span className={`gf-progress mt-2 ${known ? "" : "gf-unknown"}`} style={{ "--v": known ? `${progress}%` : undefined }} role="progressbar"
                        aria-label={typeof label === "string" ? label : undefined}
                        aria-valuenow={known ? progress : undefined} aria-valuemin="0" aria-valuemax="100"></span>
                )}
            </RowText>
            {pending || busy ? <span className="spinner-border spinner-border-sm flex-shrink-0" role="status"></span> : end && <i className={`bi ${end} gf-row-end`} aria-hidden="true"></i>}
        </button>
    );
}
