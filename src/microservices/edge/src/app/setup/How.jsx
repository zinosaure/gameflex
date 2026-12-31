// Route : /setup/how — COMMENT ÇA MARCHE (le porteur, 2026-10-16 : « un message […] pour expliquer comment seront rangés les dossiers et sous-dossiers […] et
// comment va être la première installation ») : du texte, comme « Bon à savoir ». Ce qu'il dit, le code le fait : les dossiers, ensureLibraryTree
// (mobileapp/kernel/library_tree.go).
import React from "react";
import { useTranslation } from "react-i18next";
import { TextSection } from "../bricks/TextSection.jsx";
import { SetupPage } from "./Shared.jsx";

const TOPICS = ["layout", "first", "federation"];

export default function How() {
    const { t } = useTranslation();

    return (
        <SetupPage title={t("setup.how")} guides={[["library"], ["federation"]]}>
            <TextSection title={t("setup.goodToKnow")} icon="bi-info-circle" help={t("setup.howHelp")}
                items={TOPICS.map((key) => ({ key: `dc-how-${key}`, title: t(`setup.howTopics.${key}.title`), text: t(`setup.howTopics.${key}.text`) }))} />
        </SetupPage>
    );
}
