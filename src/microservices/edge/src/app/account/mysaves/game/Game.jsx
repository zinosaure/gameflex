// Route : /account/mysaves/<source>/game/<console>/<jeu> : UN JEU DU RÉTRO — ce qu'il sauvegarde lui-même, sa carte mémoire (`#1012`), dont la
// ligne s'ouvre sur ses gestes (GameSaveRow, comme un jeu d'une console récente), puis ses emplacements, en images.
import React from "react";
import { useTranslation } from "react-i18next";
import { useLocation, useParams } from "react-router-dom";
import { DangerSection } from "../../../bricks/DangerSection.jsx";
import { Loading } from "../../../bricks/Loading.jsx";
import NavRow from "../../../bricks/NavRow.jsx";
import { Rows } from "../../../bricks/Rows.jsx";
import { Section } from "../../../bricks/Section.jsx";
import { deleteGameSaves, deleteStreamexSave } from "../../../libs/api.js";
import { counted } from "../../../libs/format.js";
import SettingsPage, { NotFound, useOpenRow, useSettingsNavigation } from "../../../settings/SettingsPage.jsx";
import { cardGame, GameSaveRow, PlaceBody, SaveGameSlots, SAVES_GUIDES, useBackupNotes, useConsoleGames, useConsoleName, useGameSlots, useGameTitle, usePlace } from "../../MySaves.jsx";
import { toast } from "../../../shell/Toasts.jsx";

export default function Game() {
    const { t } = useTranslation();
    const { consoleId, reference } = useParams();
    const place = usePlace();
    const { back, open } = useSettingsNavigation();
    const { row } = useOpenRow();
    const { pathname } = useLocation();
    const found = useGameTitle(consoleId, reference, place.where);
    const [slots] = useGameSlots(consoleId, reference, place.where);
    const [saved, refresh] = useConsoleGames(consoleId, place.where);
    const cards = (saved || []).filter((save) => cardGame(save) === reference);
    const notes = useBackupNotes(place.where);
    const consoleName = useConsoleName()(consoleId);
    const parent = `${place.base}/console/${encodeURIComponent(consoleId)}`;
    const body = found === undefined || saved === null ? <Section><Loading /></Section> : found === null ? <NotFound /> : (
        <>
            {cards.length > 0 && (
                <Section title={t("saves.ownTitle")} help={t("saves.ownHelp")} sense="info">
                    <Rows>
                        {cards.map((card) => <GameSaveRow key={card.id} consoleId={consoleId} place={place} save={card} notes={notes} label={t("gear.cardLabel")} onDone={refresh}
                            {...row(card.id)} />)}
                    </Rows>
                </Section>
            )}
            {(slots === null || slots.length > 0) && (
                <Section title={t("saves.slotsTitle")} help={t("saves.slotsHelp")} sense="info">
                    <SaveGameSlots consoleId={consoleId} reference={reference} title={found.title} where={place.where} slots={slots} />
                </Section>
            )}
            {(slots || []).length > 1 && (
                <Section title={t("more")} help={t("saves.gameMoreHelp")} sense="modify">
                    <Rows>
                        <NavRow id="sv-all" label={t("saves.wholeGame")} value={counted(t, "slots", slots.length)} onOpen={() => open(`${pathname}/all`, "sv-all", { title: found.title })} />
                    </Rows>
                </Section>
            )}
            {/* TOUTES SES SAUVEGARDES D'UN GESTE (la ligne de la liste ne porte plus de geste) — ici ou dans une
                copie ; jamais chez un serveur fédéré. Fait, la page n'a plus rien à montrer : retour à la liste. */}
            {place.where?.kind !== "peer" && (
                <DangerSection id="sv-del-game" help={t("saves.deleteGameHelp")} label={t("saves.deleteGame")} question={t("saves.deleteGameConfirm", { title: found.title })}
                    onConfirm={async () => {
                        const answers = [];
                        for (const card of cards) {
                            answers.push(await deleteStreamexSave(consoleId, card.id, place.where.source));
                        }
                        // Une partie en cours tient la carte mémoire : ses emplacements restent avec elle.
                        const refused = answers.find((answer) => !answer.ok) || null;
                        const answer = refused || await deleteGameSaves(consoleId, reference, place.where.source);

                        if (answer.ok) {
                            toast(t("saves.deleted"), "success");
                            back(parent);
                        } else {
                            toast(answer.status === 409 ? t("saves.gameRunning") : t("saves.deleteFailed"), "danger");
                        }
                    }} />
            )}
        </>
    );

    return (
        <SettingsPage title={found?.title || reference} parent={parent} levels={{ ...place.levels, [parent]: consoleName }} guides={SAVES_GUIDES}>
            <PlaceBody place={place}>{body}</PlaceBody>
        </SettingsPage>
    );
}
