package listing

import (
	"encoding/json"
	"strings"
	"testing"
	"time"
)

// Ce qui se montre sans compte : le nom, la version, l'édition, les jeux par console et la machine — rien d'autre.
func TestPublicKeepsOnlyTheBasics(t *testing.T) {
	header := Header{
		Version: 1, Source: SelfSource, Name: "Chez moi", UpdatedAt: time.Now(),
		Sections: map[string]SectionInfo{Roms: {Consoles: map[string]int{"nes": 12, "ps5": 3}}, Bios: {Consoles: map[string]int{"ps2": 4}}},
		Server:   &Server{Hostname: "Le salon", Version: "0.24.1", Commit: "abc123", Edition: "OS"},
		Machine: &Machine{OS: "Linux", CPU: "Ryzen 7 5700X", Cores: 16, RAMBytes: 32 << 30, Device: "SM-S931B",
			GPUs: []GPU{{Vendor: "AMD", Name: "RX 6700 XT", Driver: "amdgpu", VRAMBytes: 12 << 30}}},
		Scopes: []string{"catalog"}, DisabledConsoles: []string{"n64"},
	}
	public := header.Public()

	if public.Server != (PublicServer{Hostname: "Le salon", Version: "0.24.1", Edition: "OS"}) {
		t.Fatalf("server = %+v", public.Server)
	}
	if len(public.Consoles) != 2 || public.Consoles["nes"] != 12 || public.Consoles["ps5"] != 3 {
		t.Fatalf("consoles = %v (the games section only)", public.Consoles)
	}
	if public.Machine.OS != "Linux" || public.Machine.Cores != 16 || len(public.Machine.GPUs) != 1 || public.Machine.GPUs[0].VRAMBytes != 12<<30 {
		t.Fatalf("machine = %+v", public.Machine)
	}
	body, _ := json.Marshal(public)
	for _, private := range []string{"abc123", "amdgpu", "SM-S931B", "catalog", "n64", "updatedAt", "Chez moi", "ps2"} {
		if strings.Contains(string(body), private) {
			t.Errorf("%q leaks into %s", private, body)
		}
	}
}

// Un nom qui n'est qu'une adresse IP ne se montre pas ; un nom de domaine, si.
func TestPublicNameDropsAddresses(t *testing.T) {
	for name, want := range map[string]string{
		"203.0.113.7": "", "203.0.113.7:10200": "", "[::1]:10200": "", "fe80::1": "", "  198.51.100.2 ": "",
		"gameflex.example.org": "gameflex.example.org", "gameflex.example.org:10200": "gameflex.example.org:10200", "Le salon": "Le salon",
	} {
		if got := publicName(name); got != want {
			t.Errorf("publicName(%q) = %q, want %q", name, got, want)
		}
	}
}

// Un en-tête sans serveur ni machine (une ressource) rend des champs vides, et des consoles jamais nulles.
func TestPublicOfAnEmptyHeader(t *testing.T) {
	public := Header{}.Public()
	if public.Consoles == nil || len(public.Consoles) != 0 || public.Server != (PublicServer{}) {
		t.Fatalf("public = %+v", public)
	}
}
