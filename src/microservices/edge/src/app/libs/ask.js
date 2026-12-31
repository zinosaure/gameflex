// UNE LECTURE PERDUE EN ROUTE SE REFAIT, UNE FOIS (`#1106`) : un téléphone qui passe du Wi-Fi à la 4G, une connexion coupée, et il manque une seule réponse. La liste
// des jeux restait alors « n'a pas pu être chargée » jusqu'au rechargement, le serveur bien là. Une lecture seulement : un geste ne se refait pas de lui-même. Un
// serveur arrêté refuse aussitôt, et la page attend un instant de plus avant de le dire ; une demande restée longtemps sans réponse a déjà eu le temps qu'il lui faut.
const AGAIN_MS = 400;
const QUICK_MS = 3000;

export async function ask(url, options = {}) {
    const asked = performance.now();

    try {
        return await fetch(url, options);
    } catch (error) {
        if ((options.method || "GET") !== "GET" || options.signal?.aborted || performance.now() - asked > QUICK_MS) {
            throw error;
        }
        await new Promise((resolve) => setTimeout(resolve, AGAIN_MS));

        return fetch(url, options);
    }
}
