import React from "react";
import { useTranslation } from "react-i18next";
import { counted, formatSize, gameIdOf, writtenDay } from "../libs/format.js";
import { EmptyRow } from "./EmptyRow.jsx";
import { InfoRow } from "./InfoRow.jsx";
import NavRow from "./NavRow.jsx";
import { DEFAULT_PILL, STATUS_PILL } from "./Pill.jsx";
import { Note } from "./Note.jsx";
import { PlaceholderRow } from "./PlaceholderRow.jsx";
import { Rows } from "./Rows.jsx";

// LES INFORMATIONS D'UN JEU, UNE SEULE FORME (le porteur, 2026-11-23 : « tout doit rester cohérent », « le côté front doit
// être comme un framework ») : l'engrenage d'un jeu (GameSettings.jsx), sa fiche du Catalogue et de Mes favoris, sa page
// des Réglages (d'ici, d'un ami, d'une ressource externe) — chaque renseignement à sa place et avec son icône. TOUS LES
// CHAMPS D'UN JEU, TOUJOURS, « - » quand on ne sait pas (le porteur, 2026-11-25 : « Il faut tous les éléments par défaut et
// si pas de valeur alors c'est un "-" qu'on met ») : la console, la source, la sortie, l'éditeur, le développeur, les
// genres, la série, les joueurs, l'identifiant, la taille, le statut (le nombre de fichiers est parti : « la
// ligne file qui ne sert à rien en vrai », le porteur, 2026-11-25). Ce qui ne vaut que pour une page
// (le chemin, le moteur, la date d'une sauvegarde, « déjà ici ») n'y est que quand elle le donne ; les détails d'une
// sauvegarde (`complete` à faux) ne montrent que ce que la page donne. Une seule couleur, celle
// de la section. `facts` : ce que la page sait du jeu (`console`, `origin`, `here` — déjà dans la
// bibliothèque —, `status` et `statusNote`, `series`, `players`, `gameId`, `path` — son chemin depuis le dossier des jeux —,
// `engine`, `date` — celle d'une sauvegarde —, `sizeBytes` ; `onStatus` — la ligne Statut ouvre alors la page du statut
// et de son historique, sur la page d'un jeu d'ici : `#846`) ;
// `account` — le compte sous lequel on jouera un jeu fédéré, `{value, tone, help}` (chantier 100), ou `{choices, help}` au
// client de la fédération, qui en garde plusieurs par serveur : le sélecteur (`{value, options, onChange}`) ;
// `metadata` : sa fiche (undefined : elle se lit, une ligne fantôme) ; `refusal` : pourquoi elle ne se lit pas ; `sources` :
// d'où vient la fiche (sourcesOf, libs/metadata.js), cités sous les lignes ; `children` : des lignes en tête (pourquoi le jeu
// ne partirait pas d'ici).
export function GameFacts({ facts = {}, metadata = null, refusal = null, sources = [], complete = true, children = null }) {
    const { t, i18n } = useTranslation();
    const joined = (values) => (values || []).join(", ");
    const status = facts.status || null;
    // `complete` à faux : seulement ce que la page donne (les détails d'une sauvegarde, Mes sauvegardes).
    const dash = (value) => (complete && (value === null || value === undefined || value === "") ? "-" : value);
    const told = { label: t("games.status"), value: status ? t(`status.${status}`) : dash(null), state: status ? STATUS_PILL[status] : DEFAULT_PILL, help: status ? facts.statusNote : null };

    return (
        <>
            <Rows>
                {children}
                <InfoRow label={t("catalog.console")} value={dash(facts.console)} />
                <InfoRow label={t("game.origin")} value={dash(facts.origin)} />
                {/* LE COMPTE D'UN JEU FÉDÉRÉ (chantier 100, idée 5), sous Provenance : `{value, tone, help}` ; pas de
                    ligne pour un jeu d'ici. Au client de la fédération de même : une entrée par compte (chantier 107). */}
                {facts.account && <InfoRow label={t("game.account")} value={dash(facts.account.value)} help={facts.account.help || null}
                    state={facts.account.tone || DEFAULT_PILL} />}
                {facts.here && <InfoRow label={t("games.status")} value={t("gameAdmin.alreadyHere")} />}
                {metadata === undefined && <PlaceholderRow help={false} />}
                {refusal && <EmptyRow icon="bi-journal-x" text={refusal} />}
                <InfoRow label={t("gameAdmin.fields.releaseDate")} value={dash(writtenDay(metadata?.releaseDate, i18n.language))} />
                <InfoRow label={t("gameAdmin.fields.publishers")} value={dash(joined(metadata?.publishers))} />
                <InfoRow label={t("gameAdmin.fields.developers")} value={dash(joined(metadata?.developers))} />
                <InfoRow label={t("gameAdmin.fields.genres")} value={dash(joined(metadata?.genres))} />
                <InfoRow label={t("gameAdmin.fields.series")} value={dash(metadata?.series || facts.series)} />
                <InfoRow label={t("game.players")} value={Number(metadata?.players || facts.players) > 0 ? counted(t, "players", metadata?.players || facts.players) : dash(null)} />
                <InfoRow label={t("gameAdmin.fields.gameId")} value={dash(gameIdOf(facts.gameId) || gameIdOf(metadata?.gameId))} />
                <InfoRow label={t("resources.filePath")} value={facts.path} />
                <InfoRow label={t("gear.engine")} value={facts.engine} />
                <InfoRow label={t("facts.date")} value={facts.date} />
                <InfoRow label={t("game.size")} value={dash(formatSize(facts.sizeBytes))} />
                {/* EN DERNIER, PARTOUT : là où il ouvre sa page, un lien vient après ce qui se lit (le porteur, 2026-12-30). */}
                {facts.onStatus ? <NavRow id="g-status" {...told} onOpen={facts.onStatus} /> : <InfoRow {...told} />}
            </Rows>
            {sources.length > 0 && (
                <Note>
                    <b className="text-body">{t("game.sources")}</b>{" "}
                    {sources.map((source, index) => (
                        <React.Fragment key={source.label}>
                            {index > 0 && ", "}
                            {source.href ? <a href={source.href} target="_blank" rel="noopener noreferrer" data-nav>{source.label}</a> : source.label}
                        </React.Fragment>
                    ))}
                </Note>
            )}
        </>
    );
}
