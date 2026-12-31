import { useState } from "react";
import { useTranslation } from "react-i18next";
import { isFavorite, setFavorite, useFavorites } from "../libs/favorites.js";
import { splitTitle } from "../libs/visuals.js";
import { toast } from "../shell/Toasts.jsx";

// LE FAVORI D'UN JEU ET SON GESTE, partout où il se pose ou se retire : l'étoile de sa fiche, son engrenage, sa page des
// Réglages, celle de Mes favoris. `rom` : `{reference, title, peer}`, son premier disque et le serveur d'un jeu fédéré.
// Rend `{on, loaded, pending, toggle}` ; le geste se dit en toast, sous `name` (son titre, sans version ni région).
// `onRemoved` : il vient de quitter mes favoris.
export function useFavorite(consoleId, rom, { name = null, onRemoved = null } = {}) {
    const { t } = useTranslation();
    const favorites = useFavorites();
    const [pending, setPending] = useState(false);
    const on = Boolean(rom) && isFavorite(favorites, consoleId, rom.reference);

    const toggle = async () => {
        setPending(true);
        const answer = await setFavorite({ consoleId, reference: rom.reference, serverId: rom.peer ?? null, title: rom.title }, !on);
        setPending(false);
        toast(answer.ok ? t(on ? "favorites.removed" : "favorites.added", { name: name || splitTitle(rom.title).main }) : answer.detail || t("favorites.failed"),
            answer.ok ? "success" : "danger");

        if (answer.ok && on) {
            onRemoved?.();
        }
    };

    return { on, loaded: favorites.loaded, pending, toggle };
}
