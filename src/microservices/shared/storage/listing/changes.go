package listing

import (
	"encoding/json"
	"maps"
	"sort"
	"sync"
	"time"
)

// UNE SECTION RELUE N'EST PAS UNE SECTION CHANGÉE (chantier 111, `#1038`) : un fichier posé dans un dossier peut n'être pas un
// jeu, et le démarrage relit tout. Rien ne s'écrit alors, et la date qu'un ami compare n'avance pas.

// Update remplace une section d'un listing déjà écrit si elle a changé, et rend les consoles dont le contenu n'est plus le
// même, dans l'ordre ; aucune : elle est restée telle quelle.
func Update(cacheDir, key, section string, items map[string][]Item, at time.Time) ([]string, error) {
	before, err := LoadSectionAll(cacheDir, key, section)
	if err != nil {
		return nil, err
	}
	changed := []string{}
	for consoleID, list := range items {
		if !sameItems(before[consoleID], list) {
			changed = append(changed, consoleID)
		}
	}
	for consoleID := range before {
		if _, kept := items[consoleID]; !kept {
			changed = append(changed, consoleID)
		}
	}
	if len(changed) == 0 {
		return nil, nil
	}
	sort.Strings(changed)

	return changed, SaveSection(cacheDir, key, section, items, at)
}

// UpdateConsole — la même, pour la section d'une seule console ; vrai si elle a changé.
func UpdateConsole(cacheDir, key, section, consoleID string, items []Item, at time.Time) (bool, error) {
	before, err := LoadSection(cacheDir, key, consoleID, section)
	if err != nil {
		return false, err
	}
	if sameItems(before, items) {
		return false, nil
	}

	return true, SaveConsoleSection(cacheDir, key, section, consoleID, items, at)
}

// sameItems — telles qu'elles s'écrivent : l'ordre d'affichage, et rien pour un champ vide.
func sameItems(before, after []Item) bool {
	if len(before) != len(after) || len(after) == 0 {
		return len(before) == len(after)
	}
	sorted := append([]Item{}, after...)
	sortItems(sorted)
	one, errOne := json.Marshal(before)
	other, errOther := json.Marshal(sorted)

	return errOne == nil && errOther == nil && string(one) == string(other)
}

// Changes — QUAND LES JEUX DE CHAQUE CONSOLE ONT CHANGÉ, et qui l'attend : une page ouverte relit sa liste quand un jeu
// arrive ou part (le sujet `library` de son canal), sans qu'on la recharge. Zéro-valeur utilisable.
type Changes struct {
	mu    sync.Mutex
	at    map[string]int64
	wakes map[chan struct{}]bool
}

// Mark — les jeux de ces consoles viennent de changer.
func (changes *Changes) Mark(consoleIDs ...string) {
	if len(consoleIDs) == 0 {
		return
	}
	changes.mu.Lock()
	defer changes.mu.Unlock()
	if changes.at == nil {
		changes.at = map[string]int64{}
	}
	now := time.Now().UnixMicro()
	for _, consoleID := range consoleIDs {
		changes.at[consoleID] = now
	}
	for wake := range changes.wakes {
		select {
		case wake <- struct{}{}:
		default:
		}
	}
}

// Read — par console, l'instant de son dernier changement ; absente, elle n'a pas bougé depuis le démarrage. La page compare
// ces instants entre eux, jamais à son horloge.
func (changes *Changes) Read() map[string]int64 {
	changes.mu.Lock()
	defer changes.mu.Unlock()
	at := make(map[string]int64, len(changes.at))
	maps.Copy(at, changes.at)

	return at
}

// Watch rend un signal réveillé à chaque changement, et de quoi s'en défaire.
func (changes *Changes) Watch() (chan struct{}, func()) {
	wake := make(chan struct{}, 1)
	changes.mu.Lock()
	defer changes.mu.Unlock()
	if changes.wakes == nil {
		changes.wakes = map[chan struct{}]bool{}
	}
	changes.wakes[wake] = true

	return wake, func() {
		changes.mu.Lock()
		defer changes.mu.Unlock()
		delete(changes.wakes, wake)
	}
}
