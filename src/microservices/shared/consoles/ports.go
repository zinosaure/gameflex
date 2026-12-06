package consoles

import "sort"

// LES PORTS (chantier 40, #609 ; chantiers 72, 77 et 91).
//
// Un port est un jeu recompilé, construit chez le joueur depuis SA copie, qui
// se lance À LA PLACE DE L'ÉMULATEUR de la console du jeu : ce n'est pas une
// console (le porteur, 2026-11-30 : « ports c'est pas une console mais un
// préréglage/émulateur. Il faut que dans préréglage on choisit si on veut
// lancer avec l'émulateur ou en portage »). Un port est donc un CŒUR de la
// console d'origine (`ps5` : « AstroHybrid (streamex) » à côté de « KytyPS5
// (streamex) »), qui n'accepte qu'une version précise de certains jeux,
// reconnus à leur identifiant et à leur version (Titles). La console `ports`,
// et ses jeux dérivés sous un autre identifiant, sont partis : un jeu garde
// une fiche, un temps de jeu et une sauvegarde, que l'émulateur et le port
// partagent.
//
// SERVEUR OU MOBILE (le porteur : « il faut noter le portage comme Ports
// (Serveur) et Ports (Mobile). Car dans le futur peut-être qu'on aura des
// ports pour mobile aussi, lancés depuis le téléphone ») : `Mobile` dit où il
// tourne : le préréglage le nomme « … (streamex - ports) », ou « - ports-mobile »
// (le porteur, 2026-11-30 : un seul sélecteur). Aujourd'hui, tous tournent
// sur le serveur.
//
// PAS DE JEUX RÉTRO (le porteur, 2026-11-23 : « On ne va pas recompiler les
// jeux rétro, les émulateurs sont déjà très bien ») : les ports sont ceux des
// PS3, PS4 et PS5.

// PortTitle — un jeu-dossier qu'un port accepte (une copie PS5 : `sce_sys/param.json`) : son identifiant et sa version.
// Un port recompilé ne connaît qu'une version précise du jeu (AstroHybrid : Astro Bot 01.019.000).
type PortTitle struct {
	TitleID string
	Version string
}

// Port — un port : son cœur (le nom du registre, parmi les cœurs de sa console), la console dont il lit les jeux
// (`From`, celle dont il est un cœur), ceux qu'il accepte (Titles), et s'il tourne sur le téléphone (`Mobile`) plutôt
// que sur le serveur.
//
// `Pad` : la console dont le port lit la manette — son profil de boutons, et le dessin à l'écran (Astro Bot, un jeu PS5,
// se joue à la DualSense). Vide : celle de sa console.
type Port struct {
	Core   string
	From   string
	Titles []PortTitle
	Pad    string
	Mobile bool
}

var ports = []Port{
	// AstroHybrid (chantiers 72, 89 et 91, à l'essai sur la dev) : le jeu relié en programme Linux par AnyPS5, rendu par
	// la couche graphique de notre Kyty, avec les réglages de KytyPS5 et la fiche du jeu, sur le serveur. Il se construit
	// à la première partie, depuis la copie du joueur. Astro Bot, la version éprouvée.
	{Core: "AstroHybrid (streamex)", From: "ps5", Pad: "ps5", Titles: []PortTitle{
		{TitleID: "PPSA21567", Version: "01.019.000"},
		// FF XVI (chantier 89), sur la dev pour l'essai : au banc, ses menus et son ouverture (journal 898).
		{TitleID: "PPSA10665", Version: "01.003.004"},
		// Clair Obscur (Unreal 5), sur la dev pour l'essai : au banc, l'écran titre, une nouvelle partie et son ouverture
		// (journal 924).
		{TitleID: "PPSA17599", Version: "01.500.300"},
	}},
}

// Ports — les ports connus, dans l'ordre du registre.
func Ports() []Port {
	return append([]Port(nil), ports...)
}

// PortSources — les consoles dont des ports lisent les jeux, triées.
func PortSources() []string {
	seen := map[string]bool{}
	sources := []string{}
	for _, port := range ports {
		if !seen[port.From] {
			seen[port.From] = true
			sources = append(sources, port.From)
		}
	}
	sort.Strings(sources)

	return sources
}

// ConsolePort — un port tel que le registre le décrit avec sa console : son cœur, et s'il tourne sur le téléphone.
type ConsolePort struct {
	Core   string `json:"core"`
	Mobile bool   `json:"mobile,omitempty"`
}

// portsOf — les ports d'une console, dans l'ordre du registre ; nil quand elle n'en a pas.
func portsOf(console string) []ConsolePort {
	var out []ConsolePort
	for _, port := range ports {
		if port.From == console {
			out = append(out, ConsolePort{Core: port.Core, Mobile: port.Mobile})
		}
	}

	return out
}

// PortByCore — le port de ce cœur ; faux pour un émulateur.
func PortByCore(core string) (Port, bool) {
	for _, port := range ports {
		if port.Core == core {
			return port, true
		}
	}

	return Port{}, false
}

// PadOf — la console dont une partie de `console` lit la manette, avec ce cœur : celle que le port déclare, sinon la
// console elle-même.
func PadOf(console, core string) string {
	if port, ok := PortByCore(core); ok && port.Pad != "" {
		return port.Pad
	}

	return console
}
