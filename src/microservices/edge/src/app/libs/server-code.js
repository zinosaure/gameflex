// LE CODE D'UN SERVEUR REJOINT PAR GAMEFLEX FE (chantier 107) : le même que celui du registre (remote.Code,
// shared/storage/remote/code.go) — six caractères hexadécimaux tirés du SHA-256 du lien sans ses barres de fin, les
// suivants quand deux liens tombent sur le même. Le même ami a ainsi la même adresse (`/fe/<code>/…`) que chez un
// serveur qui l'a ajouté. Calculé ici, en JavaScript : `crypto.subtle` n'existe que dans une page sûre (https), et le
// client s'ouvre aussi en http sur le réseau local.

const K = Uint32Array.of(
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
);

const rotr = (word, count) => (word >>> count) | (word << (32 - count));

// Le SHA-256 d'un texte (UTF-8), en hexadécimal.
export function sha256Hex(text) {
    const bytes = new TextEncoder().encode(text);
    const words = new Uint32Array(((bytes.length + 8) >> 6) * 16 + 16);

    bytes.forEach((byte, index) => {
        words[index >> 2] |= byte << (24 - (index % 4) * 8);
    });
    words[bytes.length >> 2] |= 0x80 << (24 - (bytes.length % 4) * 8);
    words[words.length - 2] = Math.floor(bytes.length / 0x20000000);
    words[words.length - 1] = bytes.length * 8;

    const hash = Uint32Array.of(0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19);
    const schedule = new Uint32Array(64);

    for (let block = 0; block < words.length; block += 16) {
        for (let i = 0; i < 64; i += 1) {
            if (i < 16) {
                schedule[i] = words[block + i];
            } else {
                const early = schedule[i - 15];
                const late = schedule[i - 2];
                schedule[i] = (rotr(early, 7) ^ rotr(early, 18) ^ (early >>> 3)) + schedule[i - 16]
                    + (rotr(late, 17) ^ rotr(late, 19) ^ (late >>> 10)) + schedule[i - 7];
            }
        }
        let [a, b, c, d, e, f, g, h] = hash;

        for (let i = 0; i < 64; i += 1) {
            const first = h + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + schedule[i];
            const second = (rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & b) ^ (a & c) ^ (b & c));
            h = g;
            g = f;
            f = e;
            e = (d + first) >>> 0;
            d = c;
            c = b;
            b = a;
            a = (first + second) >>> 0;
        }
        [a, b, c, d, e, f, g, h].forEach((word, index) => {
            hash[index] += word;
        });
    }

    return [...hash].map((word) => word.toString(16).padStart(8, "0")).join("");
}

const CODE_LENGTH = 6;

// Le code du lien, le premier que `taken` ne connaît pas encore.
export function serverCode(link, taken = () => false) {
    const digest = sha256Hex(String(link || "").trim().replace(/\/+$/, ""));

    for (let start = 0; start + CODE_LENGTH <= digest.length; start += CODE_LENGTH) {
        const code = digest.slice(start, start + CODE_LENGTH);

        if (!taken(code)) {
            return code;
        }
    }

    return digest.slice(0, CODE_LENGTH);
}

// LE CODE D'UN COMPTE FÉDÉRÉ (remote.AccountCode ; le porteur, 2026-12-23 : « un seul serveur peut servir plusieurs
// comptes en FE ») : chaque compte d'un même serveur est une entrée, avec ses pages — son code se tire du lien ET du nom
// du compte, en minuscules. Sans compte, le code du lien.
export function accountCode(link, account, taken = () => false) {
    const name = String(account || "").trim().toLowerCase();

    return name ? serverCode(`${String(link || "").trim().replace(/\/+$/, "")}#${name}`, taken) : serverCode(link, taken);
}
