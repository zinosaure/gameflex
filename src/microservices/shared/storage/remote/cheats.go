package remote

// LES CODES DE TRICHE D'UN JEU CHEZ UN PAIR (`#884`, `#902` ; le porteur, 2026-12-09 : « ce qui fait que les codes de
// triches doit pouvoir être partagé par federation aussi ») — le client de `GET /api/v1/federation/cheats/{consoleId}/
// {gameId}` d'un autre GameFlex : toute la liste de son dossier pour ce jeu, que le kernel range chez lui
// (cheats.Borrow, `server-<id>.txt`). Le jeu se désigne par son `gameId`, le même sur toutes les machines. Les refus se
// lisent comme pour les fiches (fetchMetadata) : ErrDenied, ErrNotLent pour une version qui n'a pas encore la route.

import (
	"context"
	"net/url"
)

// GameCheats — les codes du jeu `gameKey` de la console chez ce serveur, décodés dans `into`.
func (server *Server) GameCheats(ctx context.Context, consoleID, gameKey string, into any) error {
	return server.decodeMetadata(ctx, "/api/v1/federation/cheats/"+url.PathEscape(consoleID)+"/"+url.PathEscape(gameKey), into)
}
