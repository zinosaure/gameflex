package engine

import (
	"log"
	"os"
	"path/filepath"
	"strings"
)

// stageCards — LA CARTE MÉMOIRE D'UN JEU QUI N'A PAS ENCORE LA SIENNE : formatée sur PlayStation 2 (ps2card.go), celle d'avant
// sur Dreamcast.
func (e *Engine) stageCards(game Game) {
	name := strings.TrimSuffix(filepath.Base(game.Path), filepath.Ext(game.Path))
	switch e.config.Core {
	case "pcsx2":
		card := filepath.Join(game.SaveDir, name+".ps2")
		if !holdsCard(card) {
			if err := os.WriteFile(card, formattedPS2Card(), 0o644); err != nil {
				log.Printf("[engine] carte mémoire neuve : %v — le jeu proposera de formater la sienne", err)
			}
		}
	case "flycast":
		e.stageOldCards(game, name)
	}
}

// stageOldCards — LA CARTE MÉMOIRE DREAMCAST D'AVANT, rendue à chaque jeu qui n'a pas encore la sienne.
//
// Jusqu'à la 0.24.1, flycast tenait une carte par manette pour tous les jeux et tous les comptes, à côté du BIOS
// (`dc/vmu_save_A1.bin`), et GameFlex n'en gardait que le tout premier état : chaque partie repartait de lui. Ce qu'il
// contient ne doit pas disparaître avec la carte par jeu (forcedVariables).
//
// flycast fait la suite : sans carte à l'identifiant du jeu, il prend celle qui porte le nom de son fichier
// (« Sonic.A1.bin »), la range sous l'identifiant et la retire. Quand le jeu a déjà la sienne, il ne la regarde pas, et
// unstage la retire.
func (e *Engine) stageOldCards(game Game, name string) {
	for _, port := range []string{"A1", "B1", "C1", "D1"} {
		data, err := os.ReadFile(filepath.Join(game.SystemDir, "dc", "vmu_save_"+port+".bin"))
		if err != nil {
			continue
		}
		card := filepath.Join(game.SaveDir, name+"."+port+".bin")
		if holdsCard(card) {
			continue
		}
		if err := os.WriteFile(card, data, 0o644); err != nil {
			log.Printf("[engine] carte mémoire d'avant, manette %s : %v", port, err)

			continue
		}
		e.oldCards = append(e.oldCards, card)
	}
}

// holdsCard — ce fichier est une carte mémoire. Vide, il n'en est pas une : une coupure de courant juste après l'avoir posée
// le laisse à zéro octet (`#1028`), et le jeu n'aurait plus jamais eu la sienne.
func holdsCard(path string) bool {
	info, err := os.Stat(path)

	return err == nil && info.Size() > 0
}
