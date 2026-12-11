// OUVRIR UN WEBSOCKET SANS QU'IL PUISSE TOUT RETENIR (#911).
//
// Chrome n'ouvre qu'une connexion WebSocket à la fois vers un même serveur (même adresse, même port) : les autres
// attendent qu'elle aboutisse ou échoue (RFC 6455, §4.1). Une seule tentative pendue retient donc TOUS les sockets de la
// page : le canal du kernel, celui du child, celui du flux, la signalisation de la passerelle.
//
// C'est ce qui est arrivé au porteur (2026-12-08) : Android a coupé les connexions de Chrome quand il est passé à une
// autre application, la page a voulu se reconnecter pendant que le réseau lui était refusé, et ces tentatives sont
// restées pendues. Au retour, le réseau était là, mais « Reprendre » attendait derrière elles : « Connexion au flux »,
// sans fin, jusqu'au rechargement. Reproduit dans le vrai Chrome : les connexions tuées, les nouvelles sans réponse
// pendant 70 s, puis le réseau rendu ; la reprise attendait encore 40 s plus tard, et tous les sockets de la page
// étaient « en ouverture » (docs/reports/2026-12-08-911-reprise/).
//
// Deux règles, ici et nulle part ailleurs :
//   - une ouverture a CONNECT_DEADLINE_MS pour aboutir, puis elle est abandonnée. Le socket se ferme (code 1006), et
//     celui qui l'a ouvert réessaie comme après toute autre coupure ;
//   - au RETOUR de la page (l'onglet redevient visible, la page revient de l'historique, le réseau revient), une
//     ouverture qui traîne est abandonnée tout de suite, et ceux qui suivent leur connexion sont prévenus (`onWake`) :
//     un canal fermé se rouvre sans attendre la fin de son délai, un canal ouvert vérifie qu'il répond encore. Une page
//     gelée n'exécute aucun minuteur : la première règle ne suffit pas.
//
// Tout socket qu'edge ouvre passe par `openSocket`.

const CONNECT_DEADLINE_MS = 8000;
// Au retour, une ouverture plus vieille que ça date d'avant : elle est abandonnée.
const STALE_ON_WAKE_MS = 2000;

const opening = new Set();
const wakeListeners = new Set();

// openSocket — `new WebSocket(url)`, avec un délai d'ouverture. Rend le socket : l'appelant pose ses gestionnaires comme
// d'habitude ; une ouverture abandonnée lui arrive comme une fermeture.
export function openSocket(url, protocols) {
    const socket = protocols ? new WebSocket(url, protocols) : new WebSocket(url);
    const entry = { socket, startedAt: Date.now() };
    const settle = () => {
        opening.delete(entry);
        clearTimeout(entry.timer);
    };
    entry.timer = setTimeout(() => {
        settle();
        if (socket.readyState === WebSocket.CONNECTING) {
            socket.close();
        }
    }, CONNECT_DEADLINE_MS);
    opening.add(entry);
    socket.addEventListener("open", settle);
    socket.addEventListener("close", settle);

    return socket;
}

// onWake — appelé au retour de la page, et quand une page soupçonne sa connexion (wakeSockets). Rend de quoi se
// désabonner.
export function onWake(listener) {
    wakeListeners.add(listener);

    return () => wakeListeners.delete(listener);
}

// wakeSockets — faire comme au retour de la page : abandonner les ouvertures qui traînent, prévenir les canaux. La page
// de jeu s'en sert quand l'image s'arrête.
export function wakeSockets() {
    const now = Date.now();
    for (const entry of [...opening]) {
        if (now - entry.startedAt > STALE_ON_WAKE_MS && entry.socket.readyState === WebSocket.CONNECTING) {
            opening.delete(entry);
            clearTimeout(entry.timer);
            entry.socket.close();
        }
    }
    wakeListeners.forEach((listener) => listener());
}

if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "visible") {
            wakeSockets();
        }
    });
    window.addEventListener("pageshow", wakeSockets);
    window.addEventListener("online", wakeSockets);
}
