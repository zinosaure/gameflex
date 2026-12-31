// « PC (Ports) » MONTRE DES JEUX D'AUTRES CONSOLES (`gamesOf` du registre, `#1102` ; shared/consoles/ports.go) : ceux qu'un de ses portages lance, sous
// leur référence. Pour le reste, une console comme les autres.

// LA CONSOLE À QUI EST UN JEU (`rom.console`) : ses sauvegardes et ses fichiers y sont. Celle qui le montre, le plus souvent.
export const homeOf = (rom, consoleId) => rom?.console || consoleId;

// LE NOMBRE DE JEUX D'UNE TABLE PAR CONSOLE (un disque, le listing d'un serveur) : ceux de « PC (Ports) » y sont déjà, chez leur console.
export const totalGames = (consoles, counts) => {
    const others = new Set((consoles || []).filter((entry) => entry.gamesOf).map((entry) => entry.id));

    return Object.entries(counts || {}).reduce((total, [id, count]) => total + (others.has(id) ? 0 : count), 0);
};
