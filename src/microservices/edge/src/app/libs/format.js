import i18n from "../i18n.js";

// UN LIBELLÉ ET CE QUI LE PRÉCISE, EN UNE LIGNE : « Mario : Nintendo 64 », « gameflex-dev : Gino », avec le deux-points
// de la langue (`colon`, espacé en français) et jamais un tiret long (CODE_CONVENTIONS.md, règle 11 des textes). Sans
// précision, le libellé seul.
export const labelled = (label, detail) => (detail || detail === 0 ? `${label}${i18n.t("colon")}${detail}` : label);

// UN NOMBRE ET DES OCTETS DANS LA LANGUE DE LA PAGE (`#1042` ; le porteur, 2026-12-28 : « Le Mo est mieux que Mb pour le français en
// effet ») : « 176,3 Mo », « 176.3 MB ». L'unité est un texte (`bytes`), la virgule celle de la langue. Aucune page n'écrit la
// sienne.
export const localeOf = (language) => (language === "fr" ? "fr-FR" : "en-GB");
const decimal = (value, digits, least = digits) => value.toLocaleString(localeOf(i18n.language), { minimumFractionDigits: least, maximumFractionDigits: digits });
const sized = (value, unit, digits, least = digits) => `${decimal(value, digits, least)}\u00a0${i18n.t(`bytes.${unit}`)}`;
export const MEGABYTE = 1024 ** 2;
const GIGABYTE = 1024 ** 3;

// La taille d'un jeu, d'un dossier, de ce qui est reçu : une décimale, l'unité la plus grande — rien quand on ne la connaît pas ;
// `sizeOrZero`, « 0 o » alors.
export function formatSize(bytes) {
    if (!bytes) {
        return "";
    }
    const units = ["B", "KB", "MB", "GB", "TB"];
    let value = bytes;
    let unit = 0;

    while (value >= 1024 && unit < units.length - 1) {
        value /= 1024;
        unit++;
    }

    return sized(value, units[unit], unit === 0 ? 0 : 1);
}
export const sizeOrZero = (bytes) => formatSize(bytes) || sized(0, "B", 0);

// Une mémoire, ou ce qui change chaque seconde (les statistiques d'une partie, un déballage) : des Mo entiers sous le gigaoctet,
// des Go au-dessus. Le débit d'un disque, toujours en Mo.
export const formatMemory = (bytes, digits = 1) => (bytes >= GIGABYTE ? sized(bytes / GIGABYTE, "GB", digits) : sized(bytes / MEGABYTE, "MB", 0));
export const formatDiskRate = (bytes) => `${sized(bytes / MEGABYTE, "MB", bytes < 10 * MEGABYTE ? 1 : 0)}/s`;

// LA PLACE D'UN DISQUE (« 86,0 Go libres sur 469,0 Go »), la même phrase partout ; null quand elle ne se lit pas.
export const spaceText = (t, space) => (space?.totalBytes ? t("setup.spaceValue", { free: sizeOrZero(space.freeBytes), total: formatSize(space.totalBytes) }) : null);

// LA TAILLE D'UN ÉMULATEUR OU D'UN BIOS, TOUJOURS EN Mo (le porteur, 2026-11-13 : une ligne dit « installé ou non ·
// version · taille en MB ») : un BIOS de 512 Kio est « 0,5 Mo », une clé « 0,01 Mo » ; trois chiffres au plus.
export function formatMegabytes(bytes) {
    if (!bytes) {
        return "";
    }
    const value = bytes / MEGABYTE;

    return sized(Math.max(value, 0.01), "MB", value >= 100 ? 0 : value >= 1 ? 1 : 2, 0);
}

// UN DÉBIT EN Mbps, DEUX DÉCIMALES (le porteur, 2026-11-25 : « le mieux c'est de commencer par mb. Au lieu qu'il affiche
// 15100 KB, c'est mieux d'avoir 15.10 MB ») : 15100 kbps s'écrivent « 15,10 Mbps ». Une latence en millisecondes
// entières. Un chiffre absent (NaN, undefined compris) est un tiret. Les statistiques d'une partie (Stats.jsx) et la
// mesure du réseau (#843) les écrivent pareil.
const finiteNumber = (value) => (typeof value === "number" && Number.isFinite(value) ? value : null);
export const formatRate = (kbps) => (finiteNumber(kbps) != null ? `${decimal(kbps / 1000, 2)} Mbps` : "—");
export const formatLatency = (ms) => (finiteNumber(ms) != null ? `${Math.round(ms)} ms` : "—");

// Les statuts d'un jeu (chantier 30) : le serveur les calcule, `rom.status.status`.
export const GAME_STATUSES = ["playable", "patched", "glitches", "crashes", "unplayable", "untested"];
// La couleur Bootstrap de chaque statut (son badge, son filtre).
export const STATUS_VARIANT = { playable: "success", patched: "info", glitches: "primary", crashes: "warning", unplayable: "danger", untested: "secondary" };
export const statusOf = (rom) => rom?.status?.status || "";
// L'IDENTIFIANT D'UN JEU, JAMAIS SA RÉFÉRENCE : un jeu sans identifiant de disque (un jeu PC, un jeu rétro) range sa fiche
// et son correctif sous sa référence, un UUID qui n'apprend rien (le porteur, 2026-12-09 : « le masquer, garder que
// l'identifiant »). Rend l'identifiant, ou null.
export const gameIdOf = (value) => (value && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value) ? value : null);

// UNE INFORMATION D'UN SOUS-TITRE EN « CLÉ : VALEUR » (globals/subtitles.jsx) : la valeur seule à côté de sa clé ; rien
// quand elle est vide.
// UN COMPTE PORTE TOUJOURS SON UNITÉ (le porteur, 2026-11-23 : « il faut toujours une unité même si dans le key c'est déjà
// présent. Par exemple : no. of games: 999 games ») : « 999 jeux », « 2 consoles », « 30 fps » (le porteur, 2026-11-26 : « Ça doit être pareil partout. fps ») — `units.<unité>`
// des textes, au pluriel de la langue, l'unité telle qu'elle s'écrit (le porteur, 2026-11-25 : « Pour les unités tu peux
// les remettre en normal. Hormis les unités de calcul pour les octets et horaires » — la règle « Mets l'unité toujours en
// majuscule » du 2026-11-23 est retirée ; les octets et les heures ne passent pas par ici) ; rien quand le compte est
// inconnu.
export const counted = (t, unit, count, values = {}) => (count === null || count === undefined || count === ""
    ? null : t(`units.${unit}`, { count: Number(count), ...values }));

// UNE DATE ET SON HEURE, dans la langue de la page (« 20 nov. 2026, 00:25 ») ; un tiret quand on ne la connaît pas — la
// même partout (Membres, Fédération, Mes sauvegardes).
// `missing` — ce qui s'écrit sans date : un tiret dans une valeur, rien dans une phrase. LE JOUR SEUL (`day`) et L'HEURE
// SEULE (`timeOf`, « 14:05 ») se lisent ici aussi : aucune page n'écrit sa propre date.
export const dateTime = (iso, language, missing = "—") => (iso ? new Date(iso).toLocaleString(localeOf(language), { dateStyle: "medium", timeStyle: "short" }) : missing);
export const day = (iso, language, missing = "—") => (iso ? new Date(iso).toLocaleDateString(localeOf(language), { dateStyle: "medium" }) : missing);
export const timeOf = (iso, language, missing = "") => (iso ? new Date(iso).toLocaleTimeString(localeOf(language), { hour: "2-digit", minute: "2-digit" }) : missing);
// LA VERSION D'UN ÉMULATEUR RÉTRO EST SA DATE (« 2026-12-30 ») : le jour où sa source l'a publié, écrit comme les autres ; tout autre numéro, tel quel.
export const publishedOn = (version, language) => (/^\d{4}-\d{2}-\d{2}$/.test(version || "") ? day(`${version}T00:00:00`, language) : version);
// LA DATE D'UNE CARTE (bricks/Cards.jsx), courte : son jour sans l'année en cours, et son heure ; ensemble, « 29 déc. à 22:58 ».
export const shortDay = (iso, language) => new Date(iso).toLocaleDateString(localeOf(language),
    { day: "numeric", month: "short", ...(new Date(iso).getFullYear() === new Date().getFullYear() ? {} : { year: "numeric" }) });
export const shortDate = (t, iso, language) => t("facts.dayAt", { day: shortDay(iso, language), time: timeOf(iso, language) });
// CE QU'ÉCRIT UN CALENDRIER (bricks/Calendar.jsx), dans la langue de la page : le nom d'un mois (« décembre 2026 »), les jours de
// la semaine, lundi d'abord, et une période (« 22-28 décembre 2026 », Intl la dit comme on l'écrit dans chaque langue).
export const monthName = (month, language, withYear = true) => new Date(`${month}-01T00:00:00`).toLocaleDateString(localeOf(language), { month: "long", ...(withYear ? { year: "numeric" } : {}) });
export const weekdayNames = (language) => Array.from({ length: 7 }, (_, index) => new Date(2024, 0, index + 1).toLocaleDateString(localeOf(language), { weekday: "short" }).replace(".", ""));
export const dayRange = (from, to, language) => new Intl.DateTimeFormat(localeOf(language), { dateStyle: "long" }).formatRange(new Date(`${from}T00:00:00`), new Date(`${to}T00:00:00`));
// UN JOUR ÉCRIT SANS HEURE (« 2024-02-29 », la sortie d'un jeu ; « 20261227 », celui d'un journal), dans la langue de la
// page (`#1022`) : lu comme un jour d'ici — `new Date("2024-02-29")` est minuit à Greenwich, la veille en Amérique. Une
// année seule reste une année.
export const writtenDay = (value, language) => {
    const [, year, month, date] = /^(\d{4})-?(\d{2})-?(\d{2})$/.exec(String(value || "")) || [];

    return year ? day(new Date(year, month - 1, date), language) : value;
};
// LE TEMPS DEPUIS UNE DATE, dans la langue de la page (« il y a 2 h », « 2 hr. ago ») : en secondes, minutes, heures,
// jours, mois ou années, l'unité la plus grande qui fait au moins un (« maintenant » à zéro) ; vide sans date.
const SINCE_UNITS = [["year", 31536000], ["month", 2592000], ["day", 86400], ["hour", 3600], ["minute", 60], ["second", 1]];
export const since = (iso, language, now = Date.now()) => {
    if (!iso) {
        return "";
    }
    const seconds = Math.max(0, (now - new Date(iso).getTime()) / 1000);
    const [unit, size] = SINCE_UNITS.find(([, length]) => seconds >= length) || ["second", 1];

    return new Intl.RelativeTimeFormat(localeOf(language), { numeric: "auto", style: "short" }).format(-Math.floor(seconds / size), unit);
};

// L'ÉLISION, « d' » devant une voyelle : le contexte de la clé d'un texte qui porte « de {{name}} » (`…_elided`, le même texte en anglais).
export const elided = (name) => (/^([aeiouàâäéèêëîïôöùûü]|y[^aeiou])/i.test(name || "") ? "elided" : undefined);

export const fact = (label, value) => (value === null || value === undefined || value === "" || value === false ? null : { label, value });

// Le nom d'un serveur fédéré, celui de sa ligne dans la Fédération (son nom, sinon son adresse).
// LE NOM D'UN SERVEUR FÉDÉRÉ, une fois : son nom, son adresse, sinon « Serveur n° … » (avec `t`) ou son numéro.
// `serverName` le cherche dans la liste ; `serverNamed` le lit sur le serveur déjà trouvé.
export const serverNamed = (server, id, t = null) => server?.hostname || server?.link || (t ? t("consoles.serverNamed", { id }) : String(id));
export const serverName = (servers, id, t = null) => {
    const server = (servers || []).find((entry) => String(entry.id) === String(id));

    return serverNamed(server, id, t);
};
// LE NOM DU SERVEUR SEUL, sans le compte qu'une entrée de ma liste FE porte dans le sien (libs/api.js `entryNamed`) : une
// phrase qui nomme aussi le compte ne le répète pas (« Vous jouez chez GameFlex - Staging avec votre compte « Claude » »).
export const serverOnly = (server) => server?.serverHostname || server?.name || server?.hostname || server?.link || "";

// D'OÙ VIENT UN JEU, LA SEULE FORME (le porteur, 2026-11-23 : « tout doit rester cohérent ») : le serveur fédéré, la
// ressource externe, le disque interne, sinon la bibliothèque — la ligne d'un jeu, sa fiche, son engrenage, ses
// sauvegardes, ses favoris.
export const originOf = (game, servers, t) => (game.peer != null ? serverName(servers, game.peer) : game.resource != null ? game.resourceName || t("catalog.resourceSource")
    : game.disk || t("games.source.library"));

// UNE DURÉE EN HH:MM:SS (le temps d'une partie, celui de toutes : « 123:04:05 » au-delà de cent heures).
export const clock = (seconds) => {
    const whole = Math.max(0, Math.floor(Number(seconds) || 0));

    return [Math.floor(whole / 3600), Math.floor(whole / 60) % 60, whole % 60].map((part) => String(part).padStart(2, "0")).join(":");
};

// UN TEMPS DE JEU D'UN COUP D'ŒIL (« 14 h 20 », « 38 min ») : une sauvegarde, une bande, un graphique ; quelques secondes ne sont
// pas « 0 min ». La liste des parties donne la seconde (clock).
export const playTime = (seconds) => {
    const minutes = Math.round(Math.max(0, Number(seconds) || 0) / 60);

    if (!minutes && Number(seconds) > 0) {
        return "< 1 min";
    }

    return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h${minutes % 60 ? ` ${String(minutes % 60).padStart(2, "0")}` : ""}`;
};

// LE TEMPS DEPUIS UN DÉBUT (une partie : son `startedAt`), en HH:MM:SS ; vide sans début.
export function formatDuration(startedAt, now = Date.now()) {
    if (!startedAt) {
        return "";
    }

    return clock((now - new Date(startedAt).getTime()) / 1000);
}

// POURQUOI LA FICHE D'UN JEU FÉDÉRÉ NE SE LIT PAS : notre jeton refusé (403), un jeu qu'il ne prête pas (404), ou le
// serveur injoignable. Une fois, pour le Catalogue et les Réglages des consoles.
export const sheetRefusalOf = (status, server, t) => (status === 403 ? t("gameAdmin.sheetDenied", { server })
    : status === 404 ? t("gameAdmin.sheetNotLent", { server }) : t("gameAdmin.sheetUnreachable", { server }));
