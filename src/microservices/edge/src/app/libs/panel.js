import { useLocation, useNavigate } from "react-router-dom";

// UNE PAGE OUVERTE SUR UN ÉCRAN EST DANS SON ADRESSE (`?panel=`) : l'engrenage d'un jeu, celui d'une console Remote Play, leurs
// pages. L'écran reste dessous, tel qu'on l'a laissé ; le Retour du navigateur (et celui d'Android) referme la page au lieu de
// quitter l'écran, et un rechargement la retrouve. `panelDepth`, dans l'état de l'adresse, compte celles qu'on a empilées.
//
// Rend [panel, { open, swap, close }] : `open(nom)` en ouvre une de plus ; `swap(nom)` passe à une voisine sans empiler — le
// retour ramène alors à l'écran ; `close()` revient à ce qui est dessous.
export function usePanel() {
    const location = useLocation();
    const navigate = useNavigate();
    const depth = location.state?.panelDepth || 0;
    const go = (name, replace) => {
        const params = new URLSearchParams(location.search);

        if (name) {
            params.set("panel", name);
        } else {
            params.delete("panel");
        }
        const query = params.toString();
        navigate(`${location.pathname}${query ? `?${query}` : ""}`, { replace, state: { ...location.state, panelDepth: replace ? depth : depth + 1 } });
    };

    return [new URLSearchParams(location.search).get("panel"), {
        open: (name) => go(name, false),
        swap: (name) => go(name, true),
        close: () => (depth > 0 ? navigate(-1) : go(null, true)),
    }];
}
