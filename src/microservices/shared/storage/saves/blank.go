package saves

import (
	"bytes"
	"encoding/binary"
	"os"
	"path/filepath"
	"strings"
)

// UNE CARTE MÉMOIRE NEUVE N'EST PAS UNE SAUVEGARDE (le porteur, 2026-11-15 : « Oui on ignore les sauvegardes vide pour le moment »). Un
// cœur écrit la sienne dès que le jeu démarre, formatée ou à zéro : sur la dev, 23 des 24 cartes de PlayStation ne tenaient rien, et
// leurs jeux proposaient « Continuer ». Chaque format dit s'il tient quelque chose ; un fichier qu'on ne sait pas lire en tient une.

// blank — ce fichier, ou ce dossier, écrit par le cœur d'une console, ne tient-il aucune sauvegarde ?
func blank(console, path string) bool {
	switch console {
	case "wii":
		// Dolphin pose `content/title.tmd` au lancement ; le jeu, ses fichiers dans `data/`.
		_, latest := measure(filepath.Join(path, "data"))

		return latest.IsZero()
	case "psp":
		return false
	case "ps2":
		return blankPS2Card(path)
	}
	card, err := os.ReadFile(path)
	if err != nil {
		return false
	}
	switch {
	case uniform(card):
		return true
	case console == "ps1":
		return blankPS1Card(card)
	case console == "n64":
		return blankN64Memory(card)
	case console == "dreamcast":
		return blankVMU(card)
	case console == "saturn":
		return blankSaturnMemory(card)
	case console == "nds":
		// DeSmuME signe la fin de son fichier.
		at := bytes.Index(card, []byte("|<--Snip above here"))

		return at >= 0 && uniform(card[:at])
	}

	return false
}

// uniform — rien, ou le même octet partout : une pile neuve.
func uniform(data []byte) bool {
	return len(data) == 0 || bytes.Count(data, data[:1]) == len(data)
}

// blankPS1Card — quinze blocs, un état chacun dans les cadres 1 à 15 de l'en-tête : 0x5x, pris.
func blankPS1Card(card []byte) bool {
	const frame = 128
	if len(card) < 16*frame || string(card[:2]) != "MC" {
		return false
	}
	for block := 1; block < 16; block++ {
		if card[block*frame]&0xF0 == 0x50 {
			return false
		}
	}

	return true
}

// blankPS2Card — le dossier racine n'a que ses deux entrées, lui-même et son parent (engine/ps2card.go). Huit mégaoctets : on n'en lit
// que l'en-tête et cette entrée.
func blankPS2Card(path string) bool {
	const page, cluster = 512 + 16, 2 * (512 + 16)
	file, err := os.Open(path)
	if err != nil {
		return false
	}
	defer file.Close()
	head := make([]byte, 0x40)
	if _, err := file.ReadAt(head, 0); err != nil {
		info, statErr := file.Stat()

		return statErr == nil && info.Size() == 0
	}
	if !strings.HasPrefix(string(head), "Sony PS2 Memory Card Format") {
		// Pas formatée : effacée de bout en bout, le jeu n'y a rien écrit.
		return uniform(head)
	}
	first, root := binary.LittleEndian.Uint32(head[0x34:]), binary.LittleEndian.Uint32(head[0x3C:])
	entry := make([]byte, 8)
	if _, err := file.ReadAt(entry, int64(first+root)*cluster); err != nil {
		return false
	}

	return binary.LittleEndian.Uint32(entry[4:]) <= 2
}

// blankN64Memory — ce que parallel_n64 range d'un bloc : la puce de la cartouche, les quatre cartes des manettes, formatées d'office, puis
// la mémoire à pile et la mémoire flash.
func blankN64Memory(memory []byte) bool {
	const chip, pack, notes = 0x800, 0x8000, 0x300
	if len(memory) != chip+4*pack+0x8000+0x20000 {
		return false
	}
	if !uniform(memory[:chip]) || !uniform(memory[chip+4*pack:chip+5*pack]) || !uniform(memory[chip+5*pack:]) {
		return false
	}
	for card := 0; card < 4; card++ {
		// Seize notes de trente-deux octets, nulles tant qu'elles sont libres.
		if at := chip + card*pack + notes; bytes.Count(memory[at:at+16*32], []byte{0}) != 16*32 {
			return false
		}
	}

	return true
}

// blankVMU — 256 blocs ; le dossier va du bloc 253 au 241, une entrée tous les trente-deux octets, à zéro quand elle est libre.
func blankVMU(card []byte) bool {
	const block = 512
	if len(card) != 256*block {
		return false
	}
	for at := 241 * block; at < 254*block; at += 32 {
		if card[at] != 0 {
			return false
		}
	}

	return true
}

// blankSaturnMemory — « BackUpRam Format », quatre fois dans la console, trente-deux dans sa cartouche, puis plus rien. Yabause garde
// l'octet mort qu'intercale la console.
func blankSaturnMemory(memory []byte) bool {
	signature := []byte("BackUpRam Format")
	written := bytes.ReplaceAll(memory, []byte{0xFF}, nil)
	formatted := false
	for bytes.HasPrefix(written, signature) {
		written, formatted = written[len(signature):], true
	}

	return formatted && uniform(written)
}
