import React, { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLocation, useNavigate } from "react-router-dom";
import { listRoms, listSearchConsoles, romSource, searchGames } from "../../libs/api.js";
import { unusableNotice, unusableServer } from "../../libs/federation.js";
import { CLIENT } from "../../libs/client.js";
import { byName, fromResource, useAuth, useData } from "../../libs/data.jsx";
import { counted, originOf, statusOf } from "../../libs/format.js";
import { groupGames } from "../../libs/games.js";
import { focusElement, useScreenInput } from "../../libs/input.js";
import { goToGlobal, goToPath, prefixOf } from "../../libs/server-route.js";
import { splitTitle } from "../../libs/visuals.js";
import { hiddenOf, toggleHidden } from "../../globals/filters.js";
import { checkGroup } from "../../bricks/FilterGroups.jsx";
import { Listing, matching } from "../../bricks/Listing.jsx";
import NavRow from "../../bricks/NavRow.jsx";
import { PlaceholderRow } from "../../bricks/PlaceholderRow.jsx";
import { SearchChips } from "../../bricks/SearchChips.jsx";
import { Rows } from "../../bricks/Rows.jsx";
import { Section } from "../../bricks/Section.jsx";
import { SelectRow } from "../../bricks/SelectRow.jsx";
import { useAlert } from "../../bricks/use-confirm.jsx";
import { useCanOpen, useSettingsGroups } from "../../settings/Settings.jsx";
import { useQueryState } from "../../settings/SettingsPage.jsx";
import { RecentSearches, useRecentSearches, useSettingsIndex } from "../../settings/Search.jsx";
import { Page } from "../../shell/Page.jsx";
import { leaveSettings } from "../../shell/Shell.jsx";
import { GameCover } from "../library/HeroArt.jsx";

// Route : /search — LA RECHERCHE, ouverte de la barre du haut (shell/Shell.jsx ; un panneau latéral avant le chantier 114). ET
// DEUX SORTES (le porteur, 2026-12-22 : « tu rajoutes en premier un bouton-group pour choisir quel type de recherche on
// souhaite faire avant de typer ») : EN PREMIER, LE CHOIX — Jeux ou Réglages —, puis le champ ; sous le champ vide, les
// recherches récentes de la sorte choisie, cinq au plus. Le texte tapé reste quand on change de sorte. TOUT EST DANS L'ADRESSE
// (`?kind=`, `?q=`, `?console=`) : le retour d'un jeu la retrouve telle qu'on l'a laissée.
//
// LES JEUX, SUR TOUS LES SERVEURS (chantier 107 ; le porteur, 2026-12-16 : « un moteur de recherche qui permet de rechercher
// un jeu sur tous les serveurs qui sont rajoutés ») : le kernel cherche dans le serveur principal et dans la copie du listing de chaque
// serveur (game_search.go) ; un jeu ouvre sa fiche sur son serveur, `/<code>/<onglet>/<console>/games/<référence>`. Un serveur
// hors ligne ne s'ouvre pas. Une console que notre registre ne connaît pas ne se montre pas : nous n'avons pas de quoi
// l'ouvrir. Chaque ligne a la jaquette de son jeu (le porteur, 2026-12-23), lue chez son serveur ou sur son disque (`disk`).
//
// D'UNE BIBLIOTHÈQUE (`?console=ps1`), TOUS LES JEUX DE CETTE CONSOLE, SANS RIEN TAPER (la loupe d'une bibliothèque de la 0.24.2) :
// ce qu'on tape y restreint la liste aussitôt, sans rien demander au serveur ; la puce au nom de la console se retire, et la
// recherche redevient celle de tous les serveurs. Choisir un jeu ramène à sa fiche.
//
// SES FILTRES, LES SERVEURS ET LES CONSOLES (le porteur, 2026-12-16) : des cases toutes cochées au départ, comme toute liste
// (FilterGroups), DÈS L'OUVERTURE, AVANT DE TAPER (le 2026-12-23) : le serveur principal et chaque entrée de ma liste FE ; les consoles
// qui ont des jeux chez les serveurs choisis (`listSearchConsoles`). Ils décident OÙ le kernel cherche, et ce navigateur les
// retient. UNE RECHERCHE PAR SERVEUR, TOUTES ENSEMBLE (« Si possible avec une recherche asynchrone ») : ses jeux s'ajoutent à la
// liste dès qu'il répond, le plus pertinent d'abord, et la ligne sous le champ dit combien cherchent encore. LA RECHERCHE DE
// JEUX EST CELLE D'UN KERNEL, ET D'UN COMPTE : grisée à GameFlex FE et sans compte, la note le dit.
//
// LES CONSOLES (chantier 114 ; le menu flottant en avait la liste) : sous le champ vide, celles du serveur qu'on regarde, leur
// nombre de jeux, chacune ouvrant sa bibliothèque ; un nom tapé les trouve aussi, avant les jeux.
//
// LES RÉGLAGES (`#895`) : une page que ce compte peut ouvrir, par son titre ou son fil d'Ariane (settings/Search.jsx).
const GAME_TABS = ["retrogaming", "streamex"];
const SEARCH_KINDS = ["games", "settings"];
const RECENT_KEYS = { games: "gameflex-game-searches", settings: "gameflex-settings-searches" };
// Les serveurs et les consoles écartés de la recherche de jeux, dans ce navigateur : `{servers: ["0", "5"], consoles: []}`.
const FILTERS_KEY = "gameflex-game-search-filters";
const readFilters = () => {
    try {
        const saved = JSON.parse(localStorage.getItem(FILTERS_KEY) || "{}");

        return { servers: Array.isArray(saved.servers) ? saved.servers : [], consoles: Array.isArray(saved.consoles) ? saved.consoles : [] };
    } catch {
        return { servers: [], consoles: [] };
    }
};
// Le même ordre que le kernel (shared/federation/search.go, sortHits) : le plus pertinent d'abord (`rank`), puis par titre,
// le serveur principal d'abord, puis par serveur et console.
const byRelevance = (left, right) => left.rank - right.rank || left.title.toLowerCase().localeCompare(right.title.toLowerCase())
    || (left.serverId || 0) - (right.serverId || 0) || left.consoleId.localeCompare(right.consoleId);
// LA BORNE DU KERNEL (shared/federation/search.go, searchLimit), par serveur : une réponse qui l'atteint en a laissé, et la
// page le dit au lieu de faire croire que la liste est entière.
const SEARCH_LIMIT = 200;
// Ce que la lumière prend quand une pastille a rempli le champ : le premier résultat, de l'une ou l'autre sorte.
const FIRST_RESULT = '[data-key^="gs-g-"], [data-key^="gs-l-"], [data-key^="gs-c-"], [data-key^="gs-p-"]';

// LES JEUX DE LA BIBLIOTHÈQUE D'OÙ L'ON VIENT, ceux qu'elle montre (Library.jsx) : `undefined` le temps de les lire, `null` si
// elle ne se lit pas.
function useShelf(consoleId, server) {
    const { loadHere } = useData();
    const [games, setGames] = useState(undefined);

    useEffect(() => {
        if (!consoleId) {
            return undefined;
        }
        let cancelled = false;
        const fromServer = () => listRoms(consoleId, { server: server.id }).then((answer) => ({ ok: answer.ok, roms: (answer.data || []).map((rom) => ({ ...rom, peer: server.id })) }));
        setGames(undefined);
        (server ? fromServer() : loadHere(consoleId)).then((answer) => !cancelled && setGames(answer.ok ? groupGames(answer.roms.filter((rom) => !fromResource(rom))) : null));

        return () => {
            cancelled = true;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [consoleId, server?.id, loadHere]);

    return games;
}

export default function Search() {
    const { t } = useTranslation();
    const location = useLocation();
    const navigate = useNavigate();
    const { consoles, servers, hiddenDisks, libraryCountOf, showEmpty } = useData();
    // Les disques que ce compte a cachés (Réglages › Disques) : le serveur principal cherche sans eux, comme sa bibliothèque.
    const hide = [...hiddenDisks].sort();
    const signedIn = useAuth().status === "in";
    const alert = useAlert();
    // Pas de jeux à chercher : le client FE, qui n'a pas de kernel ; sans compte.
    const gamesOff = CLIENT ? "client" : !signedIn ? "signedOut" : null;
    const [read, update] = useQueryState({ kind: gamesOff ? "settings" : "games", q: "", console: "" });
    const kind = gamesOff ? "settings" : SEARCH_KINDS.includes(read("kind")) ? read("kind") : "games";
    const search = read("q");
    const only = read("console");
    // `found` : les jeux de chaque serveur qui a répondu (« 0 » : le serveur principal) ; `pending` : ceux qui cherchent encore.
    const [state, setState] = useState({ found: {}, pending: 0, query: "" });
    const [hidden, setHidden] = useState(readFilters);
    const [available, setAvailable] = useState(null);
    const recentGames = useRecentSearches(RECENT_KEYS.games);
    const recentSettings = useRecentSearches(RECENT_KEYS.settings);
    const findPage = useSettingsIndex(useCanOpen(useSettingsGroups()));
    const picked = useRef(false);
    const box = useRef(null);
    const games = kind === "games";
    const recent = games ? recentGames : recentSettings;
    const query = search.trim();
    const field = () => document.querySelector('[data-key="gs-search"]');

    // D'OÙ L'ON VIENT dit quel serveur on regarde : les consoles à lister sont les siennes.
    const code = prefixOf(String(location.state?.fromScreen || "").split("?")[0]);
    const explored = servers.find((server) => server.code === code) || null;
    const listed = (entry) => (explored ? explored.listing?.consoles?.[entry.id] || 0 : libraryCountOf(entry.id));
    const consoleOf = (hit) => consoles?.find((entry) => entry.id === hit.consoleId);
    const searchable = (id) => GAME_TABS.includes(consoles?.find((entry) => entry.id === id)?.method);
    const serverChoices = [{ value: "0", label: t("brand.main") }, ...servers.map((server) => ({ value: String(server.id), label: server.hostname || server.link }))];
    const chosen = serverChoices.map((choice) => choice.value).filter((value) => !hidden.servers.includes(value));
    const consoleChoices = [...new Set((available || []).filter((entry) => chosen.includes(String(entry.serverId))).flatMap((entry) => entry.consoles))]
        .filter(searchable).map((id) => ({ value: id, label: consoles.find((entry) => entry.id === id).name })).sort((a, b) => a.label.localeCompare(b.label));
    // Sans console écartée, toutes (le kernel n'en reçoit aucune) ; sinon les seules qui restent cochées.
    const shownConsoles = hidden.consoles.length ? consoleChoices.map((choice) => choice.value).filter((value) => !hidden.consoles.includes(value)) : null;
    const waitsConsoles = hidden.consoles.length > 0 && available === null;
    const library = games && only ? consoles?.find((entry) => entry.id === only) || null : null;
    const shelfGames = useShelf(library?.id || null, explored);

    useScreenInput({ back: () => leaveSettings(navigate, location), typeTo: field });

    useEffect(() => {
        if (!games || gamesOff || library) {
            return undefined;
        }
        let cancelled = false;
        listSearchConsoles(hide).then((answer) => !cancelled && setAvailable(answer.ok && Array.isArray(answer.data) ? answer.data : []));

        return () => {
            cancelled = true;
        };
    }, [games, library?.id, servers.length, hide.join(",")]);

    useEffect(() => {
        try {
            localStorage.setItem(FILTERS_KEY, JSON.stringify(hidden));
        } catch {
            // Le stockage refusé : les filtres valent le temps de la page.
        }
    }, [hidden]);

    const targets = shownConsoles && !shownConsoles.length ? [] : chosen;
    useEffect(() => {
        if (!games || library || query.length < 2 || waitsConsoles) {
            setState({ found: {}, pending: waitsConsoles && query.length >= 2 ? 1 : 0, query });

            return undefined;
        }
        let cancelled = false;
        setState({ found: {}, pending: targets.length, query });
        const timer = setTimeout(() => targets.forEach((target) => searchGames(query, { server: Number(target), consoles: shownConsoles, hide }).then((answer) => {
            if (!cancelled) {
                setState((current) => ({ ...current, pending: current.pending - 1,
                    found: { ...current.found, [target]: answer.ok && Array.isArray(answer.data) ? answer.data : [] } }));
            }
        })), 300);

        return () => {
            cancelled = true;
            clearTimeout(timer);
        };
    }, [games, library?.id, query, targets.join(","), (shownConsoles || []).join(","), waitsConsoles, hide.join(",")]);

    const hits = Object.values(state.found).flat().filter((hit) => searchable(hit.consoleId)).sort(byRelevance);
    const searching = state.pending > 0;
    const limited = Object.values(state.found).some((list) => list.length >= SEARCH_LIMIT);
    const pages = games ? [] : findPage(query);
    const toggler = (group) => (value, on) => setHidden((current) => ({ ...current, [group]: hiddenOf(toggleHidden(current[group], value, on)) }));
    const filterCount = hidden.servers.filter((value) => serverChoices.some((choice) => choice.value === value)).length
        + hidden.consoles.filter((value) => consoleChoices.some((choice) => choice.value === value)).length;
    const serverOf = (hit) => (hit.serverId ? servers.find((server) => server.id === hit.serverId) || null : null);
    const matches = matching(query);
    const shelf = !games || library || !signedIn ? [] : (consoles || []).filter((entry) => GAME_TABS.includes(entry.method) && (listed(entry) || (!explored && showEmpty && listed(entry) !== null))
        && (!query || (query.length > 1 && matches(entry.name, entry.id, entry.publisher || "")))).sort(byName);

    // UNE PASTILLE REMPLIT LE CHAMP : la lumière, qui était sur elle, va sur le premier résultat quand il paraît — ceux des
    // jeux, quand le kernel a répondu à CETTE recherche (`state.query`) —, sinon sur le champ.
    const pick = (text) => {
        picked.current = true;
        update({ q: text });
    };
    const answered = !games || (state.query === query && !searching);
    useEffect(() => {
        if (picked.current && answered) {
            picked.current = false;
            focusElement(document.querySelector(FIRST_RESULT) || field(), true);
        }
    }, [answered, state, search]);

    const openGame = (hit) => {
        const server = serverOf(hit);

        if (unusableServer(server)) {
            alert(unusableNotice(t, server));

            return;
        }
        recentGames.remember(query);
        goToPath(hit.code, `/${consoleOf(hit).method}/${encodeURIComponent(hit.consoleId)}/games/${encodeURIComponent(hit.reference)}`);
    };
    // Une page des réglages prend la place de la recherche dans l'historique : la quitter ramène à l'écran d'où l'on est parti
    // (leaveSettings, shell/Shell.jsx).
    const openPage = (page) => {
        recentSettings.remember(query);
        goToGlobal(`/${page.path}`, { replace: true, state: { fromScreen: location.state?.fromScreen } });
    };
    const consoleRow = (entry) => (
        <NavRow key={entry.id} id={`gs-c-${entry.id}`} label={entry.name} value={counted(t, "games", listed(entry))}
            onOpen={() => goToPath(explored?.code || "", `/${entry.method}/${encodeURIComponent(entry.id)}/games`)} />
    );

    // LE CHOIX ET LE CHAMP, UNE SEULE SECTION (le porteur, 2026-12-22 : « Une seule section pour les formulaires suffit ») :
    // le choix se pose au-dessus du champ (Listing, `over`).
    const kindRow = (
        <Rows>
            <SelectRow id="gs-kind" label={t("brand.searchKind")} help={t("brand.searchKindHelp")} note={gamesOff && t(`brand.searchGamesOff.${gamesOff}`)}
                value={kind} onChange={(next) => update({ kind: next })}
                options={SEARCH_KINDS.map((option) => ({ value: option, label: t(`brand.searchKinds.${option}`), disabled: option === "games" && Boolean(gamesOff) }))} />
        </Rows>
    );

    // LES JEUX DE CETTE CONSOLE, par leur titre ou leur série.
    const shelved = (shelfGames || []).filter((game) => matches(game.title, game.series));
    const openShelved = (game) => goToPath(explored?.code || "", `/${library.method}/${encodeURIComponent(library.id)}/games/${encodeURIComponent(game.discs[0].reference)}`, { replace: true });

    return (
        <Page band={{ tone: "slate", icon: "bi-search", name: t("brand.search"), facts: [t("search.fact")] }} title={library ? library.name : t(`search.titles.${kind}`)}
            onBack={() => leaveSettings(navigate, location)}
            buttonPlace="settings" boxRef={box}>
            <Section>
                {library ? (
                    <Listing items={shelved} loading={shelfGames === undefined} search={search} onSearch={(q) => update({ q })} queried placeholder={t("brand.searchPlaceholder")} searchKey="gs-search"
                        empty={t(shelfGames === null ? "games.loadFailed" : "games.none")} found={shelfGames ? t("library.total", { count: shelved.length }) : null}
                        under={<SearchChips id="gs-in" title={t("search.library")} chips={[library.name]} onPick={() => focusElement(field())} onRemove={() => update({ console: null })}
                            removeLabel={() => t("search.everywhere")} />}
                        placeholderRow={() => <PlaceholderRow lead="cover" />}
                        render={(game) => (
                            <NavRow key={game.key} id={`gs-l-${game.key}`} lead={<GameCover consoleId={library.id} reference={game.discs[0].reference} game={romSource(game.discs[0])} />}
                                label={game.discs.length > 1 ? splitTitle(game.title).main : game.title}
                                help={[originOf(game.discs[0], servers, t), t(`status.${statusOf(game.discs[0]) || "untested"}`)]}
                                onOpen={() => openShelved(game)} />
                        )} />
                ) : games ? (
                    <Listing items={hits} search={search} onSearch={(q) => update({ q })} queried loading={searching && !hits.length} placeholder={t("brand.searchPlaceholder")}
                        searchKey="gs-search" over={kindRow} empty={shelf.length ? null : t("brand.searchHint")} noMatch={query.length < 2 ? t("brand.searchHint") : shelf.length ? null : undefined}
                        found={searching && hits.length ? t("brand.searchPending", { count: state.pending }) : limited ? t("brand.searchLimited", { count: SEARCH_LIMIT }) : null}
                        under={query ? null : <RecentSearches id="gs-recent" recent={recent} searchKey="gs-search" onPick={pick} />}
                        head={query && shelf.length ? shelf.map(consoleRow) : null}
                        placeholderRow={() => <PlaceholderRow lead="cover" />} filterCount={filterCount} filters={[
                            checkGroup({ key: "servers", title: t("filters.servers"), help: t("filters.serversHelp"), id: "gs-srv", choices: serverChoices, hidden: hidden.servers,
                                onChange: toggler("servers") }),
                            checkGroup({ key: "consoles", title: t("catalog.filters.consoles"), help: t("catalog.filters.consolesHelp"), id: "gs-con", choices: consoleChoices,
                                hidden: hidden.consoles, onChange: toggler("consoles") }),
                        ]}
                        render={(hit) => {
                            const offline = unusableServer(serverOf(hit));

                            return (
                                <NavRow key={`${hit.serverId || 0}-${hit.consoleId}-${hit.reference}`} id={`gs-g-${hit.serverId || 0}-${hit.consoleId}-${hit.reference}`}
                                    lead={<GameCover consoleId={hit.consoleId} reference={hit.reference} game={romSource({ peer: hit.serverId, disk: hit.disk })} />} label={hit.title}
                                    value={[consoleOf(hit).name, hit.server || t("brand.main")]} crossed={offline} opens={offline ? "info" : "page"} onOpen={() => openGame(hit)} />
                            );
                        }} />
                ) : (
                    <Listing items={pages} search={search} onSearch={(q) => update({ q })} queried placeholder={t("settings.search.placeholder")} searchKey="gs-search" over={kindRow}
                        empty={t("settings.search.hint")}
                        under={query ? null : <RecentSearches id="gs-recent" recent={recent} searchKey="gs-search" onPick={pick} />}
                        render={(page) => (
                            <NavRow key={page.path} id={`gs-p-${page.path}`} label={page.title} help={page.trail} onOpen={() => openPage(page)} />
                        )} />
                )}
            </Section>
            {!query && shelf.length > 0 && (
                <Section title={t("settings.items.consoles.label")} help={t(explored ? "search.consolesThere" : "search.consolesHere", { server: explored?.hostname || explored?.link })} sense="play">
                    <Listing items={shelf} render={consoleRow} pageSize={12} />
                </Section>
            )}
        </Page>
    );
}
