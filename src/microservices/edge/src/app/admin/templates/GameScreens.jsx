import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import NavRow from "../../bricks/NavRow.jsx";
import { Rows } from "../../bricks/Rows.jsx";
import { Section } from "../../bricks/Section.jsx";
import { romSource } from "../../libs/api.js";
import { useGameVisual, sheetWidth } from "../../screens/library/HeroArt.jsx";
import { GameBands } from "../../screens/play/Bands.jsx";
import PlayLaunch from "../../screens/play/Launch.jsx";
import SettingsPage, { useSearchParam } from "../../settings/SettingsPage.jsx";

// LES ÉCRANS D'UNE PARTIE QU'ON NE PROVOQUE PAS À VOLONTÉ (la dev seulement, comme le reste des Modèles) : chaque état de l'écran du
// lancement, le vrai composant (screens/play/Launch.jsx) avec des données posées ici. `?m=` choisit l'état ; `?console=`, `?game=`,
// `?disk=` et `?title=`, le jeu dont l'image et le titre servent ; `?done=1`, l'écran qui s'efface. Rien n'agit : la croix ramène à la
// liste.
const at = (step, detail = null, more = {}) => ({ step, detail, state: "done", ...more });
const FIRST = [at("session.requested")];
const EMULATOR = [...FIRST, at("core.required", "swanstation")];
const MACHINE = [...EMULATOR, at("container.creating"), at("container.waiting")];
const LOADED = [...MACHINE, at("container.ready"), at("session.ready"), at("core.loaded", "SwanStation 1.0")];
const LOCK = { account: "Léa", server: "Le salon", refused: false };

const STATES = {
    demande: { name: "La demande", steps: FIRST },
    emulateur: { name: "L'émulateur", steps: EMULATOR },
    machine: { name: "La machine de jeu", steps: MACHINE },
    deballage: { name: "Le déballage, 57 %", steps: [...MACHINE, at("game.unpacking", `57 ${4.2 * 2 ** 30}`)] },
    jeu: { name: "Le jeu se charge", steps: LOADED },
    flux: { name: "Le flux", steps: [...LOADED, at("gateway.attached")] },
    image: { name: "L'image du jeu", steps: [...LOADED, at("game.loading")] },
    minutes: { name: "Un démarrage en minutes", steps: [...LOADED, at("game.loadingSlow")] },
    installe: { name: "L'émulateur qui descend, 62 %", steps: [at("emulator.installing", "Téléchargement • 28 Mo sur 45 Mo", { share: .62 })] },
    absent: { name: "L'émulateur manque", steps: EMULATOR, failure: { step: null, error: "Il manque l'émulateur de cette console.", emulator: { consoleId: "ps1", name: "swanstation" } },
        install: true },
    page: { name: "L'émulateur manque, sans savoir lequel", steps: EMULATOR, failure: { step: null, error: "Aucun émulateur pour cette console.", emulator: { consoleId: "ps1", name: "" } } },
    bios: { name: "Le BIOS manque", steps: EMULATOR, failure: { step: null, error: "Il manque un fichier BIOS à cette console.", bios: { consoleId: "ps1" } } },
    console: { name: "La console n'est pas là", steps: EMULATOR, failure: { step: null, error: "Cette console n'est pas installée sur ce serveur.", console: { consoleId: "ps5" } } },
    echec: { name: "Un échec", steps: LOADED, failure: { step: "game.loaded", error: "Le disque 1 est illisible." } },
    refus: { name: "Un refus", steps: FIRST, failure: { step: null, error: "Trop de parties en cours sur ce serveur : arrêtez-en une, puis réessayez." } },
    ailleurs: { name: "Déjà en train de jouer", steps: FIRST, failure: { step: null, error: null }, conflict: { id: "x", title: "Crash Team Racing (Europe)" } },
    code: { name: "Un code", steps: [], lock: LOCK },
    faux: { name: "Un code refusé", steps: [], lock: { ...LOCK, refused: true } },
};

// CE QUI PASSE DEVANT UN JEU (screens/play/Bands.jsx), la même façon.
const NOTHING = { requests: [], answer: () => {} };
const BANDS = {
    presence: { name: "« Toujours là ? »", afk: () => ({ until: Date.now() + 24000 }) },
    perdue: { name: "La manette perdue", afk: () => ({ lost: true }) },
    demande: { name: "Une demande de manette", asks: true },
    coupure: { name: "Une coupure", phase: "stalling" },
    fin: { name: "La fin de la partie", phase: "ending" },
};

function BandScreen({ band, console: consoleId, reference, source, title }) {
    const { t } = useTranslation();
    const { visual } = useGameVisual(consoleId, reference, source, title, sheetWidth());
    const [afk] = useState(() => band.afk?.() || null);
    const asked = { id: 1, from: "léa", band: { title: (nameOf) => t("play.notifications.lendAsked", { name: nameOf("léa") }), help: t("play.notifications.lendHelp") },
        confirm: { cancelLabel: t("play.handover.keep"), confirmLabel: t("play.handover.lend") } };

    return (
        <div className="play">
            <div className="vis vstrip">{visual}</div>
            <GameBands notifications={band.asks ? { ...NOTHING, requests: [asked] } : NOTHING} nameOf={() => "Léa"} afk={afk} onAfk={() => {}} phase={band.phase || "live"} />
        </div>
    );
}

export default function GameScreensPage() {
    const { t } = useTranslation();
    const [shown, show] = useSearchParam("m", "");
    const [consoleId] = useSearchParam("console", "ps1");
    const [reference] = useSearchParam("game", "");
    const [disk] = useSearchParam("disk", "");
    const [title] = useSearchParam("title", "Le Port aux Lanternes");
    const [done] = useSearchParam("done", "");
    const state = STATES[shown];
    const band = BANDS[shown.replace(/^bande-/, "")];

    if (shown.startsWith("bande-") && band) {
        return <BandScreen band={band} console={consoleId} reference={reference} source={romSource(disk ? { disk } : {})} title={title} />;
    }

    if (state) {
        const game = { title, consoleId, consoleName: "PlayStation 1", reference, source: disk ? { disk } : {}, host: "" };

        return (
            <div className="play">
                <PlayLaunch game={game}
                    label={t("play.launching")} steps={state.steps} failure={state.failure || null} conflict={state.conflict || null} lock={state.lock || null} done={Boolean(done)}
                    onUnlock={() => {}} onConflict={() => {}}
                    onInstall={state.install ? () => {} : null} onCancel={() => show(null)} />
            </div>
        );
    }

    return (
        <SettingsPage title={t("templates.gameTitle")} parent="/admin/templates">
            <Section title={t("templates.launchTitle")} help={t("templates.launchHelp")} sense="info">
                <Rows>{Object.entries(STATES).map(([key, entry]) => <NavRow key={key} id={`tpl-game-${key}`} label={entry.name} onOpen={() => show(key)} />)}</Rows>
            </Section>
            <Section title={t("templates.bandsTitle")} help={t("templates.bandsHelp")} sense="info">
                <Rows>{Object.entries(BANDS).map(([key, entry]) => <NavRow key={key} id={`tpl-band-${key}`} label={entry.name} onOpen={() => show(`bande-${key}`)} />)}</Rows>
            </Section>
        </SettingsPage>
    );
}
