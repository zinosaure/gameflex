import { useEffect, useState } from "react";
import { useAuth, useData } from "./data.jsx";
import { subscribeTopic } from "./kernel-channel.js";

// LE STOCKAGE DE GAMEFLEX QUAND IL EST PRESQUE PLEIN (`#1042`) : `{freeBytes, totalBytes, at}`, à un administrateur et chez lui ;
// sinon null. Le kernel le dit de lui-même (le sujet `space`, storage.LowSpace) : une partie qui change, un téléchargement
// qui avance.
export function useLowSpace() {
    const { isAdmin } = useAuth();
    const { chosenServer } = useData();
    const here = isAdmin && !chosenServer;
    const [space, setSpace] = useState(null);

    useEffect(() => {
        if (!here) {
            return undefined;
        }
        const stop = subscribeTopic("space", (found) => setSpace(found ? { ...found, at: Date.now() } : null), () => setSpace(null));

        return () => {
            stop();
            setSpace(null);
        };
    }, [here]);

    return space;
}
