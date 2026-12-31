// Route : /admin/add-game — AJOUTER UN JEU (chantier 111, `#1038`), la deuxième étape d'un serveur neuf (screens/library/Start.jsx) :
// le dossier des jeux de ce serveur ; ceux qui sont déjà rangés ailleurs, sur un disque, un partage ou un autre serveur ; puis le
// dossier de chaque console. Une console s'ouvre sur ses jeux, d'où l'on en copie aussi d'un disque ou d'un serveur jumelé.
//
// SUR GAMEFLEX OS, CE QUI EST AILLEURS VIENT D'ABORD (`#1054`) : son dossier est sur la clé dont la machine démarre, et rien n'y copie
// un fichier.
import React from "react";
import { useTranslation } from "react-i18next";
import NavRow from "../bricks/NavRow.jsx";
import { Rows } from "../bricks/Rows.jsx";
import { Section } from "../bricks/Section.jsx";
import { useData } from "../libs/data.jsx";
import { fact } from "../libs/format.js";
import SettingsPage, { useSettingsNavigation } from "../settings/SettingsPage.jsx";
import { ConsoleList } from "./Consoles.jsx";
import { GamesFolder, gamesPath } from "./consoles/Games.jsx";
import { useDiskText } from "./Extension.jsx";

function KeptElsewhere() {
    const { t } = useTranslation();
    const diskText = useDiskText();
    const { open } = useSettingsNavigation();

    return (
        <Section title={t("addGame.elsewhereTitle")} help={t("addGame.elsewhereHelp")} sense="modify">
            <Rows>
                <NavRow id="ag-disks" label={t("resources.internalTitle")} help={diskText("intro")}
                    onOpen={() => open("/admin/extension/disks", "ag-disks")} />
                <NavRow id="ag-external" label={t("resources.external.title")} help={t("resources.external.intro")}
                    onOpen={() => open("/admin/extension/external", "ag-external")} />
                <NavRow id="ag-federation" label={t("settings.items.fedPairingCode.label")} help={t("settings.items.fedPairingCode.help")}
                    onOpen={() => open("/admin/pairing-code", "ag-federation")} />
                <NavRow id="ag-account" label={t("settings.items.pairingCode.label")} help={t("settings.items.pairingCode.help")}
                    onOpen={() => open("/account/pairing-code", "ag-account")} />
            </Rows>
        </Section>
    );
}

export default function AddGame() {
    const { t } = useTranslation();
    const { capabilities, countOf } = useData();
    const { open } = useSettingsNavigation();
    const onOS = capabilities?.edition === "OS";

    return (
        <SettingsPage title={t("addGame.title")} guides={[["library", "1-add-your-games"], ["consoles"]]}>
            {onOS && <KeptElsewhere />}
            <GamesFolder />
            {!onOS && <KeptElsewhere />}
            <ConsoleList countOf={countOf} help={t("addGame.consolesHelp")} keep={(entry) => !entry.store} factsOf={(entry) => fact(t("facts.folder"), entry.id)}
                onOpen={(entry, rowId) => open(gamesPath(entry.id), rowId)} />
        </SettingsPage>
    );
}
