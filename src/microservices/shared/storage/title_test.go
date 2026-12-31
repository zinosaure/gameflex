package storage

import (
	"encoding/binary"
	"os"
	"path/filepath"
	"testing"
)

// sfoWith — un PARAM.SFO qui ne contient que cette clé.
func sfoWith(key, value string) []byte {
	keys := append([]byte(key), 0)
	values := append([]byte(value), 0)
	data := make([]byte, 20+16)
	copy(data, "\x00PSF")
	binary.LittleEndian.PutUint32(data[8:], 36)
	binary.LittleEndian.PutUint32(data[12:], uint32(36+len(keys)))
	binary.LittleEndian.PutUint32(data[16:], 1)
	binary.LittleEndian.PutUint32(data[24:], uint32(len(values)))
	data = append(data, keys...)

	return append(data, values...)
}

func writeFile(t *testing.T, path string, content []byte) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, content, 0o644); err != nil {
		t.Fatal(err)
	}
}

func TestAGameIsKnownByItsTitleID(t *testing.T) {
	root := t.TempDir()

	ps5 := filepath.Join(root, "ps5")
	writeFile(t, filepath.Join(ps5, "sce_sys", "param.json"), []byte(`{"titleId":"PPSA35999"}`))
	if got := GameTitleID(ps5); got != "PPSA35999" {
		t.Fatalf("param.json : %q", got)
	}

	ps4 := filepath.Join(root, "ps4")
	writeFile(t, filepath.Join(ps4, "sce_sys", "param.sfo"), sfoWith("TITLE_ID", "CUSA07010"))
	if got := GameTitleID(ps4); got != "CUSA07010" {
		t.Fatalf("param.sfo : %q", got)
	}

	pkg := filepath.Join(root, "Sonic.pkg")
	header := make([]byte, 0x80)
	copy(header[0x40:], "UP0700-CUSA07010_00-SONICMANIA000000")
	writeFile(t, pkg, header)
	if got := GameTitleID(pkg); got != "CUSA07010" {
		t.Fatalf(".pkg : %q", got)
	}
}

// Il devient un nom de fichier : ce qui n'a pas sa forme ne passe pas, et ce
// qui ne se lit pas ne dit rien.
func TestATitleIDThatCannotBeTrustedIsIgnored(t *testing.T) {
	root := t.TempDir()

	bad := filepath.Join(root, "bad")
	writeFile(t, filepath.Join(bad, "sce_sys", "param.json"), []byte(`{"titleId":"../../etc"}`))
	if got := GameTitleID(bad); got != "" {
		t.Fatalf("identifiant hors forme : %q", got)
	}

	archive := filepath.Join(root, "FF7.zar")
	writeFile(t, archive, []byte("archive"))
	if got := GameTitleID(archive); got != "" {
		t.Fatalf(".zar : %q", got)
	}

	if got := GameTitleID(filepath.Join(root, "absent")); got != "" {
		t.Fatalf("absent : %q", got)
	}
}

// UN JEU PS3 DÉBALLÉ DIT LE SIEN (`#1068`), comme son `.iso` : celui d'un disque par `PS3_GAME/`, un jeu dématérialisé à sa racine. Rangé un dossier plus
// bas, un jeu se lit dans ses sous-dossiers, avec sa mise à jour ; un dossier qui en a davantage n'est pas une enveloppe.
func TestAnExtractedGameIsKnownWhereverItsFolderIs(t *testing.T) {
	for _, essai := range []struct {
		want  string
		files map[string]string
	}{
		{"BLES00001", map[string]string{"PS3_GAME/PARAM.SFO": "BLES00001"}},
		{"NPEA00001", map[string]string{"PARAM.SFO": "NPEA00001"}},
		{"BLES00001", map[string]string{"Ridge Racer 7 (Europe)/PS3_GAME/PARAM.SFO": "BLES00001"}},
		{"CUSA07010", map[string]string{"CUSA07010/sce_sys/param.sfo": "CUSA07010"}},
		{"CUSA07010", map[string]string{"Artbook/a.sfo": "x", "CUSA07010/sce_sys/param.sfo": "CUSA07010", "CUSA07010-UPDATE/sce_sys/param.sfo": "CUSA07010"}},
		{"", map[string]string{"a/a.sfo": "x", "b/b.sfo": "x", "c/c.sfo": "x", "d/sce_sys/param.sfo": "CUSA07010"}},
	} {
		game := t.TempDir()
		for path, title := range essai.files {
			writeFile(t, filepath.Join(game, filepath.FromSlash(path)), sfoWith("TITLE_ID", title))
		}
		if got := GameTitleID(game); got != essai.want {
			t.Errorf("%v : %q, attendu %q", essai.files, got, essai.want)
		}
	}
}
