import { useEffect, useState } from "react";
import { recentGames } from "./api.js";
import { CLIENT } from "./client.js";
import { federatedId, useAuth, useData } from "./data.jsx";
import { federatedId as prefixedReference } from "./federated-host.js";
import { peerHost } from "./federation.js";

// MES DERNIERS JEUX (chantier 111, `#1039`) : ce que l'historique des parties a de plus récent, chaque jeu une fois, par sa
// dernière partie — les miens ici, ou ceux de mon compte chez le serveur exploré, comme mes favoris (libs/favorites.js). Un
// jeu : la forme d'un favori (`{consoleId, reference, serverId, title}`), avec `startedAt` et `seconds`. `kept` : le
// serveur retient les parties. Rien tant que ce n'est pas lu, ni chez un serveur où je ne suis pas connecté. `after` : ce
// qui le fait relire (une partie finie).
const NOTHING = { loaded: false, kept: false, items: [] };

export function useRecentGames(after) {
    const { user } = useAuth();
    const { chosenServer, servers } = useData();
    const federated = CLIENT ? "" : federatedId(chosenServer);
    const server = federated ? servers.find((entry) => String(entry.id) === federated) || null : null;
    const key = user && !CLIENT && (!federated || server) ? `${federated}|${user.username}` : null;
    const [recent, setRecent] = useState({ key: null, ...NOTHING });

    useEffect(() => {
        if (!key) {
            return undefined;
        }
        let cancelled = false;
        const opening = server ? peerHost(server) : Promise.resolve({ ok: true, host: null });

        opening.then((opened) => (opened.ok ? recentGames(opened.host) : { ok: false })).then((answer) => {
            if (cancelled) {
                return;
            }
            const rows = answer.ok ? answer.item?.games || [] : [];
            setRecent({
                key, loaded: true, kept: Boolean(answer.ok && answer.item?.kept), items: rows.map((row) => ({
                    consoleId: row.console_id, reference: server ? prefixedReference(server.id, row.reference) : row.reference, serverId: server ? server.id : null,
                    title: row.title || "", startedAt: row.started_at, seconds: row.seconds,
                })),
            });
        });

        return () => {
            cancelled = true;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [key, after]);

    return recent.key === key ? recent : NOTHING;
}
