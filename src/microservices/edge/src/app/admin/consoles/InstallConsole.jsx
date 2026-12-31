import React from "react";
import { useTranslation } from "react-i18next";
import { CopyField } from "../../bricks/CopyField.jsx";
import { Rows } from "../../bricks/Rows.jsx";
import { Section } from "../../bricks/Section.jsx";

// UNE CONSOLE RÉCENTE QUI N'EST PAS SUR CE SERVEUR (`#1053`) : son image se télécharge à part, par une commande sur la machine du
// serveur (public/launch.sh, `consoles`). Le lancement d'un de ses jeux mène ici ; GameFlex la voit dès qu'elle est là.
export function InstallConsole({ entry }) {
    const { t } = useTranslation();

    return (
        <Section title={t("consoles.install.title")} help={t("consoles.install.help")} sense="modify">
            <Rows>
                <CopyField id="cs-install" label={t("serverUpdate.command")} help={t("consoles.install.commandHelp", { id: entry.id })} value={`./launch.sh consoles ${entry.id}`} />
            </Rows>
        </Section>
    );
}
