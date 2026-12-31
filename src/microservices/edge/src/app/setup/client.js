// GAMEFLEX FE N'A PAS D'HÔTE (chantier 110) : ni serveur, ni dossier, ni compte à lui. SA PAGE SE RÉPOND, aux mêmes gestes que les autres (host.js) : ce que
// le navigateur sait de cet appareil, et la mise à jour, que seule sa coquille Android sait faire (`GameFlexFE`, libs/client.js ; ClientUpdate.java) — ailleurs,
// la page est celle du serveur qui la sert, à jour avec lui (`fixed`).
import { CLIENT_BASE, listenShell, SHELL, tellShell } from "../libs/client.js";

// UNE DEMANDE À LA COQUILLE : elle répond par des étapes ; l'une de celles-ci (`ends`) finit la demande, les autres disent où elle en est.
const askShell = (message, ends, onStep = null) => new Promise((resolve) => {
    const stop = listenShell("update", (answer) => {
        if (ends.includes(answer.step)) {
            stop();
            resolve(answer);
        } else {
            onStep?.(answer);
        }
    });
    tellShell(message);
});

// SON MODÈLE ET SON SYSTÈME, par les indices du navigateur ; sans eux (un vieil Android, une page en http), par son nom (`userAgent`), que Chrome tait à moitié
// (« Android 10; K »).
async function identity() {
    const hints = await navigator.userAgentData?.getHighEntropyValues?.(["model", "platformVersion", "architecture"]).catch(() => null);
    const [, version = "", model = ""] = navigator.userAgent.match(/Android ([\d.]+); ([^;)]+?)(?: Build[^)]*)?[;)]/) || [];

    return hints?.platform ? { model: hints.model, system: [hints.platform, hints.platformVersion].filter(Boolean).join(" "), architecture: hints.architecture }
        : { model: model === "K" ? "" : model, system: version && model !== "K" ? `Android ${version}` : navigator.platform, architecture: "" };
}

// Le processeur graphique, tel que WebGL le nomme.
function graphics() {
    const gl = document.createElement("canvas").getContext("webgl");
    const named = gl?.getExtension("WEBGL_debug_renderer_info");

    return named ? gl.getParameter(named.UNMASKED_RENDERER_WEBGL) : "";
}

const ANSWERS = {
    "GET ": async () => {
        const { version, builtAt } = SHELL ? await askShell("update.version", ["current"]) : { version: process.env.GAMEFLEX_VERSION };
        const { model, system } = await identity();

        return { client: true, edition: "FE", running: true, localUrl: `${CLIENT_BASE}/`, version, builtAt, fixed: !SHELL, device: model || system };
    },
    "GET /device": async () => {
        const { model, system, architecture } = await identity();

        return { model, system, gpu: graphics(), memory: (navigator.deviceMemory || 0) * 2 ** 30, processor: { threads: navigator.hardwareConcurrency, architecture } };
    },
    "GET /update": async () => {
        const { step, newer, version, builtAt, size, detail } = await askShell("update.check", ["offer", "failed"]);

        return step === "failed" ? { error: detail } : { newer, offer: { version, builtAt, size } };
    },
    "POST /update": async (onLine) => {
        const { step, detail } = await askShell("update.install", ["requested", "cancelled", "failed"], ({ received, total }) => onLine({ received, total }));
        onLine(step === "failed" ? { error: detail } : { [step]: true });

        return {};
    },
    "DELETE /update": async () => {
        tellShell("update.cancel");

        return {};
    },
};

export const clientAnswer = async (path, method, onLine) => ({ ok: true, status: 200, ...await ANSWERS[`${method} ${path}`](onLine) });
