// Route : /about — À PROPOS (chantier 107 ; le porteur, 2026-12-21 : « Dans réglages, tu rajoutes le lien "A propos du
// serveur" qui va ouvrir une page /about » ; « retire la section "Soutien" dans le menu flottant pour le rajouter dans la
// page /about ») : ce serveur, ce qui se télécharge, le projet — une bande chacun ; elle se lit sans compte. CHAQUE LISTE DANS
// SON DOSSIER (le porteur, 2026-12-24) : ses groupes ici, ce que les trois partagent dans settings/Settings.jsx.
import { CLIENT } from "../libs/client.js";
import { item } from "../settings/Settings.jsx";

// La bande d'un serveur : le nôtre, ici, et celui qu'on explore, dont la page est tout « À propos » (ThisServer.jsx).
export const SERVER_BAND = { icon: "bi-hdd-network", tone: "sky" };

// SES GROUPES, chacun de racine `about` ; `has` : une capacité de l'hôte.
export const aboutGroups = ({ has }) => [
    // CE SERVEUR (chantier 107) : ce que le serveur principal dit de lui, sans rien de privé (about/ThisServer.jsx) — GameFlex FE
    // n'est pas un serveur.
    { key: "thisServer", root: "about", ...SERVER_BAND, items: [item("thisServer", !CLIENT)] },
    { key: "downloads", root: "about", icon: "bi-cloud-arrow-down", tone: "green", items: [item("download", has("appDownload"))] },
    // LE PROJET SUR GITHUB (le porteur, 2026-11-14, chantier 53, P13) : le dépôt public et chacun de ses documents ; ses
    // auteurs ; le soutenir. LA LICENCE, CACHÉE POUR LE MOMENT (le porteur, le même jour) : sa page reste (LicencePage), son
    // entrée revient en décommentant la ligne.
    {
        key: "project", root: "about", icon: "bi-heart", tone: "rose", items: [
            item("gameflex"),
            // item("licence", isAdmin),
            item("credits"),
            item("supportUs"),
        ],
    },
];
