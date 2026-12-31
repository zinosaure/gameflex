// L'ADRESSE D'UN SERVEUR, TAPÉE : son début est déjà écrit (le porteur, 2026-12-30 : « dans les champs d'adresse: tu peux déjà
// pré-remplir le champ avec "https://" pour gagner du temps »).
//
//   const [values, setValues] = useState({ link: ADDRESS_START });
//   const form = formContext(values, withAddress("link", setValues));   une adresse entière, collée derrière lui, garde son protocole
//   const link = typedAddress(values.link);                             ce qui part au kernel ; vide tant qu'il n'y a que le début
export const ADDRESS_START = "https://";

// UNE ADRESSE DU RÉSEAU LOCAL, sans son protocole : une adresse privée, un nom sans point ou en « .local » (remote.NormalizeLink, kernel).
export function isLocalAddress(address) {
    const host = address.split("/")[0].replace(/:\d+$/, "").replace(/^\[|\]$/g, "").toLowerCase();
    const ipv4 = /^\d{1,3}(\.\d{1,3}){3}$/.test(host) && /^(10|127)\.|^192\.168\.|^172\.(1[6-9]|2\d|3[01])\.|^169\.254\./.test(host);

    return ipv4 || (host.includes(":") && /^(::1$|f[cd]|fe80)/.test(host)) || host.endsWith(".local") || !host.includes(".");
}

export const withAddress = (name, setValues) => (update) => setValues((previous) => {
    const next = update(previous);

    return { ...next, [name]: String(next[name] || "").replace(/^\s*https?:\/\/\s*(?=https?:\/\/)/i, "") };
});

// SUR LE RÉSEAU LOCAL, PERSONNE N'A DE CERTIFICAT : « https:// », qu'on n'a pas tapé, s'enlève, et le kernel met http, comme pour une adresse
// tapée sans début. « http:// », lui, a été écrit.
export function typedAddress(text) {
    const typed = String(text || "").trim();
    const bare = typed.replace(/^https?:\/\//i, "");

    if (!bare) {
        return "";
    }

    return /^https:/i.test(typed) && isLocalAddress(bare) ? bare : typed;
}
