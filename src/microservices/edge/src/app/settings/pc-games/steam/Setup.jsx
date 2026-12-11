// Route : /settings/pc-games/steam/setup — la première configuration de Steam.
import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ButtonSection, useFormReply } from "../../../bricks/ButtonSection.jsx";
import { EmptyState } from "../../../bricks/EmptyState.jsx";
import { Loading } from "../../../bricks/Loading.jsx";
import { Rows } from "../../../bricks/Rows.jsx";
import { Section } from "../../../bricks/Section.jsx";
import { fetchSteamPlace, saveSteamPlace } from "../../../libs/api.js";
import { Form, FormButton } from "../../../ui/Forms.jsx";
import { PlaceChoice, PlaceSpace } from "../../consoles/InstallsPlaces.jsx";
import SettingsPage from "../../SettingsPage.jsx";
import { PC_GAMES, PC_STEAM } from "../../PcGames.jsx";
import { useSteamOpener } from "../Steam.jsx";

// LA PREMIÈRE CONFIGURATION DE STEAM (chantier 99). Le porteur, 2026-12-06 : « Pour Steam, ce serait le même concept de
// préinstall quand on lance la première configuration. Ça nous demande où on veut stocker les jeux, sur quel disque. »
// Un formulaire, comme la pré-installation d'un jeu PC : l'emplacement et la place qu'il y reste (InstallsPlaces.jsx),
// puis le bouton « Continuer » : il est gardé, et Steam s'ouvre pour qu'on s'y connecte. Réglages › PC › Steam le change
// ensuite, sans rien déplacer.
export default function Setup() {
    const { t } = useTranslation();
    const opener = useSteamOpener(PC_STEAM);
    const [place, setPlace] = useState(undefined);
    const [disk, setDisk] = useState(null);
    const [busy, setBusy] = useState(false);
    const reply = useFormReply(chosen);

    useEffect(() => {
        let cancelled = false;
        fetchSteamPlace().then((answer) => !cancelled && setPlace(answer.ok ? answer.data : null));

        return () => {
            cancelled = true;
        };
    }, []);

    const places = place?.places || [];
    const chosen = disk ?? place?.disk ?? "";

    const proceed = async (event) => {
        event.preventDefault();
        if (!place || !opener.steam || busy) {
            return;
        }
        reply.clear();
        setBusy(true);
        const answer = await saveSteamPlace(chosen);
        setBusy(false);

        if (!answer.ok) {
            reply.failed(answer.errorMessage || t("settings.actionFailed"));

            return;
        }
        opener.open();
    };

    return (
        <SettingsPage title={t("steam.setup")} parent={PC_STEAM} levels={{ [PC_GAMES]: t("settings.items.pcGames.label"), [PC_STEAM]: t("settings.items.steam.label") }}>
            <Form props={{ onSubmit: proceed }}>
                <Section title={t("steam.place")} help={t("steam.setupPlaceHelp")} sense="modify">
                    {place === undefined ? <Loading /> : !place ? <EmptyState icon="bi-hdd" text={t("settings.loadFailed")} /> : (
                        <Rows>
                            <PlaceChoice id="steam-setup-disk" places={places} value={chosen} onChange={setDisk} help={t("steam.setupDiskHelp")} />
                            <PlaceSpace places={places} value={chosen} />
                        </Rows>
                    )}
                </Section>
                {place && (
                    <ButtonSection state={busy ? t("submit.state.pending") : opener.steam ? t("submit.steamSetup.ready") : t("submit.steamSetup.unavailable")} reply={reply.view}>
                        <FormButton id="steam-setup-go" label={t("steam.setupGo")} isReplaced pending={busy} disabled={!opener.steam} />
                    </ButtonSection>
                )}
            </Form>
            {opener.screen}
        </SettingsPage>
    );
}
