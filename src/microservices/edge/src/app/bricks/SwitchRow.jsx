import React from "react";
import { useTranslation } from "react-i18next";
import { fieldContext, Form } from "../ui/Forms.jsx";
import { helpLines, SUBTITLES } from "../globals/subtitles.jsx";
import { InFilters } from "../globals/filters.js";
import { RowNote } from "./RowNote.jsx";

// UNE LIGNE QUI SE RÈGLE SUR PLACE, EN COLONNE (le porteur, 2026-12-09, à l'essai : « mettre les switches de skeleton en
// mode retour à ligne au lieu de flex à droite ? Exemple : Titre (Switch) Sous-titres ») : son libellé, puis
// l'interrupteur de Skeleton dessous, à gauche, puis sa description, puis sa note — avant, la description et
// l'interrupteur se partageaient une ligne, l'interrupteur au bord droit (2026-11-25) ; une ligne sans description, le
// titre et l'interrupteur dessous. Form.SkeletonSwitch (« les switches par skeletonSwitch »), ses textes dedans —
// la paire de la ligne (`texts`, SWITCH_TEXTS ; « Oui » / « Non » par défaut) —, à la largeur `md` de
// Skeleton, la même pour toutes les lignes (« Désactivé » y tient). Toucher la ligne le bascule aussi. À la manette, la
// lumière est sur l'interrupteur, A le bascule. PAS D'ICÔNE À GAUCHE : un interrupteur est un contrôle, son groupe est
// donc toujours un formulaire (Rows), et « évite de mettre l'icône à gauche quand c'est un Switch dans un formulaire » (le
// porteur, 2026-11-14) ; son icône d'interrupteur est DANS SA PASTILLE, à gauche de son texte (le porteur, 2026-12-09 :
// « L'icône dans le pastille à gauche »), dessinée par launcher.css. Désactivée : grisée, SA RAISON DANS `note`, sous
// l'interrupteur (chantier 81 : jamais cachée ; le porteur, 2026-12-08 : la description ne change jamais, RowNote) —
// `help` reste ce que fait la ligne. L'INTERRUPTEUR EST UNE PASTILLE (le porteur, 2026-12-09 : « remplacer le design du
// switch par des pastilles vert ou rouge (quand c'est off) ») : verte et son texte allumé, rouge et son texte éteint, la
// pastille de la fiche d'un jeu ; dessinée par launcher.css, pour tous.
// LES TEXTES D'UN INTERRUPTEUR DÉPENDENT DE SON LIBELLÉ (le porteur, 2026-11-25 : « C'est mixte, ça va dépendre du label.
// Car on peut avoir yes/no, on/off, enabled/disabled, normal/fullscreen, etc. ») — les paires, écrites ICI une fois, que
// chaque ligne nomme (`texts`) :
//   yesNo       Oui / Non — une question, une préférence (par défaut) ;
//   enabled     Activé / Désactivé — une fonction qu'on allume (les sons, les vibrations, un journal) ;
//   shown       Affiché / Caché, shownF au féminin (la manette à l'écran) ;
//   allowed     Autorisé / Refusé — un droit (l'accès à une console, l'administration à distance) ;
//   open        Ouvert / Coupé — un son, un micro ;
//   fullscreen  Plein écran / Normal ;
//   running     Démarré / Arrêté — un serveur (l'accueil du PC, `#890`).
export const SWITCH_TEXTS = { yesNo: ["on", "off"], enabled: ["enabled", "disabled"], shown: ["shown", "hidden"], shownF: ["shownF", "hiddenF"],
    allowed: ["allowed", "refused"], open: ["open", "muted"], fullscreen: ["fullscreen", "normal"], running: ["started", "stopped"] };

export function SwitchRow({ id, label, help = null, note = null, checked, disabled = false, texts = null, separator = SUBTITLES.separator, noKey = SUBTITLES.noKey, onChange }) {
    const { t } = useTranslation();
    const [onText, offText] = Array.isArray(texts) ? texts : (SWITCH_TEXTS[texts] || SWITCH_TEXTS.yesNo).map((key) => t(`switches.${key}`));
    // Une description absente (ou dans un panneau de filtres) : le titre, puis l'interrupteur.
    const lines = React.useContext(InFilters) ? null : helpLines(help, Infinity, separator, noKey);
    const flip = (event) => {
        if (!disabled && !event.target.closest(".form-switch-pill, label")) {
            onChange(!checked);
        }
    };

    return (
        <div className={`list-group-item gf-row gf-row-switch ${disabled ? "opacity-50" : ""}`} onClick={flip}>
            <span className="gf-row-label navrow-title">{label}</span>
            <span className="gf-row-switch-control">
                <Form.SkeletonSwitch name={id} context={fieldContext(id, Boolean(checked), (on) => onChange(Boolean(on)), disabled)} reverse variant="md"
                    onText={onText} offText={offText} props={{ "data-nav": true, "data-key": id, "aria-label": label }} />
            </span>
            {lines && <small className="gf-row-help">{lines}</small>}
            <RowNote>{note}</RowNote>
        </div>
    );
}
