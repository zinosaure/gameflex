// Route : /settings/consoles/<console>/appearance/<fond> — un fond.
import React from "react";
import { useTranslation } from "react-i18next";
import { useParams } from "react-router-dom";
import { InfoRow } from "../../../bricks/InfoRow.jsx";
import { Loading } from "../../../bricks/Loading.jsx";
import NavRow from "../../../bricks/NavRow.jsx";
import { Rows } from "../../../bricks/Rows.jsx";
import { Section } from "../../../bricks/Section.jsx";
import SettingsPage, { NotFound, useSettingsNavigation } from "../../SettingsPage.jsx";
import { appearancePath, SlotPreview, slotSearchPath, useAppearanceLevels, useBackgroundSlots } from "../../Consoles.jsx";

// /settings/consoles/<console>/appearance/<n> : UN EMPLACEMENT (le modèle 33) — l'image en grand, ses détails ;
// « Remplacer cette image » (la recherche), ou « Choisir une image » s'il est vide, comme une image d'un jeu (le porteur,
// 2026-12-06). Pas de « Supprimer » ni de section « Danger » : une image ne se supprime pas seule, elle se remplace (le
// porteur, 2026-11-14). Hors de 1 à 8, la page n'existe pas.
export default function Slot() {
    const { t } = useTranslation();
    const { consoleId, slot: slotParam } = useParams();
    const { open } = useSettingsNavigation();
    const read = useBackgroundSlots(consoleId);
    const slot = Number(slotParam);
    const valid = Number.isInteger(slot) && slot >= 1 && slot <= 8;
    const name = read?.slots.find((item) => item.slot === slot)?.name || "";
    const parent = appearancePath(consoleId);
    const levels = useAppearanceLevels(consoleId);

    return (
        <SettingsPage title={t("appearance.slot", { slot: slotParam })} parent={parent} levels={levels} guides={[["consoles"], ["library", "3-get-the-emulators"]]}>
            {!valid ? <NotFound /> : read === undefined ? <Section title={t("appearance.preview")} help={t("appearance.previewHelp")} sense="info"><Loading /></Section> : (
                <>
                    <Section title={t("appearance.preview")} help={t("appearance.previewHelp")} sense="info">
                        <SlotPreview consoleId={consoleId} name={name} server={read.server} />
                    </Section>
                    <Section title={t("details")} help={t("appearance.slotDetailsHelp")} sense="info">
                        <Rows>
                            <InfoRow icon="bi-collection" label={t("appearance.slotLabel")} value={t("appearance.slotOf", { slot })} />
                            {name && <InfoRow icon="bi-file-earmark-image" label={t("consoles.paramsFileLabel")} value={name} />}
                            {read.server && <InfoRow icon="bi-arrow-left-right" label={t("game.origin")} value={read.serverName} />}
                        </Rows>
                    </Section>
                    <Section title={t("more")} help={t("appearance.slotMoreHelp")} sense="modify">
                        <Rows>
                            <NavRow
                                id="ap-replace"
                                icon="bi-search"
                                label={t(name ? "appearance.replace" : "appearance.choose")}
                                help={t(name ? "appearance.replaceSlotHelp" : "appearance.chooseHelp")}
                                onOpen={() => open(slotSearchPath(consoleId, slot), "ap-replace")}
                            />
                        </Rows>
                    </Section>
                </>
            )}
        </SettingsPage>
    );
}
