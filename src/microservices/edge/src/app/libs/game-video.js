import i18n from "../i18n.js";

// CE NAVIGATEUR SAIT-IL LIRE L'IMAGE D'UNE PARTIE (`#1023`) ? Elle voyage en H.264, le seul codec que la passerelle émet. Un
// Chromium sans les codecs sous licence ne l'a pas ; Firefox ne l'a qu'avec le module OpenH264, qu'il télécharge de
// lui-même peu après son installation et que l'on peut éteindre. La négociation échouait alors sans un mot : « Démarrage
// de l'émulation… », sans fin. SA PROPRE OFFRE LE DIT, en vingt millisecondes ; ses capacités, non (Firefox y met toujours
// H.264). Un oui se retient ; un non se redemande : le module a pu arriver depuis.
let readable = false;

export async function readsGameVideo() {
    if (readable) {
        return true;
    }
    if (typeof RTCPeerConnection === "undefined") {
        return false;
    }
    const connection = new RTCPeerConnection();

    try {
        connection.addTransceiver("video", { direction: "recvonly" });
        readable = /\bH264\//i.test((await connection.createOffer()).sdp);

        return readable;
    } catch {
        // Un navigateur qui ne sait pas répondre : on essaie la partie.
        return true;
    } finally {
        connection.close();
    }
}

// Ce qu'on en dit : quel navigateur prendre, ou ce qui manque à Firefox.
export const noGameVideo = () => i18n.t(/firefox/i.test(navigator.userAgent) ? "play.noVideoFirefox" : "play.noVideo");
