import React, { useRef } from "react";
import { useTranslation } from "react-i18next";
import { playTime, shortDate, shortDay, timeOf } from "../libs/format.js";
import { useStateImage } from "../libs/images.js";
import { useOnScreen } from "../libs/on-screen.js";
import { useGameVisual } from "../screens/library/HeroArt.jsx";

// UNE CARTE EST UNE IMAGE, ET CE QU'ELLE EST SE LIT DESSUS (la charte des bandes ; le porteur, 2026-12-29 : « Tu peux mettre les
// images des sauvegardes plus gros et les titres/sous-titres par dessus ») : un jeu (GameCard), une sauvegarde d'état (SaveCard),
// une partie en direct (screens/live/Live.jsx). Elles se posent sur une file (Slides). Une ombre au bas de l'image porte le
// texte ; la lumière de la manette inverse ce texte et cerne la carte. Une carte hors de vue ne demande pas ses images.
export function CardText({ title, detail = null }) {
    return <span className="gf-card-over"><b>{title}</b>{[].concat(detail || []).map((line) => <small key={line}>{line}</small>)}</span>;
}

// UNE CARTE QUI ARRIVE : sa place, deux traits à la place de ses textes. `kind` : sa sorte, donc sa forme (game, save, live).
export const GhostCard = ({ kind = "game" }) => <span className={`gf-card gf-card-${kind} gf-ghost`} aria-hidden="true"><span className="gf-card-over"><u></u><u></u></span></span>;

// L'image d'un jeu, celle de sa fiche (useGameVisual, HeroArt.jsx) : son fond, une capture, sa jaquette, sinon son affiche.
export function GameArt({ consoleId, reference, source, title, width = 512 }) {
    const { visual } = useGameVisual(consoleId, reference, source, title, width);

    return <span className="gf-card-art">{visual}</span>;
}

export function GameCard({ id, consoleId, reference, source, title, detail = null, disabled = false, onOpen }) {
    const card = useRef(null);
    const seen = useOnScreen(card, { once: true, margin: "120px" });

    return (
        <button ref={card} type="button" className="gf-card gf-card-game" data-nav data-key={id} disabled={disabled} onClick={onOpen}>
            {seen && <GameArt consoleId={consoleId} reference={reference} source={source} title={title} />}
            <CardText title={title} detail={detail} />
        </button>
    );
}

// UNE SAUVEGARDE D'ÉTAT : LE TEMPS DE JEU QU'ON AVAIT, PUIS SA DATE (le porteur, 2026-12-29) ; la date seule quand GameFlex ne sait
// pas combien on avait joué (une partie d'avant l'historique, un serveur qui ne le retient pas). Sa marque, en haut à gauche :
// son numéro, ou la porte de celle que GameFlex fait en partant (`slot` 0). `state` nul : un emplacement libre, à remplir.
// `at` : où est son image (useStateImage, libs/images.js). `sign` : une icône à la place de l'image (« Démarrer le jeu »). `note` : ce qu'on
// a écrit d'un backup, en dernier.
export function SaveCard({ id, slot = null, state = null, at = null, sign = null, title = null, detail = null, note = null, disabled = false, onOpen }) {
    const { t, i18n } = useTranslation();
    const card = useRef(null);
    const seen = useOnScreen(card, { once: true, margin: "120px" });
    const image = useStateImage(at, seen && Boolean(at));
    const when = state?.timestamp || null;
    const played = state?.playedSeconds > 0 ? playTime(state.playedSeconds) : null;
    const free = !state && !sign;
    // Le temps de jeu en grand, la date dessous ; sans lui, le jour, et l'heure dessous.
    const [head, under] = title ? [title, detail] : !when ? [t("saves.free"), null] : played ? [played, shortDate(t, when, i18n.language)]
        : [shortDay(when, i18n.language), timeOf(when, i18n.language)];

    return (
        <button ref={card} type="button" className={`gf-card gf-card-save ${free ? "gf-free" : sign ? "gf-free gf-sign" : ""}`} data-nav data-key={id} disabled={disabled} onClick={onOpen}>
            {image && <img src={image} alt="" />}
            {(free || sign || (state && image === null)) && <i className={`bi ${sign || (free ? "bi-plus-lg" : "bi-image")}`} aria-hidden="true"></i>}
            <CardText title={head} detail={[under, note].filter(Boolean)} />
            {slot !== null && <span className="gf-card-mark">{slot === 0 ? <i className="bi bi-box-arrow-left" title={t("gear.quitSlot")}></i> : slot}</span>}
        </button>
    );
}
