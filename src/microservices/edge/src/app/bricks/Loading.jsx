import React from "react";
import { useTranslation } from "react-i18next";
import { PlaceholderRow } from "./PlaceholderRow.jsx";
import { Rows } from "./Rows.jsx";

// Une section qui se lit encore : ses lignes fantômes, la même forme partout. `rows` : combien.
export function Loading({ rows = 3, lead = null }) {
    const { t } = useTranslation();

    return (
        <div role="status" aria-label={t("settings.loading")}>
            <Rows>{Array.from({ length: rows }, (_, index) => <PlaceholderRow key={index} index={index} lead={lead} />)}</Rows>
        </div>
    );
}
