// Route : /settings/consoles/<console>/appearance/search — chercher un fond.
import React from "react";
import { useTranslation } from "react-i18next";
import { useParams, useSearchParams } from "react-router-dom";
import { Loading } from "../../../bricks/Loading.jsx";
import { Section } from "../../../bricks/Section.jsx";
import { searchConsoleBackgrounds, setConsoleBackground } from "../../../libs/api.js";
import SettingsPage, { NotFound, useSettingsNavigation } from "../../SettingsPage.jsx";
import { ImageSearch, imageOrigin } from "../../server/consoles/ImageSearch.jsx";
import { appearancePath, forgetSlots, SlotPreview, useAppearanceLevels, useBackgroundSlots } from "../../Consoles.jsx";

// /settings/consoles/<console>/appearance/search?slot=<n> : L'IMAGE D'UN EMPLACEMENT (le modèle 34, la recherche à la
// place de l'envoi) — « L'image actuelle » d'abord (le porteur, 2026-11-14 : « rajoute l'image de base en haut pour
// savoir quelle image on est en train de remplacer » ; un emplacement vide n'a rien à montrer) ; puis un titre de jeu de
// la console, ses images chez les fournisseurs ; une image choisie, la fenêtre, puis le serveur la récupère dans
// l'emplacement ; retour d'où l'on venait. Un emplacement vide se remplit de la même façon, comme une image d'un jeu
// (le porteur, 2026-12-06).
export default function SlotSearch() {
    const { t } = useTranslation();
    const { consoleId } = useParams();
    const [params] = useSearchParams();
    const { back } = useSettingsNavigation();
    const read = useBackgroundSlots(consoleId);
    const slot = Number(params.get("slot"));
    const valid = Number.isInteger(slot) && slot >= 1 && slot <= 8;
    const name = read?.slots.find((item) => item.slot === slot)?.name || "";
    const parent = `${appearancePath(consoleId)}/${slot}`;
    const levels = useAppearanceLevels(consoleId, slot);

    return (
        <SettingsPage
            title={t(name ? "appearance.replaceSlotTitle" : "appearance.chooseSlotTitle", { slot })}
            parent={parent}
            levels={levels}
            guides={[["consoles"], ["library", "3-get-the-emulators"]]}
        >
            {!valid ? <NotFound /> : read === undefined ? <Section title={t("appearance.searchTitle")} help={t("appearance.searchConsoleHelp")} sense="modify"><Loading /></Section> : (
                <>
                    {name && (
                        <Section title={t("appearance.current")} help={t("appearance.currentHelp")} sense="info">
                            <SlotPreview consoleId={consoleId} name={name} server={read.server} />
                        </Section>
                    )}
                    <Section title={t("appearance.searchTitle")} help={t("appearance.searchConsoleHelp")} sense="modify">
                        <ImageSearch fit="cover" search={(query) => searchConsoleBackgrounds(consoleId, query)}
                            confirmOf={(image) => ({
                                title: t(name ? "appearance.replaceSlotConfirmTitle" : "appearance.chooseSlotConfirmTitle", { slot }),
                                message: t(name ? "appearance.chosenConfirm" : "appearance.chosenSlotConfirm", { game: image.game, source: imageOrigin(image, t) }),
                                confirmLabel: t(name ? "appearance.replaceAction" : "appearance.setAction"),
                            })}
                            success={() => t("appearance.slotSet", { slot })}
                            onChoose={async (image) => {
                                const answer = await setConsoleBackground(consoleId, slot, image);

                                if (answer.ok) {
                                    forgetSlots(consoleId);
                                    back(parent);
                                }

                                return answer;
                            }} />
                    </Section>
                </>
            )}
        </SettingsPage>
    );
}
