// LES OCTETS QUE LA PAGE A REÇUS (chantier 109, `#989` ; le porteur, 2026-12-24 : « la consommation de Mb/Gb ») : ce qui
// est vraiment arrivé à cet appareil, et non une estimation tirée du débit. Chaque connexion de la passerelle
// (GatewayWebRTC.jsx) note le total de son transport à chacun de ses relevés (toutes les deux secondes, celui qui guette
// une image figée) ; une connexion refermée (une reconnexion, la page qui part) garde son dernier total. L'historique
// des parties (libs/play-history.js) en retranche ce qui avait été reçu avant sa partie.
const peers = new Map();
let gone = 0;

// noteReceived — le total que la connexion `peer` a reçu jusqu'ici ; il ne baisse jamais.
export function noteReceived(peer, total) {
    if (peer && Number.isFinite(total) && total > (peers.get(peer) || 0)) {
        peers.set(peer, total);
    }
}

// forgetPeer — la connexion se referme : son dernier total reste compté.
export function forgetPeer(peer) {
    if (peers.has(peer)) {
        gone += peers.get(peer);
        peers.delete(peer);
    }
}

// receivedBytes — tout ce que la page a reçu par la passerelle depuis son chargement.
export function receivedBytes() {
    let total = gone;
    peers.forEach((value) => {
        total += value;
    });

    return total;
}

// transportBytes — le total d'un relevé (getStats) : le transport (l'image, le son, les canaux de données et leurs
// en-têtes), sinon la somme des flux reçus.
export function transportBytes(report) {
    let transport = 0;
    let streams = 0;
    report.forEach((entry) => {
        if (entry.type === "transport") {
            transport += entry.bytesReceived || 0;
        } else if (entry.type === "inbound-rtp") {
            streams += (entry.bytesReceived || 0) + (entry.headerBytesReceived || 0);
        }
    });

    return transport || streams;
}
