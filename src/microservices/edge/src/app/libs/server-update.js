import { useEffect, useState } from "react";
import { fetchServerUpdate } from "./api.js";
import { can, useAuth, useData } from "./data.jsx";

// UNE NOUVELLE VERSION DE GAMEFLEX POUR CE SERVEUR (chantier 111, `#1041`) : son numéro, à un administrateur, sinon null. Le kernel
// lit la fiche publiée une fois par jour au plus ; la page ne le lui demande qu'une fois. La marque orange suit le chemin
// qui y mène : le menu, « Ce serveur » dans À propos, et sa page, avec la commande à lancer.
let asked = null;

// L'interrupteur a changé : la prochaine page redemande.
export const forgetServerUpdate = () => {
    asked = null;
};

export function useServerUpdate() {
    const { isAdmin } = useAuth();
    const { capabilities } = useData();
    const wanted = isAdmin && can(capabilities, "serverUpdate");
    const [latest, setLatest] = useState(null);

    useEffect(() => {
        if (!wanted) {
            return undefined;
        }
        let cancelled = false;
        asked = asked || fetchServerUpdate();
        asked.then((answer) => !cancelled && setLatest(answer.ok && answer.data?.newer ? answer.data.latest : null));

        return () => {
            cancelled = true;
        };
    }, [wanted]);

    return wanted ? latest : null;
}
