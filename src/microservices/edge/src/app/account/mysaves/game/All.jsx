// Route : /account/mysaves/<source>/game/<console>/<jeu>/slot/<n> et …/all : UN emplacement, ou tous ceux du jeu
// (une ligne chacun : sa vignette, son temps de jeu et sa date ; seul, son image en grand et le titre du jeu, que le titre de la page ne dit pas), et leurs
// gestes ; un backup seul, sa note. Retiré, la page n'a plus rien à montrer : retour au jeu.
import React from "react";
import { useTranslation } from "react-i18next";
import { useParams } from "react-router-dom";
import { GameFacts } from "../../../bricks/GameFacts.jsx";
import { InfoRow } from "../../../bricks/InfoRow.jsx";
import { ItemRow } from "../../../bricks/ItemRow.jsx";
import { Loading } from "../../../bricks/Loading.jsx";
import { Rows } from "../../../bricks/Rows.jsx";
import { Section } from "../../../bricks/Section.jsx";
import { dateTime, fact, labelled, playTime } from "../../../libs/format.js";
import { useStateImage } from "../../../libs/images.js";
import { slotName, StateThumbnail } from "../../../screens/library/GameSettings.jsx";
import SettingsPage, { NotFound, useSettingsNavigation } from "../../../settings/SettingsPage.jsx";
import { isBackups, noteKey, NoteSection, PlaceBody, SaveActions, SAVES_GUIDES, slotNoteItem, useBackupNotes, useConsoleName, useGameSlots, useGameTitle, usePlace, useSaveSources,
    withNote } from "../../MySaves.jsx";

// Son image, en grand : ce qu'on avait sous les yeux en la faisant.
function SlotPicture({ at }) {
    const image = useStateImage(at);

    return image ? <img className="gf-picture" src={image} alt="" /> : null;
}

const playedOf = (slot) => (slot.playedSeconds > 0 ? playTime(slot.playedSeconds) : null);

export default function Slots() {
    const { t, i18n } = useTranslation();
    const { consoleId, reference, slot: slotParam } = useParams();
    const place = usePlace();
    const { self } = useSaveSources();
    const { back } = useSettingsNavigation();
    const found = useGameTitle(consoleId, reference, place.where);
    const [slots, refresh] = useGameSlots(consoleId, reference, place.where);
    const notes = useBackupNotes(place.where);
    const consoleName = useConsoleName()(consoleId);
    const parent = `${place.base}/game/${encodeURIComponent(consoleId)}/${encodeURIComponent(reference)}`;
    const title = found?.title || reference;
    const all = slotParam === undefined;
    const chosen = (slots || []).filter((entry) => all || String(entry.slot) === slotParam);
    const items = chosen.map((entry) => ({ consoleId, reference, slot: entry.slot, title, timestamp: entry.timestamp }));
    const label = all ? t("saves.wholeGame") : slotName(Number(slotParam), t);
    const noteOf = (slot) => notes?.[noteKey(slotNoteItem(consoleId, reference, slot))] || null;
    const pictureOf = (entry) => ({ consoleId, reference, slot: entry.slot, source: place.where.source, host: place.where.host, version: entry.timestamp });
    const backupNote = !all && isBackups(place.where) ? { path: `${parent}/slot/${slotParam}/note`, note: noteOf(slotParam) } : null;
    const body = slots === null || notes === null || found === undefined ? <Section><Loading /></Section> : !chosen.length ? <NotFound /> : (
        <>
            {/* UN EMPLACEMENT SEUL : SA FICHE (le porteur, 2026-11-23 : « il n'y a pas de fiche détails ») — son image en grand, puis ce qu'on en
                sait. Tous : une ligne chacun. */}
            {all ? (
                <Section title={t("saves.slotsTitle")} help={t("saves.chosenHelp")} sense="info">
                    <Rows>
                        {chosen.map((entry) => (
                            <ItemRow key={entry.slot} label={slotName(entry.slot, t)} lead={<StateThumbnail {...pictureOf(entry)} />}
                                help={withNote([playedOf(entry), fact(t("facts.date"), dateTime(entry.timestamp, i18n.language))], noteOf(entry.slot), t)} />
                        ))}
                    </Rows>
                </Section>
            ) : (
                <>
                    <SlotPicture at={pictureOf(chosen[0])} />
                    <Section title={t("details")} help={t("saves.detailsHelp")} sense="info">
                        <GameFacts complete={false} facts={{ console: consoleName, date: dateTime(chosen[0].timestamp, i18n.language) }}>
                            <InfoRow label={t("facts.game")} value={title} />
                            <InfoRow label={t("usage.time")} value={playedOf(chosen[0])} />
                        </GameFacts>
                    </Section>
                </>
            )}
            {backupNote && <NoteSection note={backupNote.note} />}
            <SaveActions id={all ? "sv-all" : `sv-${slotParam}`} where={place.where} peers={place.peers} selfName={self} label={labelled(title, label)} slots={items}
                canDelete={all ? place.where.kind === "copy" : place.where.kind !== "peer"} notePath={backupNote?.path} note={backupNote?.note} onDone={refresh} onRemoved={() => back(parent)}
                game={all ? null : { consoleId, reference }} />
        </>
    );

    return (
        <SettingsPage title={label} parent={parent} levels={{ ...place.levels, [`${place.base}/console/${encodeURIComponent(consoleId)}`]: consoleName, [parent]: found?.title }} guides={SAVES_GUIDES}>
            <PlaceBody place={place}>{body}</PlaceBody>
        </SettingsPage>
    );
}
