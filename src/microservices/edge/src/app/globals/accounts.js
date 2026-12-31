

export const isAdministrator = (roleLevel) => Number(roleLevel) <= 1;
// UN COMPTE QU'UN AUTRE SERVEUR PEUT ADMINISTRER (« Ce serveur peut m'administrer », chantier 107) : un administrateur,
// jamais root, qui ne se connecte que d'ici — la règle du service des comptes (remote_admin.go).
export const administeredFromAfar = (roleLevel) => Number(roleLevel) === 1;

export const atUsername = (username) => `@${username}`;
