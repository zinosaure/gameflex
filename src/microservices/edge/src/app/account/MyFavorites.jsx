import React, { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { listLentResources, listServers, romSource } from "../libs/api.js";
import { fromResource, useData } from "../libs/data.jsx";
import { favoriteKey, setFavorite, useFavorites } from "../libs/favorites.js";
import { GameCover } from "../screens/library/HeroArt.jsx";
import { readGames, readResourceGames, resourceOfReference, useSavesLink } from "./myfavorites/Sheet.jsx";
import { originOf, serverName } from "../libs/format.js";
import { useGameMetadata } from "../libs/metadata.js";
import { gameScreenPath } from "../libs/tabs.js";
import { splitTitle } from "../libs/visuals.js";
import SettingsPage, { useOpenRow, useQueryState, useSettingsNavigation } from "../settings/SettingsPage.jsx";
import { toast } from "../shell/Toasts.jsx";
import { BandRow } from "../bricks/BandRow.jsx";
import { GuideSection } from "../bricks/GuideSection.jsx";
import { InfoRow } from "../bricks/InfoRow.jsx";
import { Listing, matching } from "../bricks/Listing.jsx";
import NavRow from "../bricks/NavRow.jsx";
import { PlaceholderRow } from "../bricks/PlaceholderRow.jsx";
import { Section } from "../bricks/Section.jsx";

// Route : /account/myfavorites — mes favoris (le porteur, 2026-11-16 : « dans profile il faut le lien pour : mes
// favoris. Dedans il y aura la liste des favoris et quand on clique sur le jeu on voit la fiche du jeu (même si c'est un
// jeu fédéré) et on a lien pour le voir directement sur le front et voir ses sauvegardes. ») — ceux du COMPTE
// (libs/favorites.js : le service des comptes), posés depuis l'étoile de la fiche d'un jeu. Ici, la liste : chaque
// favori, sa jaquette, son titre, sa console — et, quand son jeu n'est plus là, pourquoi. UN FAVORI S'OUVRE SUR PLACE, SUR SES GESTES
// (`?open=` ; BandRow, le porteur, 2026-12-29) : jouer, sa fiche (favorites/Game.jsx, /account/myfavorites/game?console=&ref=), ses
// sauvegardes, le retirer.
//
// SON JEU SE LIT CHEZ SA SOURCE comme le Catalogue le lit (readGames) : d'ici, la bibliothèque et ses disques ; d'un
// serveur fédéré, la copie de son listing — une lecture par console et par source, quel que soit le nombre de favoris.
// Rien n'est inventé : un jeu absent de sa source, une console partie, un serveur qui n'est plus fédéré le disent ; une
// source qui ne se lit pas (son refus, son silence) le dit aussi, sans déclarer le jeu disparu.

// La racine en toutes lettres, comme FEDERATION (admin/Federation.jsx) : `${ACCOUNT}/…` se calcule au chargement du
// module, que l'import circulaire SettingsPage → routes → ici atteint avant qu'ACCOUNT n'existe. Il valait `undefined`,
// et chaque lien menait à `/account/undefined/…`, renvoyé à Mon compte (Mes sauvegardes l'a montré le 2026-12-25).
export const FAVORITES = "/account/myfavorites";
export const favoritePath = (item) => `${FAVORITES}/game?${new URLSearchParams({ console: item.consoleId, ref: item.reference })}`;
// La source d'un favori : son serveur fédéré, sa ressource externe (`res<id>:`, `#808`), sinon ici — une lecture chacune.
const sourceKey = (item) => (item.serverId == null && resourceOfReference(item.reference) ? `res${resourceOfReference(item.reference)}` : item.serverId ?? "") + `|${item.consoleId}`;
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
export const titleOf = (item) => item.title || item.reference;

// CE QUE DEVIENT CHAQUE FAVORI : une fonction qui rend, pour un favori, `{console, game}` (son jeu trouvé), `{console,
// gone}` (`console` : sa console n'est plus ici ; `server` : son serveur n'est plus fédéré ; `game` : son jeu n'est
// plus chez sa source), `{console, refusal}` (sa source ne s'est pas lue : `denied`, `offline`, `failed`), ou undefined
// tant qu'on ne sait pas. Les serveurs fédérés se relisent ici une fois (`GET /servers`) : ceux de la page, vides tant
// qu'ils se lisent, feraient croire qu'un serveur est parti.
export function useFavoriteGames(items) {
    const { consoles, loadHere } = useData();
    const [reads, setReads] = useState({});
    const [federated, setFederated] = useState(null);
    const asked = useRef(new Set());
    const alive = useRef(true);
    const sources = [...new Set(items.map(sourceKey))];
    const wantsServers = items.some((item) => item.serverId != null);
    const playable = (consoleId) => (consoles || []).find((entry) => entry.id === consoleId && entry.method !== "remoteplay") || null;
    const known = (serverId) => Boolean(federated?.some((server) => String(server.id) === String(serverId)));

    useEffect(() => {
        alive.current = true;

        return () => {
            alive.current = false;
        };
    }, []);

    useEffect(() => {
        if (wantsServers && federated === null && !asked.current.has("servers")) {
            asked.current.add("servers");
            listServers().then((answer) => alive.current && setFederated(answer.ok ? answer.data || [] : []));
        }
    }, [wantsServers, federated]);

    useEffect(() => {
        if (!consoles) {
            return;
        }

        for (const source of sources) {
            const [serverId, consoleId] = source.split("|");
            const console = playable(consoleId);

            if (!console || asked.current.has(source) || (serverId && !serverId.startsWith("res") && (federated === null || !known(serverId)))) {
                continue;
            }
            asked.current.add(source);
            // Une ressource externe (`res<id>`) : ses jeux de la console, sous son nom.
            const reading = serverId.startsWith("res")
                ? listLentResources().then((answer) => {
                    const resource = (answer.ok ? answer.data || [] : []).find((entry) => `res${entry.id}` === serverId);

                    return resource ? readResourceGames(console, resource) : { ok: true, games: [] };
                })
                : readGames(console, serverId || null, loadHere);
            reading.then((result) => alive.current && setReads((previous) => ({ ...previous, [source]: result })));
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [consoles, federated, sources.join("\n")]);

    return (item) => {
        if (!consoles || (item.serverId != null && federated === null)) {
            return undefined;
        }
        const console = playable(item.consoleId);

        if (!console) {
            return { console: null, gone: "console" };
        }

        if (item.serverId != null && !known(item.serverId)) {
            return { console, gone: "server" };
        }
        const read = reads[sourceKey(item)];

        if (!read) {
            return undefined;
        }

        if (!read.ok) {
            return { console, refusal: read.refusal || "failed" };
        }
        const game = read.games.find((entry) => entry.reference === item.reference);

        return game ? { console, game } : { console, gone: "game" };
    };
}

// Pourquoi un favori n'a pas de fiche : son jeu, sa console ou son serveur partis, ou sa source qui ne se lit pas.
export const problemOf = (state, t) => (state?.gone ? t(`favorites.gone.${state.gone}`)
    : state?.refusal ? (state.refusal === "failed" ? t("games.loadFailed") : t(`games.peer.${state.refusal}`)) : null);

// D'où vient un favori, en court : celle de son jeu (originOf), sinon son serveur — nommé, ou par son numéro s'il n'est
// plus fédéré ; un jeu d'ici qui n'est plus là ne dit pas de quel disque il venait.
export const provenanceOf = (item, state, servers, t) => (state?.game ? originOf(state.game, servers, t)
    : item.serverId != null ? (state?.gone === "server" ? t("consoles.serverNamed", { id: item.serverId }) : serverName(servers, item.serverId)) : null);

// MES FAVORIS, RANGÉS ET LUS CHEZ LEUR SOURCE : `{favorites, items, stateOf, loading}` — par titre, puis par console ;
// `stateOf(item)` dit ce que chaque favori est devenu (useFavoriteGames) ; `loading` tant que la liste ou l'un d'eux se
// lit. La liste de cette page et celle de l'accueil « En direct » (Live.jsx) en sont faites.
export function useFavoriteList() {
    const favorites = useFavorites();
    const items = useMemo(() => [...favorites.items].sort((left, right) => collator.compare(titleOf(left), titleOf(right)) || collator.compare(left.consoleId, right.consoleId)), [favorites.items]);
    const stateOf = useFavoriteGames(items);

    return { favorites, items, stateOf, loading: !favorites.loaded || items.some((item) => stateOf(item) === undefined) };
}

// CE QUE DIT UNE LISTE SANS FAVORI : aucun ; ou qu'ils ne se lisent pas ; ou, chez un serveur exploré, qu'il faut d'abord
// s'y connecter (libs/favorites.js, `signIn`).
export const noFavoriteText = (favorites) => (favorites.signIn ? "favorites.signIn" : favorites.failed ? "favorites.unreadable" : "favorites.empty");

// CE QU'ON FAIT D'UN FAVORI, SOUS SA LIGNE : y jouer (sa fiche à l'écran, là où il se lance), sa fiche, ses sauvegardes — ici, ou chez son
// serveur fédéré —, le retirer. Son jeu parti, ou sa source muette : pourquoi, d'où il venait, et le retirer.
function FavoriteLinks({ item, state }) {
    const { t } = useTranslation();
    const { servers } = useData();
    const [pending, setPending] = useState(false);
    const problem = problemOf(state, t);

    const remove = async () => {
        setPending(true);
        const answer = await setFavorite(item, false);
        setPending(false);
        toast(answer.ok ? t("favorites.removed", { name: splitTitle(state?.game?.title || titleOf(item)).main }) : answer.detail || t("favorites.failed"), answer.ok ? "success" : "danger");
    };

    return (
        <>
            {problem ? <InfoRow label={t("facts.state")} value={problem} help={provenanceOf(item, state, servers, t)} /> : <GameLinks item={item} console={state.console} game={state.game} />}
            <NavRow id="fv-remove" label={t("favorites.remove")} opens="delete" pending={pending} onOpen={remove} />
        </>
    );
}

// UN SERVEUR FÉDÉRÉ QUI N'EST PAS DANS MA LISTE FE (chantier 107 ; retiré, ou jamais ajouté) : la fiche du jeu n'y serait pas, « Jouer » le
// dit au lieu d'ouvrir celle d'un autre jeu. UN JEU D'UNE RESSOURCE EXTERNE (`#808`), d'un ami ou d'ici, n'est dans aucune bibliothèque : il
// se télécharge, sur sa fiche (le porteur, 2026-11-25 : « la section "Play now or later" n'est pas valide pour les sources externes »).
function GameLinks({ item, console, game }) {
    const { t } = useTranslation();
    const navigate = useNavigate();
    const { open } = useSettingsNavigation();
    const { servers } = useData();
    const metadata = useGameMetadata(console.id, game.reference, romSource(game));
    const saves = useSavesLink(console, game, metadata);
    const unlisted = game.peer != null && !(servers || []).some((server) => String(server.id) === String(game.peer));

    return (
        <>
            {!fromResource(game) && game.resource == null && (
                <NavRow id="fv-play" label={t("gameAdmin.play")} disabled={unlisted} help={t(unlisted ? "catalog.download.libraryUnlisted" : "catalog.download.libraryHelp", { console: console.name })}
                    onOpen={() => navigate(gameScreenPath(console, game.reference))} />
            )}
            <NavRow id="fv-sheet" label={t("favorites.sheet")} help={t("favorites.sheetHelp")} onOpen={() => open(favoritePath(item), "fv-sheet", { game })} />
            <NavRow id="fv-saves" label={t("catalog.saves.label")} help={saves === undefined ? t("settings.loading") : saves.path ? saves.help : saves.reason} pending={saves === undefined}
                disabled={!saves?.path}
                onOpen={() => open(saves.path, "fv-saves")} />
        </>
    );
}

// LA LISTE — par titre, feuilletée (sa page dans l'adresse : ses lignes ouvrent une page) ; la recherche sur le titre et la
// console (chantier 81 : un listing a toujours sa recherche).
export default function Favorites() {
    const { t } = useTranslation();
    const { favorites, items, stateOf, loading } = useFavoriteList();
    const [read, update] = useQueryState();
    const { row, shows, turn } = useOpenRow();
    const matches = matching(read("q"));
    const found = items.filter((item) => matches(stateOf(item)?.game?.title, titleOf(item), stateOf(item)?.console?.name, item.consoleId));

    return (
        <SettingsPage title={t("settings.items.myFavorites.label")}>
            <Section title={t("library.gamesTitle")} help={t("favorites.help")} sense="play">
                <Listing items={found} loading={loading} search={read("q")} onSearch={(q) => update({ q, page: null, open: null })} placeholder={t("favorites.search")}
                    page={read("page")} onPage={turn} opened={(item) => shows(favoriteKey(item.consoleId, item.reference))}
                    empty={t(noFavoriteText(favorites))}
                    placeholderRow={() => <PlaceholderRow lead="cover" />}
                    render={(item) => {
                        const state = stateOf(item);
                        const key = favoriteKey(item.consoleId, item.reference);

                        return (
                            <BandRow key={key} id={`fv-${key}`} label={state?.game?.title || titleOf(item)}
                                lead={<GameCover consoleId={item.consoleId} reference={item.reference} game={romSource(state?.game || { peer: item.serverId })} />}
                                help={[state?.console?.name || item.consoleId, problemOf(state, t)].filter(Boolean)} {...row(key)}>
                                <FavoriteLinks item={item} state={state} />
                            </BandRow>
                        );
                    }} />
            </Section>
            {/* LE GUIDE (le porteur, 2026-11-16 : « Toujours proposer des liens vers la documentation si possible »). */}
            <GuideSection guides={[["library", "keep-favorites"]]} />
        </SettingsPage>
    );
}
