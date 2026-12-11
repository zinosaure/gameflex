// Route : /settings/pc-games/installed — les jeux PC installés.
import React, { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Listing } from "../../bricks/Listing.jsx";
import NavRow from "../../bricks/NavRow.jsx";
import { PlaceholderRow } from "../../bricks/PlaceholderRow.jsx";
import { Section } from "../../bricks/Section.jsx";
import { fetchInstalls } from "../../libs/api.js";
import { formatSize } from "../../libs/format.js";
import { GameCover } from "../../screens/library/HeroArt.jsx";
import { toast } from "../../shell/Shell.jsx";
import { gameSettingsPath } from "../consoles/Games.jsx";
import SettingsPage, { useQueryState, useSettingsNavigation } from "../SettingsPage.jsx";
import { installedGames, PC_GAMES } from "../PcGames.jsx";

// LES JEUX PC INSTALLÉS (chantier 99) : chaque installation, de chaque emplacement — un jeu installé sur deux disques
// y est deux fois. Le sous-titre (le porteur, 2026-12-06 : « la taille et la provenance (nom de la source) ») : la place
// qu'elle prend, et où elle est. Une ligne ouvre la fiche du jeu dans Réglages › Consoles › PC (« on va directement sur
// settings/consoles/(pc)/games/(id) pour voir la fiche admin du jeu »), où il se désinstalle.

export default function Installed() {
    const { t } = useTranslation();
    const { open } = useSettingsNavigation();
    const [read, update] = useQueryState();
    const [answer, setAnswer] = useState(null);
    const search = read("q");

    useEffect(() => {
        let cancelled = false;
        fetchInstalls("pc").then((result) => {
            if (cancelled) {
                return;
            }
            if (!result.ok) {
                toast(result.errorMessage || t("settings.loadFailed"), "danger");
            }
            setAnswer(result.ok ? installedGames(result.data?.entries) : []);
        });

        return () => {
            cancelled = true;
        };
    }, [t]);

    const entries = useMemo(() => {
        const needle = search.trim().toLowerCase();
        const all = answer || [];

        return needle ? all.filter((entry) => entry.title.toLowerCase().includes(needle)) : all;
    }, [answer, search]);

    return (
        <SettingsPage title={t("pcGames.installed")} parent={PC_GAMES} levels={{ [PC_GAMES]: t("settings.items.pcGames.label") }} guides={[["consoles"]]}>
            <Section title={t("pcGames.installedList")} help={t("pcGames.installedListHelp")} sense="modify">
                <Listing items={entries} loading={answer === null} search={search} onSearch={(q) => update({ q, page: null })} page={read("page")}
                    onPage={(page) => update({ page: page > 1 ? page : null })} placeholder={t("pcGames.search")}
                    found={t("pcGames.installedFound", { count: entries.length })} empty={t("pcGames.noneInstalled")}
                    placeholderRow={() => <PlaceholderRow lead="cover" />}
                    render={(entry) => {
                        const key = `pi-${entry.disk || ""}-${entry.name}`;

                        return (
                            <NavRow key={key} id={key} icon="bi-hdd" label={entry.title} checked={Boolean(entry.inUse)}
                                lead={<GameCover consoleId="pc" reference={entry.reference} game={{}} />}
                                help={[formatSize(entry.sizeBytes), entry.disk || t("consoles.sourceHere")]}
                                onOpen={() => open(gameSettingsPath("pc", { disk: entry.disk || null }, entry.reference), key)} />
                        );
                    }} />
            </Section>
        </SettingsPage>
    );
}
