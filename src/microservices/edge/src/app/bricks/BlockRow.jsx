import React from "react";

// UNE LIGNE LIBRE dans un groupe (une scène, un calendrier, un QR code) : le contenu sur toute la largeur.
export function BlockRow({ children }) {
    return <div className="gf-row gf-field">{children}</div>;
}
