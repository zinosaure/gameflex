import { Ruleset } from "../ui/Forms.jsx";
import { serverName } from "./format.js";

// UN CODE DE TRICHE SUR UNE LIGNE, BORNÉ (`#884`) : ses parties, une par ligne dans le champ, jointes par « + » comme dans
// les .cht de RetroArch — aucun cœur ne coupe sur un retour à la ligne —, 255 octets au plus (snes9x le copie dans un
// tampon de 256). Le serveur et le téléphone font de même (cheats.Code) : la page montre le code tel qu'il est appliqué.
// Le panneau des codes de la partie (screens/play/menu/Cheats.jsx) et la page d'un jeu des Réglages (`#902`,
// admin/consoles/games/Cheats.jsx) s'en servent tous deux.
export const CHEAT_MAX = 255;
export const cheatCode = (raw) => String(raw || "").split(/[\r\n]+/).map((part) => part.trim()).filter(Boolean).join("+");
export const cheatRules = (t, field) => ({ [field]: (values) => (new TextEncoder().encode(cheatCode(values[field])).length > CHEAT_MAX
    ? Ruleset.isInvalid(t("play.cheats.tooLong", { max: CHEAT_MAX })) : null) });

// LE FICHIER DES CODES D'UN SERVEUR FÉDÉRÉ, téléchargés de chez lui (`server-<id>.txt`, l'identifiant de mon registre ;
// le porteur, 2026-12-09 : « télécharger depuis (nom de la fédération) »).
const SERVER_FILE = /^server-(\d+)\.txt$/i;
export const cheatServerFile = (id) => `server-${id}.txt`;

// D'OÙ VIENT UN CODE QUI N'EST PAS DU COMPTE : la base de libretro, un serveur fédéré (son nom dans `servers`, la liste de
// mes serveurs ; sans elle — le serveur d'une partie fédérée a son propre registre —, « un serveur fédéré »), ou le compte
// qui l'a ajouté (son fichier, `<compte>.txt`, « @ » devant pour un compte nommé « libretro » ou « server-<n> »).
export const cheatOrigin = (origin, t, servers = null) => {
    const name = String(origin || "");
    const server = SERVER_FILE.exec(name);

    if (name === "libretro.txt") {
        return t("play.cheats.fromLibretro");
    }
    if (server) {
        return servers ? t("play.cheats.fromServer", { name: serverName(servers, server[1], t) }) : t("play.cheats.fromAServer");
    }

    return name.replace(/^@/, "").replace(/\.txt$/, "");
};
