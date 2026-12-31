package consoles

import (
	"fmt"
	"testing"
)

func TestStreamSize(t *testing.T) {
	cases := []struct {
		label         string
		width, height int
		ok            bool
	}{
		{"540P", 960, 540, true},
		{" 720p ", 1280, 720, true},
		{"1080p", 1920, 1080, true},
		{"360p", 640, 360, true},    // revenu le 2026-12-26 (chantier 108)
		{"2160p", 3840, 2160, true}, // la 4K, le même jour
		{"console", 0, 0, false},    // la taille de la console n'en est pas une : le jeu la donne
		{"480p", 0, 0, false},       // retiré le 2026-09-20
		{"", 0, 0, false},
	}
	for _, c := range cases {
		width, height, ok := StreamSize(c.label)
		if width != c.width || height != c.height || ok != c.ok {
			t.Errorf("StreamSize(%q) = %d, %d, %v ; attendu %d, %d, %v",
				c.label, width, height, ok, c.width, c.height, c.ok)
		}
	}
}

// LE DÉFAUT, 720p À 60, POUR TOUTES LES CONSOLES (le porteur, 2026-11-23 ; 540p à
// 30 depuis le 2026-11-16) : un libellé vide ou hors de l'échelle prend 720p, une
// cadence absente ou hors des bornes prend 60. Avant, ils rendaient « rien », et chaque appelant mettait
// le sien (720p à 60, la taille d'époque à 60).
func TestStreamDefaultIs720pAt60(t *testing.T) {
	for label, want := range map[string]string{"": "720p", "480p": "720p", "4k": "720p", " 540P ": "540p", "360p": "360p", "1080p": "1080p", "1440p": "1440p"} {
		if got := StreamResolution(label); got != want {
			t.Errorf("StreamResolution(%q) = %q ; attendu %q", label, got, want)
		}
	}
	if width, height, ok := StreamSize(StreamResolution("")); width != 1280 || height != 720 || !ok {
		t.Errorf("la taille du défaut = %dx%d (%v) ; attendu 1280x720", width, height, ok)
	}
	if got := StreamFPS(0); got != 60 {
		t.Errorf("StreamFPS(0) = %d ; attendu 60", got)
	}
}

func TestStreamBounds(t *testing.T) {
	for fps, want := range map[int]int{0: 60, 14: 60, 15: 15, 30: 30, 60: 60, 120: 120, 121: 60} {
		if got := StreamFPS(fps); got != want {
			t.Errorf("StreamFPS(%d) = %d ; attendu %d", fps, got, want)
		}
	}
	for kbps, want := range map[int]int{0: 0, 499: 0, 500: 500, 8000: 8000, 40000: 40000, 40001: 0} {
		if got := StreamBitrate(kbps); got != want {
			t.Errorf("StreamBitrate(%d) = %d ; attendu %d", kbps, got, want)
		}
	}
}

// LA LANGUE D'UN LANCEMENT : un code de l'application passe, avec ou sans
// région ; une langue inconnue ne passe pas — la console garde la sienne.
func TestLanguage(t *testing.T) {
	cases := map[string]string{"fr": "fr", "FR": "fr", " en ": "en", "fr-FR": "fr", "en-US": "en", "de": "", "": "", "français": ""}
	for raw, want := range cases {
		if got := Language(raw); got != want {
			t.Errorf("Language(%q) = %q, attendu %q", raw, got, want)
		}
	}
}

// LES CONSOLES QUI PRÉVIENNENT AVANT LA PARTIE (D9) : le registre le dit, et
// avec un avertissement que la page connaît. Le jeu à distance (`rp-ps4`,
// `rp-ps5`) est du vrai matériel : rien à dire.
func TestExperimentalConsolesSayWhy(t *testing.T) {
	want := map[string]string{
		"ps4": ExperimentalGeneral, "ps5": ExperimentalGeneral, "xbox360": ExperimentalGeneral,
		"switch": ExperimentalHeavy, "wiiu": ExperimentalFirmware, "switch2": ExperimentalGeneral,
		"pc": ExperimentalGeneral, PortsID: ExperimentalGeneral,
	}
	for _, console := range List() {
		if console.Experimental != want[console.ID] {
			t.Errorf("%s : experimental = %q, attendu %q", console.ID, console.Experimental, want[console.ID])
		}
	}
}

// La règle du porteur (chantier 58) : seulement sous le flux, jamais sous 540p,
// jamais au-dessus de ce que l'émulateur rend.
func TestTierHeightsOnlyBelowTheStream(t *testing.T) {
	cases := []struct {
		stream, rendered int
		want             []int
	}{
		{1080, 0, []int{720, 540}},
		{1080, 1080, []int{720, 540}},
		{1080, 2160, []int{720, 540}},
		{720, 0, []int{540}},
		{540, 0, nil},
		{360, 0, nil},
		{1080, 540, []int{540}},
		{1080, 810, []int{720, 540}},
		{720, 480, nil},
		{1440, 0, []int{1080, 720}},
		{1440, 1080, []int{1080, 720}},
		{1440, 720, []int{720, 540}},
	}
	for _, c := range cases {
		got := TierHeights(c.stream, c.rendered)
		if fmt.Sprint(got) != fmt.Sprint(c.want) {
			t.Errorf("TierHeights(%d, %d) = %v, want %v", c.stream, c.rendered, got, c.want)
		}
	}
}

func TestStreamTiersWidthAndBitrate(t *testing.T) {
	got := fmt.Sprint(StreamTiers(1920, 1080, 8000, 0))
	if got != "[{1280 720 3555} {960 540 2000}]" {
		t.Errorf("1080p à 8000 : %s", got)
	}
	if got := fmt.Sprint(StreamTiers(1280, 720, 0, 0)); got != "[{960 540 0}]" {
		t.Errorf("720p sans débit : %s", got)
	}
}

// Le Remote Play garde ses modes : 1080p et 60 au plus.
func TestRemotePlayStaysWithinTheConsoleModes(t *testing.T) {
	for label, want := range map[string]string{"2160p": "1080p", "1440p": "1080p", "1080p": "1080p", "540p": "540p", "360p": "540p", "": "720p"} {
		if got := RemotePlayResolution(label); got != want {
			t.Errorf("RemotePlayResolution(%q) = %q, want %q", label, got, want)
		}
	}
	for fps, want := range map[int]int{120: 60, 60: 60, 30: 30, 0: 60} {
		if got := RemotePlayFPS(fps); got != want {
			t.Errorf("RemotePlayFPS(%d) = %d, want %d", fps, got, want)
		}
	}
}

// LES TAILLES D'UNE CONSOLE (chantier 108) : sans réglage, l'échelle de la 0.24.1, la taille de la console en tête pour
// le rétro ; un réglage se range dans l'ordre de l'échelle, et refuse une taille inconnue, la taille de la console hors du
// rétro, une liste vide.
func TestStreamSizesOfAConsole(t *testing.T) {
	if got := fmt.Sprint(DefaultStreamSizes("snes")); got != "[console 540p 720p 1080p 1440p]" {
		t.Errorf("DefaultStreamSizes(snes) = %s", got)
	}
	if got := fmt.Sprint(DefaultStreamSizes("ps5")); got != "[540p 720p 1080p 1440p]" {
		t.Errorf("DefaultStreamSizes(ps5) = %s", got)
	}
	if got, err := CheckStreamSizes("nes", []string{"1440p", " 360P ", "console", "360p"}); err != nil || fmt.Sprint(got) != "[console 360p 1440p]" {
		t.Errorf("CheckStreamSizes(nes) = %v, %v", got, err)
	}
	for _, refused := range []struct {
		console string
		sizes   []string
	}{{"ps5", []string{"console"}}, {"nes", []string{"480p"}}, {"nes", nil}, {"nes", []string{}}} {
		if got, err := CheckStreamSizes(refused.console, refused.sizes); err == nil {
			t.Errorf("CheckStreamSizes(%s, %v) = %v ; attendu un refus", refused.console, refused.sizes, got)
		}
	}
	if got := fmt.Sprint(StreamSizesOf("ps1", nil)); got != "[console 540p 720p 1080p 1440p]" {
		t.Errorf("StreamSizesOf(ps1, rien) = %s", got)
	}
	if got := fmt.Sprint(StreamSizesOf("ps1", []string{"360p"})); got != "[360p]" {
		t.Errorf("StreamSizesOf(ps1, 360p) = %s", got)
	}
}

// LA TAILLE D'UN LANCEMENT, PARMI CELLES PROPOSÉES : la demandée si elle y est ; rien de demandé, le défaut de la console
// (la sienne au rétro, 720p ailleurs) ; sinon la plus grande en dessous, ou la plus petite.
func TestOfferedResolution(t *testing.T) {
	cases := []struct {
		console, label string
		offered        []string
		want           string
	}{
		{"snes", "", nil, "console"},
		{"snes", "1080p", nil, "1080p"},
		{"ps5", "", nil, "720p"},
		{"ps5", "console", nil, "720p"}, // la taille de la console n'existe pas hors du rétro
		{"ps5", "480p", nil, "720p"},    // une taille inconnue : le défaut
		{"ps5", "2160p", nil, "1440p"},  // la 4K éteinte : la plus grande en dessous
		{"ps1", "1080p", []string{"360p", "540p"}, "540p"},
		{"ps1", "", []string{"360p", "540p"}, "540p"},     // la taille de la console éteinte compte pour 720p
		{"ps1", "360p", []string{"540p", "720p"}, "540p"}, // rien en dessous : la plus petite
		{"nes", "360p", []string{"console", "1440p"}, "console"},
		{"nes", "2160p", []string{"console", "1440p"}, "1440p"},
	}
	for _, c := range cases {
		if got := OfferedResolution(c.console, c.label, c.offered); got != c.want {
			t.Errorf("OfferedResolution(%s, %q, %v) = %q ; attendu %q", c.console, c.label, c.offered, got, c.want)
		}
	}
}
