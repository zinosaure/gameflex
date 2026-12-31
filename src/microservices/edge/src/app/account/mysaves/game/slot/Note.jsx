// Route : /account/mysaves/copy-local/…/slot/<n>/note et …/game/<jeu>/note : LA NOTE D'UN BACKUP, écrite ou corrigée ;
// vidée, elle part. Le formulaire de Skeleton (Form.Longtext), son bouton au repos tant que rien n'a changé
// (`isReplaced`) ; enregistrée, retour au backup. Ailleurs que dans les backups, la page n'existe pas.
import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { useParams } from "react-router-dom";
import { ButtonSection, saveState, useFormReply } from "../../../../bricks/ButtonSection.jsx";
import { Loading } from "../../../../bricks/Loading.jsx";
import { Rows } from "../../../../bricks/Rows.jsx";
import { Section } from "../../../../bricks/Section.jsx";
import { TextRow } from "../../../../bricks/TextRow.jsx";
import { writeSaveNote } from "../../../../libs/api.js";
import { slotName } from "../../../../screens/library/GameSettings.jsx";
import { Form, FormButton } from "../../../../ui/Forms.jsx";
import SettingsPage, { NotFound, openPath, useSettingsNavigation } from "../../../../settings/SettingsPage.jsx";
import { cardGame, gameNoteItem, isBackups, NOTE_MAX, noteKey, SAVES_GUIDES, slotNoteItem, streamexName, useBackupNotes, useConsoleGames, useConsoleName, useGameTitle, useIsRetro,
    usePlace } from "../../../MySaves.jsx";
import { toast } from "../../../../shell/Toasts.jsx";

export default function Note() {
    const { t } = useTranslation();
    const { consoleId, reference, slot, gameId } = useParams();
    const place = usePlace();
    const { back } = useSettingsNavigation();
    const notes = useBackupNotes(place.where);
    const consoleName = useConsoleName()(consoleId);
    const [draft, setDraft] = useState(null);
    const [pending, setPending] = useState(false);
    const reply = useFormReply(draft);
    const streamex = gameId !== undefined;
    const retro = useIsRetro()(consoleId);
    const item = streamex ? gameNoteItem(consoleId, gameId) : slotNoteItem(consoleId, reference, slot);
    const found = useGameTitle(consoleId, streamex ? null : reference, streamex ? null : place.where);
    const [games] = useConsoleGames(consoleId, streamex ? place.where : null);
    const savedGame = streamex ? (games || []).find((game) => game.id === gameId) : null;
    const consolePath = `${place.base}/console/${encodeURIComponent(consoleId)}`;
    const gamePath = `${place.base}/game/${encodeURIComponent(consoleId)}/${encodeURIComponent(reference)}`;
    // Celle d'une sauvegarde sans page : sa ligne ouverte — dans sa console, ou, la carte mémoire d'un jeu du rétro, sur la page de ce jeu.
    const cardPath = retro && savedGame ? `${place.base}/game/${encodeURIComponent(consoleId)}/${encodeURIComponent(cardGame(savedGame))}` : null;
    const parent = streamex ? openPath(cardPath || consolePath, gameId) : `${gamePath}/slot/${slot}`;
    const name = savedGame ? streamexName(savedGame, t) : gameId;
    // Les niveaux au-dessus, nommés même par un lien direct : la console et le jeu (son titre, sinon son identifiant), ou
    // le jeu et l'emplacement.
    const levels = { ...place.levels, [consolePath]: consoleName, ...(streamex ? { [cardPath || parent]: name, ...(cardPath ? { [parent]: t("gear.cardLabel") } : {}) }
        : { [gamePath]: found?.title, [parent]: slotName(Number(slot), t) }) };
    const saved = notes?.[noteKey(item)]?.note || "";
    const value = draft ?? saved;
    const isReplaced = value.trim() !== saved;

    const save = async () => {
        reply.clear();
        setPending(true);
        const answer = await writeSaveNote(item, value);
        setPending(false);

        if (answer.ok) {
            toast(t(value.trim() ? "saves.noteSaved" : "saves.noteRemoved"), "success");
            back(parent);
        } else {
            reply.failed(answer.status === 404 ? t("saves.noteNoBackup") : answer.errorMessage || t("settings.saveFailed"));
        }
    };

    const body = !isBackups(place.where) ? <NotFound /> : notes === null ? <Section><Loading /></Section> : (
        <Form props={{
            onSubmit: (event) => {
                event.preventDefault();

                if (isReplaced && !pending) {
                    save();
                }
            }
        }}>
            <Section title={t("saves.noteTitle")} help={t("saves.notePageHelp")} sense="modify">
                <Rows>
                    <TextRow id="sv-note" kind="longtext" label={t("saves.note")} help={t("saves.noteFieldHelp")} value={value}
                        onChange={(next) => setDraft(String(next || "").slice(0, NOTE_MAX))} props={{ maxLength: NOTE_MAX, rows: 5, disabled: pending }} />
                </Rows>
            </Section>
            <ButtonSection state={saveState(t, { changed: isReplaced, pending })} reply={reply.view}>
                <FormButton id="sv-note-save" label={t("settings.save")} isReplaced={isReplaced} pending={pending} />
            </ButtonSection>
        </Form>
    );

    return (
        <SettingsPage title={t(saved ? "saves.noteEdit" : "saves.noteWrite")} parent={parent} levels={levels} guides={SAVES_GUIDES}>{body}</SettingsPage>
    );
}
