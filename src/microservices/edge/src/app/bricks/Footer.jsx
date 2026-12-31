import React from "react";
import { useTranslation } from "react-i18next";
import { brandName } from "../libs/capabilities.js";
import { COFFEE_URL, EXTERNAL, REPOSITORY_URL } from "../libs/links.js";

// La version de cette construction (le fichier VERSION ; webpack.config.js).
const VERSION = process.env.GAMEFLEX_VERSION;

// LE PIED DE PAGE (le porteur, 2026-11-14 : « dans le footer, tu mets gameflex, le lien GitHub et le lien
// Buymeacoffee ») : « GameFlex (version) · GitHub · Buy me a coffee », en petit ; deux liens de texte, hors de
// l'application, à la croix comme tout lien. LA VERSION, celle du fichier VERSION ; LE NOM, celui de la marque
// (`brandName`, #951) — les pages de la machine donnent le leur (`edition`), que leur console connaît. Il est au bout de
// chaque page (settings/SettingsPage.jsx) et de l'accueil d'un appareil (setup/Shared.jsx).
export function Footer({ edition = undefined }) {
    const { t } = useTranslation();
    const name = brandName(edition);

    return (
        <p className="gf-footer">
            {VERSION ? `${name} (${VERSION})` : name} · <a href={REPOSITORY_URL} {...EXTERNAL} data-nav data-key="s-footer-github">{t("settings.footerGithub")}</a>
            {" · "}<a href={COFFEE_URL} {...EXTERNAL} data-nav data-key="s-footer-coffee">{t("settings.footerCoffee")}</a>
        </p>
    );
}
