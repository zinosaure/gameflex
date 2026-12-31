package config

import (
	"fmt"
	"testing"
)

// LES RÉGLAGES DE LA PAGE (chantier 81) : nettoyés, ou refusés avec la raison.
func TestTheLiveSettingsAreCheckedBeforeTheyApply(t *testing.T) {
	got, err := Live{ServerName: "  GameFlex  ", Players: map[string]int{"switch": 8, "wiiu": 2}, ConsoleLimits: map[string]int{"switch": 2, "ps3": 3, "ps5": 0}}.Normalized()
	if err != nil || got.ServerName != "GameFlex" || len(got.ConsoleLimits) != 2 || got.Players["wiiu"] != 2 {
		t.Fatalf("Normalized() = %+v, %v", got, err)
	}
	if got.Limits()["ps3"] != 3 {
		t.Fatalf("Limits() = %v", got.Limits())
	}
	for _, wrong := range []Live{
		{Players: map[string]int{"switch": 0}},
		{Players: map[string]int{"switch": 9}},
		{ConsoleLimits: map[string]int{"switch": 9}},
		{ConsoleLimits: map[string]int{"Switch 2": 1}},
		{GPU: "c4:00.0"},
		{ServerName: "0123456789012345678901234567890123456789x"},
	} {
		if _, err := wrong.Normalized(); err == nil {
			t.Errorf("Normalized(%+v) : refus attendu", wrong)
		}
	}
	if _, err := DefaultLive().Normalized(); err != nil {
		t.Fatalf("les défauts doivent passer : %v", err)
	}
}

// L'ADRESSE DE CETTE MACHINE N'A PAS DE DÉFAUT (C1) : c'était celle de la
// machine de développement, et une installation qui l'oubliait ne le savait pas.
func TestThePublicHostIsRequired(t *testing.T) {
	t.Setenv("GAMEFLEX_PUBLIC_HOST", "")
	if _, err := Load(); err == nil {
		t.Fatal("sans GAMEFLEX_PUBLIC_HOST, le démarrage doit s'arrêter")
	}
	t.Setenv("GAMEFLEX_PUBLIC_HOST", "192.0.2.10")
	if loaded, err := Load(); err != nil || loaded.PublicHost != "192.0.2.10" {
		t.Fatalf("Load() = %q, %v", loaded.PublicHost, err)
	}
}

// UNE CONSOLE RÉTRO A AU PLUS SES PORTS MANETTE (`#968`) : la PS1 en a quatre, la NES deux, la PSP un seul — une console
// Streamex va jusqu'à huit.
func TestARetroConsoleTakesAtMostItsControllerPorts(t *testing.T) {
	if _, err := (Live{Players: map[string]int{"ps1": 2, "nes": 2, "ps3": 8}}).Normalized(); err != nil {
		t.Fatalf("Normalized() = %v", err)
	}
	for _, wrong := range []map[string]int{{"ps1": 5}, {"nes": 3}, {"psp": 2}} {
		if _, err := (Live{Players: wrong}).Normalized(); err == nil {
			t.Errorf("Normalized(%v) : refus attendu", wrong)
		}
	}
}

// LES TAILLES DU FLUX D'UNE CONSOLE (chantier 108) : rangées dans l'ordre de l'échelle ; une liste égale au défaut ne
// se garde pas ; une console que le registre ne connaît plus se perd sans refuser le reste ; une taille inconnue, la
// taille de la console hors du rétro et une liste vide sont refusées.
func TestTheStreamSizesOfAConsole(t *testing.T) {
	got, err := Live{StreamSizes: map[string][]string{
		"ps1": {"540p", "360p"}, "snes": {"console", "540p", "720p", "1080p", "1440p"}, "retiree": {"720p"},
	}}.Normalized()
	if err != nil {
		t.Fatalf("Normalized() = %v", err)
	}
	if len(got.StreamSizes) != 1 || fmt.Sprint(got.StreamSizes["ps1"]) != "[360p 540p]" {
		t.Errorf("StreamSizes = %v ; attendu seulement ps1 [360p 540p]", got.StreamSizes)
	}
	if sizes := fmt.Sprint(got.StreamSizesOf("snes")); sizes != "[console 540p 720p 1080p 1440p]" {
		t.Errorf("StreamSizesOf(snes) = %s", sizes)
	}
	for _, wrong := range []map[string][]string{{"ps5": {"console"}}, {"nes": {"480p"}}, {"nes": {}}} {
		if _, err := (Live{StreamSizes: wrong}).Normalized(); err == nil {
			t.Errorf("Normalized(%v) : refus attendu", wrong)
		}
	}
}
