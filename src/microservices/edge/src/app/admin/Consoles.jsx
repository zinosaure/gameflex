// LES CONSOLES (Réglages › Administration ; là où allait l'engrenage d'une console, le porteur, 2026-11-12) : la
// liste, puis une page par console. Dessinées au chantier 53, P7 (#676), sur les modèles validés par le porteur le
// 2026-11-13 (docs/reports/2026-11-13-launcher-modeles/, captures 12 à 20) :
//
//   /admin/retrogaming, /admin/streamex         la liste d'une famille ; UNE CONSOLE S'Y OUVRE SUR PLACE, SUR SES LIENS
//                                               (ConsoleLinks, BandRow ; le porteur, 2026-12-29) ;
//   /admin/consoles/<console>                   ses réglages : sa disponibilité, ses parties, ses résolutions du flux ;
//   …/<console>/cores, …/mobile-cores, …/bios   ses ÉMULATEURS et ses BIOS, chacun sa liste ;
//   …/<console>/games/…                         ses jeux : les sources, la liste d'une source, un jeu
//                                               (Games.jsx, chantier 53, P8) ;
//                                               un émulateur, un BIOS s'ouvre sur place (consoles/Required.jsx) : ce qu'on en
//                                               sait, en faire celui de la console, le supprimer ; absent, le récupérer d'une source ;
//   …/<console>/params/<émulateur>              le formulaire de ses paramètres (les consoles Streamex), et ses
//                                               préréglages : ceux d'ici, puis ce que prête chaque autre source ;
//   …/<console>/appearance                      son apparence : ses informations, les huit emplacements de sa
//                                               bande (…/appearance/<n>), la recherche qui en remplit un
//                                               (…/appearance/search?slot=) — chantier 53, P9.
//
// LA PAGE À ONGLETS D'AVANT EST PARTIE (AGENTS.md : aucune rétro compatibilité) : ses quatre onglets (`?tab=`), le
// choix d'une source en tête de chacun, et la liste d'un onglet qu'on cherchait et feuilletait. Une console montre
// désormais tout ce qu'elle a ICI ; ce qui manque se récupère depuis sa ligne, où chaque source dit si elle l'a.
//
// L'OFFRE DE PARAMÈTRES EST PARTIE AUSSI (…/offers/…, chantier 53 après la P7 ; le porteur, 2026-11-14 : « au lieu de
// copier le fichier on va juste copier les données comme preset ») : ce qu'un disque interne ou un serveur fédéré
// prête est un préréglage de plus dans le sélecteur des paramètres, dans le groupe de sa source, et ne fait que
// remplir le formulaire ; l'import qui le copiait en préréglage d'ici est parti du serveur.

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useParams } from "react-router-dom";
import { BandRow } from "../bricks/BandRow.jsx";
import { checkGroup } from "../bricks/FilterGroups.jsx";
import { GuideSection } from "../bricks/GuideSection.jsx";
import { Listing, matching } from "../bricks/Listing.jsx";
import NavRow from "../bricks/NavRow.jsx";
import { Note } from "../bricks/Note.jsx";
import { Section } from "../bricks/Section.jsx";
import { SwitchRow } from "../bricks/SwitchRow.jsx";
import { Thumb } from "../bricks/Thumb.jsx";
import { hiddenOf, toggleHidden } from "../globals/filters.js";
import { consoleDefaults, fetchRequired, listConsoleBackgrounds, listEmulatorParams } from "../libs/api.js";
import { useData } from "../libs/data.jsx";
import { useDownloads } from "../libs/downloads.js";
import { counted, elided, fact, publishedOn } from "../libs/format.js";
import { consoleBackgroundPath, forgetConsoleBackgrounds, useImage } from "../libs/images.js";
import { forgetBand } from "../screens/library/ConsoleVisual.jsx";
import SettingsPage, { useOpenRow, useQueryState, useSettingsNavigation } from "../settings/SettingsPage.jsx";
import { pill } from "../bricks/Pill.jsx";
import { DropFolder } from "./consoles/DropFolder.jsx";
import { InstallConsole } from "./consoles/InstallConsole.jsx";
import { UpdateAllCores } from "./consoles/CoreUpdates.jsx";
import { RequiredLinks } from "./consoles/Required.jsx";
import { byName } from "../libs/data.jsx";

// Les consoles émulées (le Remote Play n'a ni cœur, ni BIOS, ni paramètres), par nom.
export function useEmulated() {
    const { consoles } = useData();

    return useMemo(() => (consoles || []).filter((entry) => entry.method !== "remoteplay").sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" })), [consoles]);
}

export const consolePath = (consoleId) => `/admin/consoles/${encodeURIComponent(consoleId)}`;
export { byName };

// LES ÉMULATEURS OU LES BIOS D'UNE CONSOLE, ICI (`/retrogaming/storage/cores|bios`, filtré sur elle) : les cœurs de
// son registre, installés ou non ; les fichiers des émulateurs de bureau (`package` : « server » ou « phone ») ; le
// fichier qu'attend son image, s'il manque ; ses BIOS. `null` quand la liste n'a pas pu se lire.
const itemsOf = (answer, consoleId) => (answer.ok
    ? (answer.data?.consoles || []).filter((found) => found.consoleId === consoleId).flatMap((found) => found.items || [])
    : null);
export const loadSection = (section, consoleId) => fetchRequired(section).then((answer) => itemsOf(answer, consoleId));
// Ses émulateurs, et si elle n'est pas sur ce serveur (`notInstalled`, `#1053` : InstallConsole).
export const loadCores = (consoleId) => fetchRequired("cores").then((answer) => ({ rows: itemsOf(answer, consoleId),
    absent: Boolean(answer.ok && (answer.data?.notInstalled || []).includes(consoleId)) }));

// CE QUE LA CONSOLE PREND SANS CHOIX (`inUse` de son défaut, console_defaults.go) : en Streamex, LE fichier en
// service ; en rétro, le cœur par défaut ; le BIOS par défaut ; au téléphone, l'émulateur de bureau par défaut. Un seul
// par console et par liste. Chaque ligne dit ce qu'elle règle (`choose`, écrit par les deux kernels, chantier 54) :
// une ligne qui ne règle rien n'est jamais « en service ».
export const inService = (section, item, inUse) => Boolean(inUse && item.installed && item.choose && item.name === inUse[item.choose]);

// L'ordre d'une liste : celui en service, ceux d'ici, ceux du serveur avant les paquets du téléphone, puis le nom.
export const ordered = (rows, section, inUse) => [...rows].sort((a, b) => Number(inService(section, b, inUse)) - Number(inService(section, a, inUse))
    || Number(b.installed) - Number(a.installed) || Number(a.package === "phone") - Number(b.package === "phone") || byName(a, b));

// UNE LIGNE NE DIT QUE « installé ou non · version · taille en MB » (le porteur, 2026-11-13).
const rowFacts = (item, t, language) => [pill(t(item.installed ? "consoles.installed" : "consoles.missing"), item.installed ? "success" : "danger"),
    item.installed ? fact(t("consoles.version"), publishedOn(item.version, language)) : null];

// « Paramètres d'Eden », « Paramètres de Citron » : l'élision du français, par le contexte d'i18next. Le fichier d'un
// émulateur appelle `system` l'émulateur (« Eden ») et `name` sa console.
export const paramsLabel = (emulator, t) => t("consoles.paramsOf", { name: emulator.system, context: elided(emulator.system) });

// Les paramètres d'un émulateur : sa page.
export const paramsPath = (consoleId, emulator) => `${consolePath(consoleId)}/params/${encodeURIComponent(emulator)}`;

// /admin/consoles/<console>/cores, …/mobile-cores, …/bios : UN LISTING D'UNE CONSOLE, SUR SA PAGE (le porteur,
// 2026-11-25) — ses émulateurs (ceux de ce serveur, les cœurs du rétro), ses émulateurs mobiles (les paquets du
// téléphone), ses BIOS ; la recherche, la page et la ligne ouverte dans l'adresse. Une ligne s'ouvre sur ce qu'on en sait et ses gestes
// (RequiredLinks). Celle que cet hôte ne fait pas tourner (`emulatorPackage`) a ses lignes désactivées, la raison dans l'aide de la
// section. Un téléchargement fini relit la liste.
export const ITEM_LISTS = {
    cores: { section: "cores", title: "consoles.emulators", empty: "consoles.noCores", keep: (item) => item.package !== "phone" },
    "mobile-cores": { section: "cores", title: "consoles.mobileEmulators", empty: "consoles.noMobileCores", keep: (item) => item.package === "phone" },
    bios: { section: "bios", title: "consoles.bios", empty: "consoles.noBios", keep: () => true },
};

export function ItemsPage({ list }) {
    const { t, i18n } = useTranslation();
    const { consoleId } = useParams();
    const { capabilities } = useData();
    const entry = useEmulated().find((item) => item.id === consoleId);
    const { section, empty, keep } = ITEM_LISTS[list];
    // « PC (Ports) » a des portages (`#1102`).
    const ports = list === "cores" && Boolean(entry?.gamesOf);
    const title = ports ? "consoles.ports" : ITEM_LISTS[list].title;
    // Une console qui veut un BIOS sous n'importe quel nom (`biosAny`, la PS2) n'en liste aucun d'attendu.
    const none = list === "bios" && entry?.biosAny ? "consoles.anyBios" : empty;
    // `all` : tous ceux de la console, les deux listes d'émulateurs comprises — un choix par défaut se fait entre eux.
    const [all, setAll] = useState(undefined);
    const [absent, setAbsent] = useState(false);
    const [defaults, setDefaults] = useState(null);
    const [read, update] = useQueryState();
    const { row, shows, turn } = useOpenRow();
    const onPhone = capabilities?.emulatorPackage === "phone";
    const streamex = entry?.method === "streamex";
    // Ceux d'une console rétro, le téléphone les fait tourner lui-même (ses cœurs Libretro) : il ne peut pas ceux d'une console
    // récente, qui a pour lui ses émulateurs mobiles.
    const notHere = list === "cores" && onPhone && streamex ? t("consoles.emulatorsNotHere") : list === "mobile-cores" && !onPhone ? t("consoles.mobileEmulatorsNotHere") : null;
    const help = notHere || (list === "bios" ? t("consoles.biosHelp") : list === "mobile-cores" ? t("consoles.mobileEmulatorsHelp")
        : t(ports ? "consoles.portsHelp" : streamex ? "consoles.emulatorsHelpStreamex" : "consoles.emulatorsHelp"));
    const arriving = useDownloads().filter((download) => download.key?.startsWith(`${section}/${consoleId}/`)).length;

    const load = useCallback(() => Promise.all([section === "cores" ? loadCores(consoleId) : loadSection(section, consoleId).then((rows) => ({ rows, absent: false })), consoleDefaults(consoleId)]),
        [consoleId, section]);
    const show = ([answer, choice]) => {
        setAll(answer.rows);
        setAbsent(answer.absent);
        setDefaults(choice.ok ? choice.data : null);
    };

    useEffect(() => {
        let cancelled = false;
        setAll(undefined);
        load().then((answers) => !cancelled && show(answers));

        return () => {
            cancelled = true;
        };
    }, [load]);

    // Un de moins en route : il est arrivé.
    const before = useRef(arriving);
    useEffect(() => {
        if (arriving < before.current) {
            load().then(show);
        }
        before.current = arriving;
    }, [arriving, load]);

    const matches = matching(read("q"));
    const rows = all ? ordered(all.filter(keep), section, defaults?.inUse) : [];

    return (
        <SettingsPage title={t(title)} parent={consolePath(consoleId)} guides={[["consoles"], ["library", "3-get-the-emulators"]]}>
            {absent && entry && <InstallConsole entry={entry} />}
            <Section title={t(title)} help={help} sense="modify">
                {all === null ? <Note>{t("settings.actionFailed")}</Note> : (
                    <Listing items={rows.filter((item) => matches(item.name, item.version))} loading={all === undefined} empty={t(absent ? "consoles.install.first" : none)}
                        search={read("q")} onSearch={(q) => update({ q, page: null, open: null })} placeholder={t("consoles.searchItem")} searchKey={`cs-${list}-search`}
                        page={read("page")} onPage={turn} opened={(item) => shows(item.name)} render={(item) => (
                            <BandRow key={item.name} id={`cs-${section}-${item.package || "here"}-${item.name}`} label={item.name} help={rowFacts(item, t, i18n.language)}
                                checked={inService(section, item, defaults?.inUse)}
                                disabled={Boolean(notHere)} {...row(item.name)}>
                                <RequiredLinks section={section} consoleId={consoleId} retro={!streamex} item={item} rows={all} defaults={defaults} onChanged={() => load().then(show)} />
                            </BandRow>
                        )} />
                )}
            </Section>
            {list === "bios" && entry && <DropFolder section="bios" entry={entry} title={t("consoles.biosFolder")} help={t("consoles.biosFolderHelp")}
                accepts={t(entry.biosAny ? "consoles.biosFolderAnyName" : "consoles.biosFolderNames")} />}
        </SettingsPage>
    );
}

export const appearancePath = (consoleId) => `${consolePath(consoleId)}/appearance`;
export const slotSearchPath = (consoleId, slot) => `${appearancePath(consoleId)}/search?${new URLSearchParams({ slot })}`;

// Les emplacements d'une console, lus : `{slots, extra, server, serverName}` ; undefined en lecture ; `failure` (sa
// raison, peut-être vide) quand le serveur ne les a pas rendus. `server` : le serveur fédéré qui les prête, quand la
// console n'a aucune image ici (`#740`) — ses images se demandent avec lui.
export function useBackgroundSlots(consoleId, epoch = 0) {
    const [answer, setAnswer] = useState(undefined);

    useEffect(() => {
        let cancelled = false;
        setAnswer(undefined);
        listConsoleBackgrounds(consoleId).then((read) => !cancelled && setAnswer(read.ok
            ? { slots: read.data?.slots || [], extra: read.data?.extra || [], server: read.data?.server || null, serverName: read.data?.serverName || "" }
            : { slots: [], extra: [], server: null, failure: read.errorMessage || "" }));

        return () => {
            cancelled = true;
        };
    }, [consoleId, epoch]);

    return answer;
}

// LES NIVEAUX AU-DESSUS D'UNE PAGE DE L'APPARENCE, nommés (SettingsPage, `levels`) : l'apparence, l'emplacement — le fil
// d'Ariane les dit même par un lien direct.
export function useAppearanceLevels(consoleId, slot = null) {
    const { t } = useTranslation();

    return {
        [appearancePath(consoleId)]: t("consoles.appearance"),
        ...(slot ? { [`${appearancePath(consoleId)}/${slot}`]: t("appearance.slot", { slot }) } : {}),
    };
}

// Un emplacement changé : ses images et la liste de la bande se relisent.
export const forgetSlots = (consoleId) => {
    forgetConsoleBackgrounds(consoleId);
    forgetBand(consoleId);
};

// La vignette d'une image du dossier (chargée avec le jeton, libs/images.js), ou du serveur fédéré qui les prête.
export function BackgroundThumb({ consoleId, name, server = null }) {
    const image = useImage(name ? consoleBackgroundPath(consoleId, name, 256, server) : null);

    return <Thumb url={image?.url || null} fit="cover" />;
}

// L'image d'un emplacement, en grand : sa page (« Aperçu », qui dit « Aucune image » d'un emplacement vide, comme celle
// d'une image d'un jeu) et sa recherche (« L'image actuelle »).
export function SlotPreview({ consoleId, name, server = null }) {
    const { t } = useTranslation();
    const image = useImage(name ? consoleBackgroundPath(consoleId, name, 1280, server) : null);

    return (
        <div className="ratio ratio-16x9 rounded-4 overflow-hidden bg-body-secondary">
            {image ? <img className="object-fit-cover" src={image.url}
                alt="" /> : <span className="d-flex align-items-center justify-content-center small text-body-tertiary">{name ? "" : t("appearance.noImage")}</span>}
        </div>
    );
}

// LES LIENS D'UNE CONSOLE, SOUS SA LIGNE (BandRow ; le porteur, 2026-12-29 : « affiche les liens comme sur les bandes ») : ses jeux ; ses
// émulateurs et ses BIOS, chacun sa liste, leur nombre à droite, celle que cet hôte ne fait pas tourner avec sa raison (`emulatorPackage`) ;
// les paramètres de chacun (les consoles récentes : seuls les émulateurs de bureau en ont) ; ses réglages, ses images, son statut, ce qui
// reste de jeux partis. Lus quand elle s'ouvre. `gamesTo` : la page de ses jeux — ceux d'un disque, depuis ce disque.
// « PC (Ports) » (`gamesOf`, `#1102`) a des portages au lieu d'émulateurs ; ses jeux prennent les réglages de l'émulateur de leur console.
function ConsoleLinks({ entry, count, gamesTo }) {
    const { t } = useTranslation();
    const { capabilities } = useData();
    const { open } = useSettingsNavigation();
    const [read, setRead] = useState({});
    const onPhone = capabilities?.emulatorPackage === "phone";
    const streamex = entry.method === "streamex";
    const ports = Boolean(entry.gamesOf);
    const { cores, bios, params, absent } = read;
    const page = (path, key) => () => open(`${consolePath(entry.id)}${path}`, key);
    const amount = (unit, rows) => (rows ? counted(t, unit, rows.length) : null);

    useEffect(() => {
        let cancelled = false;
        const keep = (found) => !cancelled && setRead((current) => ({ ...current, ...found }));

        loadCores(entry.id).then((answer) => keep({ cores: answer.rows, absent: answer.absent }));
        loadSection("bios", entry.id).then((found) => keep({ bios: found }));

        if (streamex) {
            listEmulatorParams().then((answer) => keep({ params: (answer.ok ? answer.data?.emulators || [] : []).filter((emulator) => emulator.consoleId === entry.id)
                .sort((one, other) => String(one.system).localeCompare(String(other.system))) }));
        }

        return () => {
            cancelled = true;
        };
    }, [entry.id, streamex]);

    return (
        <>
            {absent && <NavRow id="cs-install" label={t("consoles.install.title")} help={t("consoles.install.help")} notice onOpen={page("", "cs-install")} />}
            <NavRow id="cs-games" label={t("consoles.games")} value={counted(t, "games", count)} onOpen={() => open(gamesTo, "cs-games")} />
            <NavRow id="cs-cores" label={t(ports ? "consoles.ports" : "consoles.emulators")} value={amount(ports ? "ports" : "emulators", cores?.filter(ITEM_LISTS.cores.keep))}
                help={t(ports ? "consoles.portsHelp" : !onPhone ? "consoles.emulatorsRowHelp" : streamex ? "consoles.emulatorsNotHere" : "consoles.mobileEmulatorsRowHelp")}
                onOpen={page("/cores", "cs-cores")} />
            {streamex && <NavRow id="cs-mobile-cores" label={t("consoles.mobileEmulators")} value={amount("emulators", cores?.filter(ITEM_LISTS["mobile-cores"].keep))}
                help={t(onPhone ? "consoles.mobileEmulatorsRowHelp" : "consoles.mobileEmulatorsNotHere")} onOpen={page("/mobile-cores", "cs-mobile-cores")} />}
            <NavRow id="cs-bios" label={t("consoles.bios")} value={bios?.length || entry.biosAny ? amount("files", bios) : null}
                help={t(bios && !bios.length ? (entry.biosAny ? "consoles.anyBios" : "consoles.noBios") : "consoles.biosRowHelp")} onOpen={page("/bios", "cs-bios")} />
            {(params || []).map((emulator) => (
                <NavRow key={emulator.emulator} id={`cs-params-${emulator.emulator}`} label={paramsLabel(emulator, t)} help={t("consoles.paramsNotice")}
                    onOpen={() => open(paramsPath(entry.id, emulator.emulator), `cs-params-${emulator.emulator}`)} />
            ))}
            {/* Une boutique (Steam) et le rétro n'ont pas d'émulateur à régler : la ligne grisée le dit. */}
            {(!streamex || (params && !params.length)) && <NavRow id="cs-params" label={t("consoles.tabParams")} disabled
                help={t(ports ? "consoles.paramsPorts" : streamex ? "consoles.paramsNone" : "consoles.paramsStreamexOnly")} />}
            <NavRow id="cs-settings" label={t("consoles.settingsTitle")} help={t("consoles.settingsHelp")} onOpen={page("", "cs-settings")} />
            <NavRow id="cs-appearance" label={t("consoles.appearance")} help={t("consoles.appearanceHelp")} onOpen={page("/appearance", "cs-appearance")} />
            <NavRow id="cs-status" label={t("consoles.status")} help={t("consoles.statusRowHelp")} onOpen={page("/status", "cs-status")} />
            <NavRow id="cs-orphans" label={t("consoles.orphans")} help={t("consoles.orphansRowHelp")} onOpen={page("/metadata-orphans", "cs-orphans")} />
        </>
    );
}

// LA LISTE DES CONSOLES DES RÉGLAGES, UNE SEULE : une famille (Rétro gaming, Streamex), et les jeux par console d'un disque interne ou
// d'une ressource externe (Réglages › Stockage ; le porteur, 2026-11-23 : « doit être comme pour settings/consoles »).
// Les consoles émulées, celles qui ont des jeux d'abord, cherchées (`?q=`), une page à la fois (`?page=`) ; chaque ligne dit son genre et le nombre de
// jeux de la source (`countOf(id)`, rien s'il est inconnu), en « clé : valeur ». LA LIGNE S'OUVRE SUR LES LIENS DE LA CONSOLE (`?open=`,
// ConsoleLinks ; `gamesOf(console)` : la page de ses jeux dans cette source), ou, quand elle ne mène qu'à un endroit, y va (`onOpen(console,
// rowId)`).
//
// SES FILTRES (le porteur, 2026-11-23), dans le panneau de la liste comme ceux des jeux d'une source : les consoles sans
// jeu (montrées par défaut depuis le 2026-11-26, `?noempty=1` les cache), les consoles activées et les
// désactivées (`?nostate=`, toutes deux montrées par défaut).
// `family` : `retrogaming` ou `streamex`, la liste d'une famille (le porteur, 2026-12-21) ; sans elle (un disque, une
// ressource externe), toutes, sauf « PC (Ports) », dont les jeux y sont chez leur console. `keep` : lesquelles y sont ; `factsOf` : ce que sa ligne dit d'abord (« Ajouter un jeu », AddGame.jsx).
export function ConsoleList({ countOf, onOpen = null, gamesOf = (entry) => `${consolePath(entry.id)}/games`, family = null, help = null, keep = () => true, factsOf = () => null }) {
    const { t } = useTranslation();
    const { row, shows, turn } = useOpenRow();
    const { consoles } = useData();
    const all = useEmulated();
    const emulated = all.filter((entry) => (family ? entry.method === family : !entry.gamesOf) && keep(entry));
    const [read, update] = useQueryState();
    const search = read("q");
    const matches = matching(search);
    // TOUTES LES CONSOLES PAR DÉFAUT (le porteur, 2026-11-26 : « Il faut par défaut afficher toutes les consoles ») :
    // `?noempty=1` cache celles sans jeu.
    const showEmpty = read("noempty") !== "1";
    const hiddenStates = hiddenOf(read("nostate"));
    const stateOf = (entry) => (entry.disabled ? "disabled" : "enabled");
    // CELLES QUI ONT DES JEUX D'ABORD (`#1042`), puis les autres, chaque groupe par nom : les vides les séparaient.
    const filled = (entry) => Number(countOf(entry.id) !== 0);
    const shown = emulated.filter((entry) => matches(entry.name, entry.id) && (showEmpty || filled(entry)) && !hiddenStates.includes(stateOf(entry)))
        .sort((one, other) => filled(other) - filled(one));

    return (
        <Section title={t("consoles.listTitle")} help={help || t("consoles.listHelp")} sense="modify">
            <Listing items={shown} overall={emulated.length} loading={!consoles} search={search} onSearch={(q) => update({ q, page: null, open: null })} page={read("page")} onPage={turn}
                opened={(entry) => shows(entry.id)} placeholder={t("consoles.search")} found={t("consoles.found", { count: shown.length })} empty={t("consoles.none")}
                filterCount={(showEmpty ? 0 : 1) + hiddenStates.length} filters={[
                    {
                        key: "games", title: t("consoles.games"), help: t("consoles.filterGamesHelp"), rows: (
                            <SwitchRow id="cs-filter-empty" label={t("settings.showEmpty")} checked={showEmpty} onChange={(on) => update({ noempty: on ? null : "1", page: null })} />
                        ),
                    },
                    checkGroup({ key: "states", title: t("games.status"), help: t("consoles.filterStatesHelp"), id: "cs-filter", hidden: hiddenStates,
                        onChange: (state, on) => update({ nostate: toggleHidden(hiddenStates, state, on), page: null }),
                        choices: [{ value: "enabled", label: t("consoles.filterEnabled") }, { value: "disabled", label: t("consoles.filterDisabled") }] }),
                ]}
                render={(entry) => {
                    const line = { id: `cs-open-${entry.id}`, label: entry.name, help: [factsOf(entry), fact(t("facts.type"), entry.method === "streamex" ? t("tab.streamex") : t("tab.retrogaming")),
                        fact(t("facts.games"), counted(t, "games", countOf(entry.id)))].filter(Boolean) };

                    return onOpen ? <NavRow key={entry.id} {...line} onOpen={() => onOpen(entry, line.id)} />
                        : <BandRow key={entry.id} {...line} {...row(entry.id)}><ConsoleLinks entry={entry} count={countOf(entry.id)} gamesTo={gamesOf(entry)} /></BandRow>;
                }} />
        </Section>
    );
}

// Routes : /admin/retrogaming et /admin/streamex — LES CONSOLES D'UNE FAMILLE (le porteur, 2026-12-21 : « Pour Rétro gaming
// et Streamex on aura la liste des consoles ») : chaque console et ses liens, avec le nombre de jeux de sa bibliothèque.
function ConsolesOf({ family }) {
    const { t } = useTranslation();
    const { countOf } = useData();

    return (
        <SettingsPage title={t(`settings.items.${family}.label`)}>
            {family === "retrogaming" && <UpdateAllCores />}
            <ConsoleList countOf={countOf} family={family} />
            <GuideSection guides={[["consoles"], ["library"]]} />
        </SettingsPage>
    );
}

export const RetroConsoles = () => <ConsolesOf family="retrogaming" />;
export const StreamexConsoles = () => <ConsolesOf family="streamex" />;
