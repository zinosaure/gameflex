// LE SOCKET DU RECHARGEMENT À CHAUD DE LA DEV (#911), avec le délai d'ouverture des autres (libs/open-socket.js).
//
// webpack-dev-server ouvre son propre WebSocket (`/ws`), vers le même serveur que tous les sockets de la page. Une
// tentative pendue retient tous les autres : Chrome n'en ouvre qu'une à la fois vers un même serveur. Après une coupure
// (essai 4 du rapport docs/reports/2026-12-08-911-reprise/), c'est lui qui a retenu la file 72 s, quand tous les nôtres
// abandonnaient au bout de 8 s. Il passe donc par `openSocket`, comme eux. La release n'a pas ce socket.
//
// Le contrat est celui de webpack-dev-server/client/clients/WebSocketClient.js (`client.webSocketTransport`).
import { openSocket } from "./open-socket.js";

export default class HotReloadSocket {
    constructor(url) {
        this.client = openSocket(url);
    }

    onOpen(listener) {
        this.client.onopen = listener;
    }

    onClose(listener) {
        this.client.onclose = listener;
    }

    onMessage(listener) {
        this.client.onmessage = (event) => listener(event.data);
    }
}
