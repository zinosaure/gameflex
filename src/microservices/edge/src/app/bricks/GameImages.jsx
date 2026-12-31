import React from "react";
import { useTranslation } from "react-i18next";
import { gamePath, useImage } from "../libs/images.js";
import { Slides } from "./Slides.jsx";

// LES IMAGES D'UN JEU, EN TÊTE DE SA PAGE (le porteur, 2026-11-25 : « tu as oublié de rajouter l'image du jeu à la place
// de TODO » ; sa mise en forme : « Preview of the game (e.g., cover image, basic info as a carousel) ») : une file (Slides), une
// image par sorte que la fiche a (la jaquette d'abord, puis le fond, l'écran-titre, une capture, le logo), entière sur un
// fond sombre. Le temps de la lecture, la place vide ; sans aucune image, « Aucune image ». `game` : sa source (romSource).
const KINDS = ["cover", "background", "title", "screenshot", "logo"];
const WIDTH = 640;
const SHOWN = { portrait: 1, short: 2, other: 2 };

export function GameImages({ consoleId, reference, game = {} }) {
    const { t } = useTranslation();
    // Une lecture par sorte, toujours dans le même ordre (les règles des hooks).
    // Un jeu sans adresse d'image (une ressource externe) n'en attend pas : « Aucune image », pas une attente sans fin.
    const images = KINDS.map((kind) => {
        const path = consoleId && reference ? gamePath(consoleId, reference, kind, WIDTH, game) : null;
        // eslint-disable-next-line react-hooks/rules-of-hooks -- KINDS est une constante : autant de lectures, dans le même ordre
        const image = useImage(path);

        return { kind, url: path ? (image ? image.url : image) : null };
    });
    const found = images.filter((image) => image.url);
    const reading = images.some((image) => image.url === undefined);

    return (
        <div className="gf-game-images">
            <Slides kind="image" shown={SHOWN}>
                {found.length ? found.map((image) => <span key={image.kind} className="gf-card gf-card-image"><img src={image.url} alt={t(`gameAdmin.meta.kinds.${image.kind}`)} /></span>)
                    : <span className={`gf-card gf-card-image gf-free ${reading ? "gf-ghost" : ""}`}>{!reading && <span className="gf-card-none">{t("appearance.noImage")}</span>}</span>}
            </Slides>
        </div>
    );
}
