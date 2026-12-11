// Route : /settings/consoles/<console>/games/<source>/status?ref= — le statut d'un jeu et son historique (`#846`, SheetPage,
// ../Games.jsx), ouverte par la ligne Statut de ses Détails.
import React from "react";
import { GameStatus } from "../../server/consoles/GameMetadata.jsx";
import { SheetPage } from "../Games.jsx";

export default function Status() {
    return <SheetPage key="status" titleKey="gameAdmin.statusPage" part={GameStatus} />;
}
