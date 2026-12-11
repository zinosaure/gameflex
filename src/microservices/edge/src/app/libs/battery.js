// LA CHARGE DE L'APPAREIL QU'ON TIENT, pour l'en-tête (`#887` ; le porteur, 2026-12-07 : « pour la version mobile,
// dans le header à côté de l'horloge, il faut aussi le pourcentage de la batterie. Par exemple : 80% • 23:55 »).
// Un téléphone ou une tablette seulement, comme les pastilles d'une partie (PlayShell, `isHandheld`) : ni un PC, ni
// GameFlex OS, ni la fenêtre de l'AppImage, dont les navigateurs répondent « 100 % » même sans batterie.
// D'où elle vient, jamais relue à l'horloge :
// - dans l'application (capacité `devicePower`), le kernel du téléphone, sujet `power` : Android annonce chaque
//   changement (SetPower), le kernel ne pousse que quand le pourcentage change (mobileapp/kernel/power.go) ;
// - dans un navigateur, `navigator.getBattery()` et son `levelchange`. Chrome ne le donne qu'en https : sur une adresse
//   en http, rien ne s'affiche.
// Rend un entier (0 à 100), ou null.
import { useEffect, useState } from "react";
import { readToken } from "./api.js";
import { can, useData } from "./data.jsx";
import { isMobileDevice, isTabletDevice } from "./device-detection.js";
import { kernelReachable, useKernelChannel, useKernelTopic } from "./kernel-channel.js";

export function useBattery() {
    const { capabilities } = useData();
    const [handheld] = useState(() => isMobileDevice() || isTabletDevice());
    const [percent, setPercent] = useState(null);
    const fromKernel = handheld && can(capabilities, "devicePower");
    const token = readToken();
    const channel = useKernelChannel(fromKernel && kernelReachable(token) ? { origin: "", token: token || "" } : null);

    useKernelTopic(channel, fromKernel ? "power" : null, null, (power) => setPercent(Number.isFinite(power?.batteryPercent) ? power.batteryPercent : null));

    useEffect(() => {
        if (!handheld || fromKernel || typeof navigator.getBattery !== "function") {
            return undefined;
        }
        let battery = null;
        let gone = false;
        const read = () => setPercent(Math.round(battery.level * 100));

        navigator.getBattery().then((found) => {
            if (gone) {
                return;
            }
            battery = found;
            read();
            battery.addEventListener("levelchange", read);
        }).catch(() => {});

        return () => {
            gone = true;
            battery?.removeEventListener("levelchange", read);
        };
    }, [handheld, fromKernel]);

    return handheld ? percent : null;
}
