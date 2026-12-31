package consoles

import "slices"

// LES PORTS (chantier 40, #609 ; chantiers 72, 77 et 91 ; `#1102`).
//
// Un port est un jeu recompilé, construit chez le joueur depuis SA copie, qui
// se lance à la place d'un émulateur. Il n'accepte qu'une version précise de
// certains jeux, reconnus à leur identifiant et à leur version (PortTitle).
//
// ILS SONT UNE CONSOLE À PART, « PC (Ports) » (PortsID ; le porteur, 2026-12-31 :
// « les ports sont une console apparts. Il n'y a pas que la PS5 qui est
// portée ») : ses cœurs sont les ports ; ses droits, son interrupteur, ses
// réglages, son statut et son temps de jeu sont à elle. Du 2026-11-30 à ce
// jour-là, un port était un cœur de la PS5, choisi dans le préréglage.
//
// SES JEUX SONT CEUX D'AUTRES CONSOLES, quelle qu'elle soit (Console.GamesOf) :
// un port lit une copie là où elle est, dans le dossier de sa console. C'est
// le même jeu, sous la même référence : sa fiche, ses images, son correctif et
// sa sauvegarde, que l'émulateur et le port partagent (le porteur, 2026-11-30).
//
// SERVEUR OU MOBILE (le porteur : « dans le futur peut-être qu'on aura des
// ports pour mobile aussi, lancés depuis le téléphone ») : `Mobile` dit où il
// tourne. Aujourd'hui, tous tournent sur le serveur.
//
// PAS DE JEUX RÉTRO (le porteur, 2026-11-23 : « On ne va pas recompiler les
// jeux rétro, les émulateurs sont déjà très bien ») : les ports sont ceux des
// PS3, PS4 et PS5.

// PortsID — la console « PC (Ports) » du registre.
const PortsID = "ports"

// PortTitle — un jeu-dossier qu'un port accepte : sa console, son identifiant et sa version (storage.PortOf). Un port recompilé ne
// connaît qu'une version précise du jeu (AstroHybrid : Astro Bot 01.019.000).
type PortTitle struct {
	From    string
	TitleID string
	Version string
}

// Port — un port : son cœur (le nom du registre, un de ceux de « PC (Ports) »), les jeux qu'il accepte (Titles), et s'il tourne sur
// le téléphone (`Mobile`) plutôt que sur le serveur.
type Port struct {
	Core   string
	Titles []PortTitle
	Mobile bool
}

var ports = []Port{
	// AstroHybrid (chantiers 72, 89 et 91, à l'essai sur la dev) : le jeu relié en programme Linux par AnyPS5, rendu par
	// la couche graphique de notre Kyty, avec les réglages de KytyPS5 et la fiche du jeu, sur le serveur. Il se construit
	// à la première partie, depuis la copie du joueur. Astro Bot, la version éprouvée.
	{Core: "AstroHybrid (streamex)", Titles: []PortTitle{
		{From: "ps5", TitleID: "PPSA21567", Version: "01.019.000"},
		// FF XVI (chantier 89), sur la dev pour l'essai : au banc, ses menus et son ouverture (journal 898).
		{From: "ps5", TitleID: "PPSA10665", Version: "01.003.004"},
		// Clair Obscur (Unreal 5), sur la dev pour l'essai : au banc, l'écran titre, une nouvelle partie et son ouverture
		// (journal 924).
		{From: "ps5", TitleID: "PPSA17599", Version: "01.500.300"},
	}},
}

// Ports — les ports connus, dans l'ordre du registre.
func Ports() []Port {
	return append([]Port(nil), ports...)
}

// PortSources — les consoles dont des ports lisent les jeux, triées.
func PortSources() []string {
	sources := []string{}
	for _, port := range ports {
		for _, title := range port.Titles {
			if !slices.Contains(sources, title.From) {
				sources = append(sources, title.From)
			}
		}
	}
	slices.Sort(sources)

	return sources
}

// portCores — les cœurs de « PC (Ports) » : les ports, dans l'ordre.
func portCores() []string {
	cores := []string{}
	for _, port := range ports {
		cores = append(cores, port.Core)
	}

	return cores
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

// PadOf — la console dont une partie lit la manette : celle du jeu, ou celle qu'elle déclare quand elle n'en a pas à elle
// (Console.Pad). Un jeu PS5 porté se joue à la DualSense.
func PadOf(console string) string {
	if pad := byID[console].Pad; pad != "" {
		return pad
	}

	return console
}
