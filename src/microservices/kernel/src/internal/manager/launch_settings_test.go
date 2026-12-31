package manager

import (
	"testing"

	"gameflex/kernel/internal/config"
)

// LA LANGUE DE LA PAGE ARRIVE À LA PARTIE (chantier 21) : une langue de
// l'application passe, ramenée à son code ; une autre est retirée, et la
// console garde la sienne.
func TestNormalizeLaunchSettingsKeepsTheLanguage(t *testing.T) {
	cases := map[string]string{"fr": "fr", "fr-FR": "fr", "en": "en", "de": "", "": ""}
	for sent, want := range cases {
		if got := normalizeLaunchSettings("ps5", LaunchSettings{Language: sent}).Language; got != want {
			t.Errorf("langue %q → %q, attendu %q", sent, got, want)
		}
	}
	// Le reste du panneau ne bouge pas.
	settings := normalizeLaunchSettings("ps5", LaunchSettings{Resolution: "720p", FPS: 30, Bitrate: 4000, Language: "fr"})
	if settings.Resolution != "1280x720" || settings.FPS != 30 || settings.Bitrate != 4000 || settings.Language != "fr" {
		t.Errorf("réglages : %+v", settings)
	}
}

// SANS CHOIX, 720p À 60 POUR UNE CONSOLE RÉCENTE (le porteur, 2026-11-23 :
// « Tu peux mettre pour tous le stream settings par défaut : 720p@60 »), et la
// taille de la console pour le rétro (chantier 108) : aucune taille posée, le
// canevas suit le jeu. Un débit absent reste zéro (le repli de l'encodeur).
func TestNormalizeLaunchSettingsDefaults(t *testing.T) {
	for _, sent := range []LaunchSettings{{}, {Resolution: "480p", FPS: 240}, {Resolution: "4k", FPS: 5}, {Resolution: "console"}} {
		got := normalizeLaunchSettings("ps5", sent)
		if got.Resolution != "1280x720" || got.FPS != 60 || got.Bitrate != 0 {
			t.Errorf("normalizeLaunchSettings(ps5, %+v) = %+v ; attendu 1280x720 à 60, débit 0", sent, got)
		}
		if got := normalizeLaunchSettings("snes", sent); got.Resolution != "" || got.FPS != 60 {
			t.Errorf("normalizeLaunchSettings(snes, %+v) = %+v ; attendu la taille de la console à 60", sent, got)
		}
	}
	// Un choix gardé dans un navigateur reste le sien.
	if got := normalizeLaunchSettings("snes", LaunchSettings{Resolution: "720p"}); got.Resolution != "1280x720" {
		t.Errorf("le 720p choisi pour la Super Nintendo : %+v", got)
	}
	// Un débit mesuré par la page (« Auto ») passe comme un débit choisi.
	if got := normalizeLaunchSettings("ps5", LaunchSettings{Bitrate: 7300}); got.Bitrate != 7300 {
		t.Errorf("débit mesuré : %+v", got)
	}
}

// UNE TAILLE ÉTEINTE PAR L'ADMINISTRATEUR NE PART PAS (chantier 108), même demandée : la plus grande proposée en
// dessous, ou la plus petite. La 4K et le 360p, éteints par défaut, partent seulement allumés.
func TestNormalizeLaunchSettingsKeepsToTheOfferedSizes(t *testing.T) {
	saved := config.CurrentLive()
	defer config.ApplyLive(saved)

	if got := normalizeLaunchSettings("ps5", LaunchSettings{Resolution: "2160p"}); got.Resolution != "2560x1440" {
		t.Errorf("la 4K éteinte : %+v", got)
	}
	live := config.DefaultLive()
	live.StreamSizes = map[string][]string{"ps1": {"360p", "540p"}, "ps5": {"720p", "2160p"}}
	live, err := live.Normalized()
	if err != nil {
		t.Fatal(err)
	}
	config.ApplyLive(live)
	for _, c := range []struct {
		console, sent, want string
	}{
		{"ps1", "", "960x540"},        // la taille de la console éteinte : 720p, ramenée à 540p
		{"ps1", "1080p", "960x540"},   // la plus grande en dessous
		{"ps1", "360p", "640x360"},    // allumée
		{"ps5", "2160p", "3840x2160"}, // allumée
		{"ps5", "540p", "1280x720"},   // rien en dessous : la plus petite
		{"snes", "", ""},              // une autre console garde le défaut
	} {
		if got := normalizeLaunchSettings(c.console, LaunchSettings{Resolution: c.sent}); got.Resolution != c.want {
			t.Errorf("normalizeLaunchSettings(%s, %q) = %q ; attendu %q", c.console, c.sent, got.Resolution, c.want)
		}
	}
}
