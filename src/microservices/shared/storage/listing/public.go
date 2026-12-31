package listing

import (
	"net"
	"strings"

	"gameflex/consoles"
)

// PublicHeader — CE QU'UN VISITEUR SANS COMPTE LIT DE CE SERVEUR (chantier 107, À propos › Ce serveur, `/about/this-server`) :
// son nom, sa version et son édition, ses consoles et le nombre de leurs jeux, sa machine (système, processeur, mémoire,
// cartes graphiques). RIEN DE PRIVÉ (le porteur, 2026-12-21 : « Rien de privé comme l'adresse IP ou chemin du dossier ») :
// ni adresse — un nom qui n'est qu'une adresse IP est retiré —, ni commit, ni pilote, ni le modèle de l'appareil, ni les
// dates, ni les portées, ni les consoles coupées.
type PublicHeader struct {
	Server   PublicServer   `json:"server"`
	Consoles map[string]int `json:"consoles"`
	Machine  PublicMachine  `json:"machine"`
}

// PublicServer — le nom, la version et l'édition du serveur.
type PublicServer struct {
	Hostname string `json:"hostname,omitempty"`
	Version  string `json:"version,omitempty"`
	Edition  string `json:"edition,omitempty"`
}

// PublicMachine — le système, le processeur, la mémoire et les cartes graphiques.
type PublicMachine struct {
	OS       string      `json:"os,omitempty"`
	CPU      string      `json:"cpu,omitempty"`
	Cores    int         `json:"cores,omitempty"`
	RAMBytes int64       `json:"ramBytes,omitempty"`
	GPUs     []PublicGPU `json:"gpus,omitempty"`
}

// PublicGPU — une carte graphique : son fabricant, son nom, sa mémoire.
type PublicGPU struct {
	Vendor    string `json:"vendor,omitempty"`
	Name      string `json:"name,omitempty"`
	VRAMBytes int64  `json:"vramBytes,omitempty"`
}

// Public — l'en-tête réduit à ce qui se montre sans compte. Les jeux sont ceux de la section des jeux (Roms), comme la
// page les compte pour un serveur rejoint.
func (header Header) Public() PublicHeader {
	public := PublicHeader{Consoles: map[string]int{}}
	if header.Server != nil {
		public.Server = PublicServer{Hostname: publicName(header.Server.Hostname), Version: header.Server.Version, Edition: header.Server.Edition}
	}
	for console, count := range header.Sections[Roms].Consoles {
		// Ceux de « PC (Ports) » sont déjà comptés chez leur console.
		if !consoles.ShowsOthers(console) {
			public.Consoles[console] = count
		}
	}
	if header.Machine != nil {
		machine := header.Machine
		public.Machine = PublicMachine{OS: machine.OS, CPU: machine.CPU, Cores: machine.Cores, RAMBytes: machine.RAMBytes}
		for _, gpu := range machine.GPUs {
			public.Machine.GPUs = append(public.Machine.GPUs, PublicGPU{Vendor: gpu.Vendor, Name: gpu.Name, VRAMBytes: gpu.VRAMBytes})
		}
	}

	return public
}

// publicName — le nom du serveur, vide s'il n'est qu'une adresse IP (avec ou sans son port, entre crochets ou non).
func publicName(name string) string {
	host := strings.TrimSpace(name)
	if split, _, err := net.SplitHostPort(host); err == nil {
		host = split
	}
	if net.ParseIP(strings.Trim(host, "[]")) != nil {
		return ""
	}

	return strings.TrimSpace(name)
}
