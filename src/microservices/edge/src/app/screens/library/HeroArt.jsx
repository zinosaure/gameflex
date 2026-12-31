import React, { useEffect, useState } from "react";
import { romSource } from "../../libs/api.js";
import { fromResource, useData } from "../../libs/data.jsx";
import { federatedId } from "../../libs/federated-host.js";
import { gameIndexOf, groupGames } from "../../libs/games.js";
import { BESIDE, FURTHER, logoWidth, Rank, takeTurn, useGameImage, widthFor } from "../../libs/images.js";
import { recalledGame } from "../../libs/memory.js";
import { posterBackground } from "../../libs/visuals.js";

// LES IMAGES D'UN JEU, DÉFINIES ICI UNE FOIS : son visuel (la fiche, l'engrenage), son logo sur la fiche, sa jaquette en
// tête d'une ligne. Les sortes sont celles du kernel (background, screenshot, cover, icon, logo) ; rien n'est inventé.

// LA LARGEUR DU VISUEL PLEIN ÉCRAN : celle de l'écran, ou de l'image qui en remplit la hauteur — la même partout (la fiche, son
// voisin qu'on charge d'avance, l'écran du lancement) : une seule image demandée.
export const sheetWidth = () => widthFor(Math.max(innerWidth, innerHeight * 16 / 9));

// LE VISUEL D'UN JEU — la règle de repli du plan 51, celle de sa fiche : le fond (background), sinon une capture, sinon
// la jaquette ou l'icône floutée sur toute la surface, sinon un dégradé tiré de l'identifiant, le titre en filigrane.
// `source` : la source du jeu (libs/api.js, romSource).
export function useGameVisual(consoleId, reference, source, title, width) {
    const background = useGameImage(consoleId, reference, "background", width, true, source);
    const screenshot = useGameImage(consoleId, reference, "screenshot", width, background === null, source);
    const logo = useGameImage(consoleId, reference, "logo", logoWidth(), true, source);
    const unsharp = background === null && screenshot === null;
    const cover = useGameImage(consoleId, reference, "cover", 512, unsharp, source);
    const icon = useGameImage(consoleId, reference, "icon", 512, unsharp && cover === null, source);
    const sharp = background || (background === null ? screenshot : null);
    const framed = cover || (cover === null ? icon : null);
    let visual = <div className="vis-bg" style={{ background: posterBackground(reference) }}><span className="wm">{title}</span></div>;

    if (sharp) {
        visual = <div className="vis-bg photo" style={{ backgroundImage: `url("${sharp}")` }}></div>;
    } else if (framed) {
        visual = <><div className="vis-bg blur" style={{ backgroundImage: `url("${framed}")` }}></div><div className="vis-panel" style={{ backgroundImage: `url("${framed}")` }}></div></>;
    }

    return { visual, logo };
}

// LE VISUEL D'UN JEU À DEUX PAS de celui affiché (le porteur, 2026-12-07, les transitions) : les images de sa fiche,
// chargées et décodées sans rien montrer, avec la même règle de repli — sa fiche arrive entière quand on y défile. Plus loin,
// elles entrent dans le cache du navigateur (`#1088`).
export function GamePreload({ consoleId, rom, width }) {
    useGameVisual(consoleId, rom.reference, romSource(rom), "", width);

    return null;
}

// LE JEU QUE « BIBLIOTHÈQUE » OUVRIRA, dès l'écran de sa console (`#1088`) : la liste de ses jeux quand on s'y arrête, puis les images de celui
// qu'on y regardait, le premier sinon, au rang d'une page voisine. Les jeux d'ici : ceux d'un serveur fédéré se lisent en ouvrant sa bibliothèque.
export function LibraryPreload({ consoleId }) {
    const { loadHere, shownHere } = useData();
    const [game, setGame] = useState(null);

    useEffect(() => {
        let cancelled = false;
        takeTurn(FURTHER, async () => {
            const games = cancelled ? [] : groupGames(shownHere(await loadHere(consoleId)).filter((rom) => !fromResource(rom)));

            if (!cancelled) {
                setGame(games[Math.max(0, gameIndexOf(games, recalledGame(consoleId)))] || null);
            }
        });

        return () => {
            cancelled = true;
        };
    }, [consoleId, loadHere, shownHere]);

    return game && <Rank.Provider value={BESIDE}><GamePreload consoleId={consoleId} rom={game.discs[0]} width={sheetWidth()} /></Rank.Provider>;
}

// LE LOGO D'UN JEU SUR SA FICHE — sa place et ses bornes, définies ici une fois : en
// portrait, en tête du bloc (au-dessus du texte) ; en paysage, à droite, centré dans la
// hauteur libre. Bornes (styles/launcher.css, `.slogo`) : 60 % de la largeur et 20 % de
// la hauteur en portrait, 35 % de la largeur et la hauteur libre en paysage, les
// proportions gardées.
export default function HeroArt({ url, portrait }) {
    if (!url) {
        return null;
    }

    return (
        <div className={`slogo d-flex flex-column ${portrait ? "order-first align-items-start" : "flex-grow-1 align-items-end justify-content-center"}`}>
            <img className="flogo" src={url} alt="" />
        </div>
    );
}

// LA JAQUETTE D'UN JEU EN TÊTE D'UNE LIGNE (les jeux d'une console dans les Réglages, la liste de la recherche) : sa
// jaquette, sinon sa place, un disque dedans : les titres restent alignés. `game` : sa source (libs/api.js, romSource).
export function GameCover({ consoleId, reference, game }) {
    return <Cover image={useGameImage(consoleId, reference, "cover", 256, true, game)} />;
}

// LA POCHETTE D'UN JEU DONT ON N'A QUE LA RÉFÉRENCE, telle que son serveur l'écrit : une sauvegarde, une partie d'hier (`#1086` ; le porteur,
// 2026-12-30 : « La liste des jeux ici n'ont pas de pochette »). Ici, le kernel cherche le jeu dans la bibliothèque puis sur chaque disque ; chez un
// serveur fédéré (`server`, son identifiant), là-bas. Un jeu parti, une console Remote Play (« rp-ps5 », « PS5 » dans les parties d'avant), le disque
// de la Xbox : sa place, un disque dedans.
export function KnownGameCover({ consoleId, reference, server = null }) {
    const known = /^(rp-|PS[45]$)/.test(consoleId) ? null : reference || null;

    return <GameCover consoleId={consoleId} reference={known && server != null ? federatedId(server, known) : known} game={romSource({ peer: server })} />;
}

export const Cover = ({ image }) => (image ? <img className="gf-cover" src={image} alt="" /> : <span className="gf-cover gf-cover-none" aria-hidden="true"><i className="bi bi-disc"></i></span>);
