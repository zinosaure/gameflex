package config

import (
	"fmt"
	"regexp"
	"slices"
	"strings"
	"sync"
	"unicode/utf8"

	"gameflex/consoles"
)

// LES RÉGLAGES DU SERVEUR QUI CHANGENT SANS LE RELANCER (chantier 81 ; le porteur, 2026-11-25 : « On peut mettre les
// varenv dans une section "Serveur config" dans le settings pour les administrateurs ? »). Ils ont quitté le compose
// (GAMEFLEX_SERVER_NAME, GAMEFLEX_MAX_PLAYERS, GAMEFLEX_CONSOLE_LIMITS, GAMEFLEX_GPU ; GAMEFLEX_MIRROR_URL, lui, est
// supprimé : on n'utilise plus de miroir, le porteur, 2026-11-25) : un fichier
// du dossier du serveur les garde (api/server_config.go), Réglages › Configuration du serveur les change, et chacun de
// leurs lecteurs relit la valeur au moment où il s'en sert (CurrentLive) — la prochaine partie, la prochaine réponse.
// Rien de réglé : DefaultLive. Le compose ne garde que ce qui ne peut pas changer en marche (ports, adresse, chemins,
// images, l'interface ICE du gateway).
type Live struct {
	// ServerName — le nom sous lequel ce serveur s'annonce aux autres (la fédération) ; vide, son adresse publique.
	ServerName string `json:"serverName"`
	// Players — les manettes d'une partie, par console (le porteur, 2026-11-25 : « Le champ "Controllers per game"
	// c'est aussi par console ») ; une console absente garde les places du registre (consoles.MaxPlayers). Une console
	// rétro aussi (`#968` ; le porteur, 2026-12-10 : une glissière par console rétro, partout), de 1 aux prises de son
	// cœur, jamais au-delà (consoles.RetroSeats).
	Players map[string]int `json:"players"`
	// ConsoleLimits — les parties en même temps, par console (une glissière par console Streamex dans la page, le
	// porteur, 2026-11-25) ; une console absente n'a pas de limite.
	ConsoleLimits map[string]int `json:"consoleLimits"`
	// GPU — l'adresse PCI du GPU des parties (« 0000:c4:00.0 ») ; vide, le premier.
	GPU string `json:"gpu"`
	// StreamSizes — LES TAILLES DU FLUX QUE CHAQUE CONSOLE PROPOSE (chantier 108, `#972` ; le porteur, 2026-12-25 :
	// « L'admin rajoutera lui-même les résolutions qu'il a envie ») : un interrupteur par taille sur la page de la
	// console. Une console absente propose le défaut (consoles.DefaultStreamSizes) ; une liste égale au défaut ne se
	// garde pas.
	StreamSizes map[string][]string `json:"streamSizes"`
	// UpdateCheck — dire à l'administrateur qu'une nouvelle version de GameFlex existe (`#1041`, api/server_update.go) ; allumé par
	// défaut, un fichier d'avant compris.
	UpdateCheck bool `json:"updateCheck"`
}

// MaxConsoleLimit — au-delà, la machine ne suit pas : la glissière de la page s'arrête là.
const MaxConsoleLimit = 8

// MaxPlayers — les manettes d'une partie, au plus (la Switch en a huit) ; DefaultSeats, celles d'une console que le
// registre ne connaît pas.
const (
	MaxPlayers   = 8
	DefaultSeats = 4
)

// DefaultLive — une partie à la fois pour chaque console récente (Streamex) ; deux pour le PC et Steam (`#851` ; le
// porteur, 2026-12-08 : « limite de sessions en simultanée », 2 par défaut pour Steam et PC). Ce qu'un administrateur
// a enregistré dans la page passe avant (LoadServerConfig).
func DefaultLive() Live {
	limits := map[string]int{"pc": 2, "steam": 2}
	for _, console := range []string{"ps3", "ps4", "ps5", "wiiu", "switch", "switch2", "xbox", "xbox360"} {
		limits[console] = 1
	}

	return Live{Players: map[string]int{}, ConsoleLimits: limits, StreamSizes: map[string][]string{}, UpdateCheck: true}
}

var (
	pciAddress    = regexp.MustCompile(`^[0-9a-fA-F]{4}:[0-9a-fA-F]{2}:[0-9a-fA-F]{2}\.[0-7]$`)
	consoleID     = regexp.MustCompile(`^[a-z0-9_-]+$`)
	serverNameMax = 40
)

// Normalized — les valeurs nettoyées, ou ce qui ne va pas (dit à la page).
func (live Live) Normalized() (Live, error) {
	live.ServerName = strings.TrimSpace(live.ServerName)
	live.GPU = strings.TrimSpace(live.GPU)
	if utf8.RuneCountInString(live.ServerName) > serverNameMax {
		return live, fmt.Errorf("serverName: %d characters at most", serverNameMax)
	}
	players := map[string]int{}
	for console, count := range live.Players {
		ceiling := MaxPlayers
		if consoles.MethodOf(console) == consoles.MethodRetroGaming {
			ceiling = consoles.MaxPlayers(console)
		}
		if !consoleID.MatchString(console) || count < 1 || count > ceiling {
			return live, fmt.Errorf("players: %s between 1 and %d", console, ceiling)
		}
		players[console] = count
	}
	live.Players = players
	// Une nouvelle table : celle reçue n'est jamais modifiée (elle peut être celle en vigueur). Zéro : pas de limite.
	limits := map[string]int{}
	for console, maximum := range live.ConsoleLimits {
		if !consoleID.MatchString(console) || maximum < 0 || maximum > MaxConsoleLimit {
			return live, fmt.Errorf("consoleLimits: %s between 0 and %d", console, MaxConsoleLimit)
		}
		if maximum > 0 {
			limits[console] = maximum
		}
	}
	live.ConsoleLimits = limits
	// Une console que le registre ne connaît plus (retirée par une version) se perd sans refuser le reste.
	sizes := map[string][]string{}
	for console, set := range live.StreamSizes {
		if !consoles.Exists(console) {
			continue
		}
		checked, err := consoles.CheckStreamSizes(console, set)
		if err != nil {
			return live, fmt.Errorf("streamSizes: %w", err)
		}
		if !slices.Equal(checked, consoles.DefaultStreamSizes(console)) {
			sizes[console] = checked
		}
	}
	live.StreamSizes = sizes
	if live.GPU != "" && !pciAddress.MatchString(live.GPU) {
		return live, fmt.Errorf("gpu: a PCI address such as 0000:c4:00.0")
	}

	return live, nil
}

// Limits — les parties en même temps par console ; une console absente n'a pas de limite.
func (live Live) Limits() map[string]int {
	return live.ConsoleLimits
}

// StreamSizesOf — les tailles du flux qu'une console propose ici : celles réglées, sinon le défaut.
func (live Live) StreamSizesOf(console string) []string {
	return consoles.StreamSizesOf(console, live.StreamSizes[console])
}

var (
	liveMu  sync.RWMutex
	current = DefaultLive()
)

// CurrentLive — les réglages en vigueur, lus à chaque usage.
func CurrentLive() Live {
	liveMu.RLock()
	defer liveMu.RUnlock()

	return current
}

// ApplyLive — de nouveaux réglages, en vigueur aussitôt (au démarrage, à leur enregistrement).
func ApplyLive(live Live) {
	liveMu.Lock()
	defer liveMu.Unlock()
	current = live
}
