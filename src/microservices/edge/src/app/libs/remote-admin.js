import { createContext, useContext, useEffect, useState } from "react";
import { fetchMe, openRemoteAdminSession } from "./api.js";
import { peerHost } from "./federation.js";

// ADMINISTRER UN SERVEUR FÉDÉRÉ DEPUIS LE SIEN (chantier 73) : les mêmes pages de l'administration, sous son code
// (`/<code>/admin/…`, le porteur, 2026-12-21), dont chaque appel part chez ce serveur (libs/api.js, `setRemoteTarget`).
// PAR FÉDÉRER MON COMPTE (chantier 107 ; le porteur, 2026-12-25 : « Je pense que c'est mieux de mettre "Ce serveur peut
// m'admistrer" dans fédérer mon compte. C'est mieux comme ça, parce que là au moins on saura qui fait des modifications
// sur le serveur ») : la session d'administration vient de MON compte de là-bas, par la connexion qui m'y fait jouer,
// quand elle le permet (« Ce serveur peut m'administrer », coupé par défaut) — ce sont mes modifications, à mon nom. Plus
// par le jumelage. `RemoteAdminContext` : le serveur visé (`{serverId, name}`), null en local ; les pages ne le lisent
// pas, seul le titre (la pastille orange) le fait. Le routeur a son code pour base : une adresse `/admin/…` y reste chez
// lui.
export const RemoteAdminContext = createContext(null);

export const useRemoteAdmin = () => useContext(RemoteAdminContext);

// CE QU'ON ADMINISTRE D'UN SERVEUR FÉDÉRÉ (le porteur, 2026-11-19 : « membres, fédération, consoles, remoteplay, logs et
// rescan dans un premier temps ») : la clé de chaque entrée de l'administration — les consoles par leurs deux listes, Tout
// rescanner par les Réglages du serveur, qui n'en montrent alors que lui (admin/Settings.jsx) ; la fédération par ses
// trois lignes, ses jumelages, le code d'un autre serveur et le mode découverte (le 2026-12-22 : des lignes de la liste,
// plus des sections de sa page). Leurs données sont les siennes : un second fournisseur de données, lu chez lui
// (DataProvider `remote`, P3).
export const REMOTE_PAGES = ["members", "federation", "fedPairingCode", "fedDiscovery", "retrogaming", "streamex", "consoles", "remotePlay", "logs", "serverConfig",
    "rescan"].map((key) => ({ key }));

// PUIS-JE ADMINISTRER CE SERVEUR, D'ICI ? Ma session chez lui (peerHost, celle qui joue), puis son `/auth/me` : la
// connexion le permet (`remote_admin`, vrai pour un compte administrateur seulement), et exige ou non mon code PIN de
// fédération (`pin_required`). `{ok: true, host, pinRequired, account}` (`account` : mon nom affiché là-bas), ou
// `{ok: false, code}` — `adminOff` (elle ne le permet pas), ou le refus de la session (`noFederatedAccount`,
// `accountRefused`, `serverUnreachable`). `server` : `{id, link}`, l'entrée de ma liste FE.
export async function adminThere(server) {
    const opened = await peerHost(server);

    if (!opened.ok) {
        return { ok: false, code: opened.code || "serverUnreachable" };
    }
    const me = await fetchMe(opened.host);

    if (!me.ok) {
        return { ok: false, code: me.status === 0 ? "serverUnreachable" : "adminOff" };
    }

    return me.item?.remote_admin
        ? { ok: true, host: opened.host, pinRequired: Boolean(me.item.pin_required), account: me.item.display_name || me.item.username || "" }
        : { ok: false, code: "adminOff" };
}

// LA SESSION D'ADMINISTRATION, ouverte chez lui avec ma session de joueur (`host`) et le code PIN tapé quand la connexion
// l'exige : `{ok: true, host}` — la même adresse, la session d'administration —, ou `{ok: false, code, retryAfter}` :
// `pinRequired`, `pinRefused`, `pinBlocked` (comme au lancement), `remote_admin_off`.
export async function openAdminThere(host, pin = "") {
    const answer = await openRemoteAdminSession(host, pin);

    return answer.ok && answer.item?.access_token
        ? { ok: true, host: { origin: host.origin, token: answer.item.access_token } }
        : { ok: false, code: answer.refusal || (answer.status === 0 ? "serverUnreachable" : "remote_admin_off"), retryAfter: answer.retryAfter || 0 };
}

export function useAdminThere(server) {
    const [admin, setAdmin] = useState(false);

    useEffect(() => {
        if (!server?.id) {
            return undefined;
        }
        let cancelled = false;
        adminThere(server).then((answer) => !cancelled && setAdmin(answer.ok));

        return () => {
            cancelled = true;
        };
    }, [server?.id]);

    return admin;
}
