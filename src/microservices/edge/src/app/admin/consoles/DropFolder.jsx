import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { FieldButton } from "../../bricks/FieldButton.jsx";
import { InfoRow } from "../../bricks/InfoRow.jsx";
import { Loading } from "../../bricks/Loading.jsx";
import { Rows } from "../../bricks/Rows.jsx";
import { Section } from "../../bricks/Section.jsx";
import { fetchLibraryFolders } from "../../libs/api.js";
import { copyTextToClipboard } from "../../libs/share-link.js";
import { toast } from "../../shell/Toasts.jsx";

// OÙ POSER UN FICHIER (chantier 111, `#1038`) : le dossier d'une section de la bibliothèque (`roms`, `bios`), ou celui d'une console
// dedans (`entry`), tel que la machine de ce serveur le voit, et le bouton qui le copie, dessous, sur toute sa largeur. Ce qu'on y pose apparaît de lui-même (le
// kernel, dropped_files.go). Une boutique (Steam) n'en a pas.
export function DropFolder({ section, entry = null, title, help, accepts }) {
    const { t } = useTranslation();
    const [folder, setFolder] = useState(undefined);

    useEffect(() => {
        let cancelled = false;
        fetchLibraryFolders().then((answer) => !cancelled && setFolder((answer.ok && answer.data?.[section]) || section));

        return () => {
            cancelled = true;
        };
    }, [section]);

    if (entry?.store) {
        return null;
    }
    const path = entry ? `${folder}/${entry.id}` : folder;
    const copy = async () => {
        const copied = await copyTextToClipboard(path);
        toast(t(copied ? "settings.copied" : "settings.copyFailed"), copied ? "success" : "danger");
    };

    return (
        <Section title={title} help={help} sense="info">
            {folder === undefined ? <Loading /> : (
                <Rows>
                    {/* En texte, pas dans un champ : sur un téléphone, le champ couperait la fin, le nom de la console. */}
                    <InfoRow label={t("facts.folder")} value={path} help={accepts} />
                    <div className="gf-gestures"><FieldButton id="ag-copy" label={t("addGame.copy")} onClick={copy} /></div>
                </Rows>
            )}
        </Section>
    );
}
