// CE QU'UN JEU A SAUVEGARDÉ LUI-MÊME, dans les sauvegardes d'un compte (`answer` : ce que rend `listStreamexSaves`, `{ games, consoles }`) — LA RÈGLE, UNE
// FOIS, pour la fiche d'un jeu (Library.jsx), Mes favoris et sa page des Réglages avancés (useSavesLink). Chacune avait la sienne : corrigée à un
// seul endroit, elle laissait les autres dire « Aucune sauvegarde » (`#1081` ; le porteur, 2026-12-30 : « Le système ne vois pas les sauvegardes
// des jeux PC et autres »).
//
//   - `save` : la sauvegarde de ce jeu, PAR LE JEU QUE LE KERNEL LUI A TROUVÉ, sa référence (metadata.NameSaves ; le porteur, 2026-12-09 : « on ne
//     retrouve pas toujours les sauvegardes dans le gameinfo »). C'est elle qui trouve celle d'un jeu PC, rangée sous le nom de son dossier, et
//     celle d'un jeu Wii U, sous la moitié basse de son titre : aucune des deux n'est le `gameId` de sa fiche. Lui en repli : une copie du jeu
//     sur un autre disque, que la liste ne relie qu'au premier. La dernière écrite, quand deux émulateurs ont la leur ;
//   - `disk` : le disque de la Xbox, le même pour tous ses jeux — on le montre, sans dire que ce jeu-ci y a une sauvegarde ;
//   - `unread` : ce serveur ne lit pas les sauvegardes de cette console récente (saves.Consoles, au kernel) — n'en voir aucune ne dit rien.
//
// `references` : celles des disques du jeu, telles que son serveur les écrit, sans le préfixe d'ici.
const same = (left, right) => String(left).toLowerCase() === String(right).toLowerCase();

export function ownSaveOf(answer, { consoleId, references, gameId = null }) {
    const own = (answer?.games || []).filter((save) => same(save.console, consoleId));
    const linked = own.filter((save) => save.reference && references.includes(save.reference));

    return {
        save: linked.sort((left, right) => String(right.updatedAt).localeCompare(String(left.updatedAt)))[0] || (gameId && own.find((save) => same(save.id, gameId))) || null,
        disk: (consoleId === "xbox" && own[0]) || null,
        unread: Boolean(answer?.consoles) && !answer.consoles.includes(consoleId),
    };
}
