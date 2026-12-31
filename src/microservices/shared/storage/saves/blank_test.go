package saves

import (
	"bytes"
	"encoding/binary"
	"os"
	"path/filepath"
	"testing"
	"time"
)

// UNE CARTE NEUVE N'EST PAS UNE SAUVEGARDE, la même qui tient un jeu en est une : chaque format, tel que son cœur l'écrit.
func TestANewMemoryCardIsNotASave(t *testing.T) {
	filled := func(size int, value byte) []byte { return bytes.Repeat([]byte{value}, size) }
	ps1 := func(state byte) []byte {
		card := make([]byte, 128*1024)
		copy(card, "MC")
		for block := 1; block < 16; block++ {
			card[block*128] = 0xA0
		}
		card[3*128] = state

		return card
	}
	ps2 := func(entries uint32) []byte {
		card := filled(100*528, 0xFF)
		copy(card, "Sony PS2 Memory Card Format 1.2.0.0")
		binary.LittleEndian.PutUint32(card[0x34:], 41)
		binary.LittleEndian.PutUint32(card[0x3C:], 0)
		binary.LittleEndian.PutUint32(card[82*528+4:], entries)

		return card
	}
	n64 := func(at int, value byte) []byte {
		memory := filled(0x800+4*0x8000+0x8000+0x20000, 0xFF)
		for card := 0; card < 4; card++ {
			clear(memory[0x800+card*0x8000 : 0x800+card*0x8000+0x500])
		}
		memory[at] = value

		return memory
	}
	vmu := func(entry byte) []byte {
		card := make([]byte, 128*1024)
		card[250*512+64] = entry
		card[255*512] = 0x55

		return card
	}
	saturn := func(value byte) []byte {
		memory := []byte{}
		for _, letter := range append(bytes.Repeat([]byte("BackUpRam Format"), 4), make([]byte, 1000)...) {
			memory = append(memory, 0xFF, letter)
		}
		memory[1501] = value

		return memory
	}
	footer := []byte("|<--Snip above here to create a raw sav by excluding this DeSmuME savedata footer:|-DESMUME SAVE-|")

	for _, card := range []struct {
		console, path string
		empty, used   []byte
	}{
		{"snes", "sram/snes/jeu.srm", filled(8192, 0xFF), append(filled(8191, 0xFF), 1)},
		{"gba", "sram/gba/jeu.srm", filled(131072, 0), append(filled(131071, 0), 1)},
		{"ps1", "sram/ps1/jeu.srm", ps1(0xA0), ps1(0x51)},
		{"n64", "sram/n64/jeu.srm", n64(0, 0xFF), n64(12, 7)},
		{"n64", "sram/n64/jeu.srm", n64(0x800+0x8000+0x300, 0), n64(0x800+0x8000+0x300, 'N')},
		{"ps2", "cores/pcsx2/jeu.ps2", ps2(2), ps2(3)},
		{"dreamcast", "cores/flycast/MK-1.A1.bin", vmu(0), vmu(0x33)},
		{"saturn", "cores/yabause/jeu.srm", saturn(0), saturn(0x80)},
		{"saturn", "cores/kronos/kronos/saturn/jeu.ram", saturn(0), saturn(0x80)},
		{"saturn", "cores/mednafen_saturn/jeu.bcr", append(bytes.Repeat([]byte("BackUpRam Format"), 32), make([]byte, 500)...),
			append(append(bytes.Repeat([]byte("BackUpRam Format"), 32), make([]byte, 500)...), 0x80)},
		{"nds", "cores/desmume/jeu.dsv", append(filled(65536, 0xFF), footer...), append(append(filled(65535, 0xFF), 1), footer...)},
	} {
		tree := filepath.Join(t.TempDir(), "alice")
		full := filepath.Join(tree, card.path)
		if err := os.MkdirAll(filepath.Dir(full), 0o755); err != nil {
			t.Fatal(err)
		}
		for content, wanted := range map[*[]byte]int{&card.empty: 0, &card.used: 1} {
			if err := os.WriteFile(full, *content, 0o644); err != nil {
				t.Fatal(err)
			}
			if saves := Games(tree); len(saves) != wanted {
				t.Errorf("%s : %d sauvegarde(s), attendu %d", card.path, len(saves), wanted)
			}
		}
	}

	// Dolphin pose le titre du jeu dès le lancement ; la sauvegarde vient dans `data/`.
	tree := filepath.Join(t.TempDir(), "alice")
	title := filepath.Join(tree, "cores", "dolphin", "User", "Wii", "title", "00010000", "534d4e50")
	for _, file := range []string{"content/title.tmd", "data/save.bin"} {
		full := filepath.Join(title, file)
		if err := os.MkdirAll(filepath.Dir(full), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(full, []byte("x"), 0o644); err != nil {
			t.Fatal(err)
		}
		if wanted := file == "data/save.bin"; Has(tree, "wii", "SMNP") != wanted {
			t.Errorf("Wii, %s écrit : %v, attendu %v", file, !wanted, wanted)
		}
	}
}

// UNE CARTE NEUVE NE SE NOMME PAS, et se remplace quand on restaure la bonne.
func TestABlankCardIsReplacedByARestore(t *testing.T) {
	root := t.TempDir()
	tree := filepath.Join(root, "alice")
	played(t, tree, time.Now())
	card := filepath.Join(tree, "sram", "snes", game+".srm")
	if err := Backup(root, "alice", "snes", game); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(card, bytes.Repeat([]byte{0xFF}, 8192), 0o644); err != nil {
		t.Fatal(err)
	}
	if _, exists := OwnSave(tree, "snes", game); exists {
		t.Fatal("une pile neuve passe pour une sauvegarde")
	}
	if err := Restore(root, "alice", Local, "snes", game); err != nil {
		t.Fatal(err)
	}
	if content, _ := os.ReadFile(card); string(content) != "pile" {
		t.Errorf("restaurée : %q", content)
	}
	if local, _ := Tree(root, "alice", Local); !Has(local, "snes", game) {
		t.Error("la carte neuve a pris la place du backup")
	}
}
