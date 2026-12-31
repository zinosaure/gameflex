package api

// LA RECHERCHE D'UN JEU SUR MES SERVEURS (chantier 107) : un geste du module de la fédération depuis le point 3c
// (shared/federation/search.go), qui lit lui-même les copies des listings des serveurs de ma liste FE. Ce kernel lui
// donne la moitié qui est à lui, le serveur principal : son dossier (son listing, self_listing.go) PUIS SES DISQUES INTERNES
// (`#990`, issue #179 : sur la dev, tous les jeux rétro sont sur des disques, et la recherche ne trouvait que les jeux
// PC), comme la liste d'une console les lit, un jeu à deux endroits une fois, sans les disques que ce compte a cachés
// (`hide`).

import (
	"context"
	"net/http"

	"gameflex/federation"
	"gameflex/storage/listing"
)

// OwnGames — les jeux du serveur principal dont le titre répond à `query` (federation.Kiosk) : un jeu du dossier se retient
// même quand il ne répond pas, et sa copie sur un disque ne paraît pas pour autant.
func (kiosk serverKiosk) OwnGames(r *http.Request, query listing.Query, searched func(string) bool) []federation.GameHit {
	server := kiosk.server
	hits := []federation.GameHit{}
	seen := map[string]bool{}
	for consoleID, items := range server.selfSectionAll(listing.Roms) {
		if !searched(consoleID) {
			continue
		}
		for _, item := range items {
			seen[consoleID+"/"+item.ID] = true
			if rank, found := query.Rank(item.Name); found {
				hits = append(hits, federation.GameHit{ConsoleID: consoleID, Reference: item.ID, Title: item.Name, Rank: rank})
			}
		}
	}

	return append(hits, server.diskHits(r.Context(), query, searched, seen, hiddenDisksOf(r))...)
}

// OwnConsoles — les consoles du serveur principal qui ont des jeux : le nombre du menu, disques compris
// (mergedConsoleCounts).
func (kiosk serverKiosk) OwnConsoles(r *http.Request) []string {
	server := kiosk.server
	own := map[string]int{}
	for consoleID, items := range server.selfSectionAll(listing.Roms) {
		own[consoleID] = len(items)
	}
	consoles := []string{}
	for consoleID, count := range server.mergedConsoleCounts(r.Context(), own, hiddenDisksOf(r)) {
		if count > 0 {
			consoles = append(consoles, consoleID)
		}
	}

	return consoles
}

// diskHits — les jeux des disques internes présents et montrés qui répondent à `query`, dans l'ordre des disques ; un jeu
// déjà vu (`seen` : `<console>/<référence>`, le dossier et les disques d'avant) ne revient pas.
func (server *Server) diskHits(ctx context.Context, query listing.Query, searched func(string) bool, seen, hidden map[string]bool) []federation.GameHit {
	hits := []federation.GameHit{}
	for _, disk := range server.presentDisks(ctx) {
		if hidden[disk.Name] {
			continue
		}
		for _, consoleID := range diskConsoleIDs(disk) {
			if !searched(consoleID) {
				continue
			}
			roms, err := diskRoms(disk, consoleID, "")
			if err != nil {
				continue
			}
			for _, rom := range roms {
				key := consoleID + "/" + rom.Reference
				rank, found := query.Rank(rom.Title)
				if seen[key] || !found {
					continue
				}
				seen[key] = true
				hits = append(hits, federation.GameHit{Disk: disk.Name, ConsoleID: consoleID, Reference: rom.Reference, Title: rom.Title, Rank: rank})
			}
		}
	}

	return hits
}
