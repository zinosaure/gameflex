import React from "react";
import { qrImage } from "../libs/share-link.js";

// UN QR CODE À SCANNER, sur son fond blanc, au milieu : l'adresse d'un serveur, l'appairage d'un téléphone, une clé de double
// authentification, un tunnel. Dessiné ici, dans la page : ce qu'il porte ne part vers aucun service.
export function QrCode({ value, alt = "" }) {
    return <div className="gf-qr"><img src={qrImage(value)} alt={alt} /></div>;
}
