import React from "react";
import { useTranslation } from "react-i18next";
import { can, useData } from "../libs/data.jsx";
import { followLink, openExternal, REPOSITORY_URL } from "../libs/links.js";
import SettingsPage, { usePageText } from "./SettingsPage.jsx";
import { GuideSection } from "../bricks/GuideSection.jsx";
import NavRow from "../bricks/NavRow.jsx";
import { Rows } from "../bricks/Rows.jsx";
import { Section } from "../bricks/Section.jsx";

// La dernière version publiée, sur le dépôt public : `releases/latest/download/<fichier>` vise toujours son fichier, sous
// un nom sans version (tools/publish.sh).
const RELEASE_URL = `${REPOSITORY_URL}/releases/latest`;

// CE QUI SE TÉLÉCHARGE (le porteur, 2026-12-08, `#896` : « Dans téléchargement avoir aussi le téléchargement pour
// l'image : OS, AppImage et FE ») : un produit par section, ses fichiers en lignes. Pour chacun, deux faits, écrits ICI
// une fois :
//   - `staging` : un banc d'essai le sert sous /downloads/ (src/public/downloads/, ce que la dev construit) ;
//   - `published` : la publication l'envoie au dépôt public (tools/publish.sh : les deux APK, les deux AppImage et les
//     deux images de GameFlex OS — celles du FE, du Raspberry Pi et de GameFlex OS depuis la version d'après la
//     v0.23.0, qui ne les avait pas, `#913`).
// Un banc d'essai donne sa version d'essai ; sinon, la dernière version publiée ; sinon la ligne est grisée, « Pas encore
// publiée ».
// `checksum` : l'image a sa somme de contrôle à côté (`.sha256`), en ligne à elle.
const PRODUCTS = [
    { key: "android", files: [{ id: "apk", icon: "bi-android2", label: "apk", file: "gameflex.apk", staging: true, published: true }] },
    { key: "fe", files: [{ id: "fe", icon: "bi-tv", label: "apk", file: "gameflex-fe.apk", staging: true, published: true }] },
    { key: "appimage", files: [
        { id: "appimage-pc", icon: "bi-pc-display", label: "pc", file: "GameFlex-x86_64.AppImage", staging: true, published: true },
        { id: "appimage-pi", icon: "bi-cpu", label: "pi", file: "GameFlex-aarch64.AppImage", staging: true, published: true },
    ] },
    { key: "os", files: [
        { id: "os-pc", icon: "bi-pc-display", label: "pc", file: "gameflex-os-x86_64.img.xz", staging: true, published: true, checksum: true },
        { id: "os-pi", icon: "bi-cpu", label: "pi", file: "gameflex-os-arm64.img.xz", staging: true, published: true, checksum: true },
    ] },
];

// D'où vient un fichier ici : ce banc d'essai, la dernière version publiée, ou nulle part encore.
const sourceOf = (entry, staging) => (staging && entry.staging ? "staging" : entry.published ? "release" : null);

// Le téléchargement d'un fichier : celui de ce serveur se télécharge sur place, celui du dépôt public s'ouvre dans un
// autre onglet (dans l'application Android, le navigateur du téléphone : links.js, EXTERNAL).
const download = (file, source) => (source === "staging"
    ? followLink(`/downloads/${file}`, { download: file })
    : openExternal(`${RELEASE_URL}/download/${file}`));

// LES TÉLÉCHARGEMENTS (ex-« Application Android », chantier 53, P13) : l'application Android, GameFlex FE, l'application
// PC (AppImage) et GameFlex OS, puis le guide de l'application. Une ligne dit son fichier en sous-titre (il ne change
// pas), et d'où il vient en valeur.
export function DownloadPage() {
    const { t } = useTranslation();
    const page = usePageText("download");
    const { capabilities } = useData();
    const staging = can(capabilities, "staging");
    const VALUES = { staging: [t("download.staging"), "success"], release: [t("download.release"), "success"] };
    const row = (entry, checksum = false) => {
        const source = sourceOf(entry, staging);
        const file = checksum ? `${entry.file}.sha256` : entry.file;
        const [value, tone] = VALUES[source] || [t("download.unpublished"), "warning"];

        return (
            <NavRow key={checksum ? `${entry.id}-sum` : entry.id} id={`dl-${entry.id}${checksum ? "-sum" : ""}`} icon={checksum ? "bi-shield-check" : entry.icon}
                label={t(`download.${entry.label}${checksum ? "Checksum" : ""}`)} help={file} value={value} valueTone={tone}
                disabled={!source} opens={source === "staging" ? "download" : "link"} onOpen={() => download(file, source)} />
        );
    };

    return (
        <SettingsPage title={page.title}>
            {PRODUCTS.map((product) => (
                <Section key={product.key} title={t(`download.${product.key}`)} help={t(`download.${product.key}Help`)} sense="play">
                    <Rows>{product.files.flatMap((entry) => (entry.checksum ? [row(entry), row(entry, true)] : [row(entry)]))}</Rows>
                </Section>
            ))}
            {/* L'INSTALLATION, PAR SON GUIDE (le porteur, 2026-11-26 : « la section installation doit être […] guide ») : la
                doc de chaque produit la décrit, la page n'en répète plus les étapes (`#913`). */}
            <GuideSection guides={[["android", "install-the-app"], ["fe", "install-the-app"], ["appimage", "install-and-start"], ["os", "write-the-image"]]} />
        </SettingsPage>
    );
}
