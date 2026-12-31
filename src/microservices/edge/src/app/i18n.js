import i18n from "i18next";
import { initReactI18next } from "react-i18next";
// LES TEXTES D'EDGE, et ceux de la webapp que lit son code rapatrié (le moteur de la page de jeu, la manette à
// l'écran, les erreurs de connexion, les étapes de lancement) : versés ici au chantier 56 — l'espace `webapp` qu'ils
// formaient, lu seulement quand edge n'avait pas la clé, n'existe plus.
import fr from "./locales/fr.json";
import en from "./locales/en.json";

// La langue de la page : `?lang=fr|en`, sinon celle choisie dans les réglages (gardée
// dans CE navigateur, rien n'est écrit sur le serveur), sinon celle du navigateur.
const LANGUAGE_KEY = "gameflex-edge-language";

const initialLanguage = () => {
    const forced = new URLSearchParams(location.search).get("lang");

    if (forced === "fr" || forced === "en") {
        return forced;
    }

    try {
        const saved = localStorage.getItem(LANGUAGE_KEY);

        if (saved === "fr" || saved === "en") {
            return saved;
        }
    } catch {
        // Sans stockage, la langue du navigateur.
    }

    return (navigator.language || "fr").toLowerCase().startsWith("fr") ? "fr" : "en";
};

// LES ESPACES DU FRANÇAIS QUI NE SE COUPENT PAS (`#1051`) : devant « : », « ; », « ? », « ! », « % » et un guillemet fermant, après un
// guillemet ouvrant et « n° ». fr.json s'écrit avec des espaces ordinaires ; celles-là se lient ici, une fois pour toutes : sur
// un téléphone, des lignes commençaient par un deux-points.
const tied = (text) => text.replace(/ (?=[:;?!%»])/g, "\u00a0").replace(/(«|n°) /g, "$1\u00a0");
// Le chevron d'un chemin (« Mon compte › Fédération ») reste avec ce qui le précède, dans les deux langues.
const chained = (text) => text.replace(/ ›/g, "\u00a0›");
// UN COMPTE S'ÉCRIT DANS LA LANGUE DE LA PAGE (`#1055`) : « 23 052 jeux », « 23,052 games ». Les textes gardent `{{count}}`.
const grouped = (text) => text.replace(/\{\{count\}\}/g, "{{count, number}}");
const written = (texts, change) => JSON.parse(JSON.stringify(texts), (_, value) => (typeof value === "string" ? change(value) : value));

// UNE CLÉ ABSENTE DES DEUX LANGUES, au serveur de développement : dite dans la console, avec son nom — les clés
// calculées (un gabarit, `play.${mode}`) échappent à l'audit statique (tools/audit/i18n.js), et à l'écran une clé absente
// s'affiche telle quelle. La construction de production n'en dit rien.
const reportMissing = process.env.NODE_ENV !== "production";

i18n.use(initReactI18next).init({
    resources: { fr: { translation: written(fr, (text) => grouped(chained(tied(text)))) }, en: { translation: written(en, (text) => grouped(chained(text))) } },
    lng: initialLanguage(),
    fallbackLng: "en",
    interpolation: { escapeValue: false },
    saveMissing: reportMissing,
    missingKeyHandler: (languages, namespace, key) => console.warn(`[i18n] clé absente : ${key}`),
});

document.documentElement.lang = i18n.language;

export const setLanguage = (language) => {
    i18n.changeLanguage(language);
    document.documentElement.lang = language;

    try {
        localStorage.setItem(LANGUAGE_KEY, language);
    } catch {
        // Sans stockage, le choix ne vaut que pour cette page.
    }
};

export default i18n;
