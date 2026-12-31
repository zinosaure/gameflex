import { useEffect, useRef } from "react";
import { playedHost, startPlayHistory, updatePlayHistory } from "./api.js";
import { receivedBytes } from "./received-bytes.js";

// L'HISTORIQUE D'UNE PARTIE (chantier 109, `#989` ; le porteur, 2026-12-25 : une partie chez un serveur ami « compte sur
// le serveur fédéré ») : la page qui joue ou regarde avec un compte ouvre sa ligne chez le serveur de la partie (le
// mien, ou le serveur ami avec ma session de là-bas : playedHost), dès que son canal est prêt ; elle y dit les octets
// reçus depuis (libs/received-bytes.js) quand elle passe en arrière-plan (un téléphone qui coupe l'application ne
// prévient pas), et la ferme en partant. Une page tuée la laisse ouverte : le kernel la ferme à la fin de la partie.
// La partie d'un administrateur ouverte pour y travailler (`private`, le client Steam des Réglages) ne compte pas.
//
// `role` (`#930`) : ce qu'on y fait, `owner` (sa partie), `player` (celle d'un autre, une manette en main) ou `spectator`.
// Tout le monde arrive en spectateur : la ligne devient celle d'un joueur à la première manette, et le reste. Le serveur
// ne retient peut-être pas les parties regardées (il répond sans ligne) : prendre une manette en ouvre alors une.
export function usePlayHistory(session, enabled, role) {
    const id = session?.id || "";
    const visit = useRef(null);
    const latest = useRef(role);
    latest.current = role;

    useEffect(() => {
        if (!enabled || !id || session.private) {
            return undefined;
        }
        const host = playedHost();
        let baseline = 0;
        let entry = null;
        let ended = false;
        const received = () => Math.max(0, Math.round(receivedBytes() - baseline));
        const update = (change) => (entry ? updatePlayHistory(entry, { ...change, bytes_received: received() }, host).catch(() => {}) : null);
        // Une console à distance se range sous l'identifiant de sa console (`rp-ps5`), comme sa page.
        const consoleId = String(session.consoleId || "").toLowerCase();
        const open = async (as) => {
            baseline = receivedBytes();
            const answer = await startPlayHistory({
                console_id: session.platform === "remoteplay" && !consoleId.startsWith("rp-") ? `rp-${consoleId}` : consoleId,
                reference: String(session.reference || id),
                title: session.title || session.game || "",
                go_session_id: id,
                role: as,
            }, host).catch(() => null);
            entry = answer?.ok ? answer.item?.id ?? null : null;

            if (ended) {
                update({ ended: true });
            }
        };
        const seen = { role: latest.current, opened: open(latest.current) };
        visit.current = {
            play: () => {
                if (seen.role === "spectator") {
                    seen.role = "player";
                    seen.opened = seen.opened.then(() => (ended ? null : entry ? update({ role: "player" }) : open("player")));
                }
            },
        };

        const hidden = () => {
            if (document.visibilityState === "hidden" && !ended) {
                update({});
            }
        };
        const leave = () => {
            if (!ended) {
                ended = true;
                update({ ended: true });
            }
        };
        document.addEventListener("visibilitychange", hidden);
        window.addEventListener("pagehide", leave);

        return () => {
            visit.current = null;
            document.removeEventListener("visibilitychange", hidden);
            window.removeEventListener("pagehide", leave);
            leave();
        };
        // La partie, pas chacun de ses changements : sa ligne s'ouvre une fois.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [enabled, id]);

    useEffect(() => {
        if (role === "player") {
            visit.current?.play();
        }
    }, [role]);
}
