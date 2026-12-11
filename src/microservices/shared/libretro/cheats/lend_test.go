package cheats

import (
	"context"
	"encoding/json"
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"reflect"
	"testing"
)

// LE PAIR PRÊTE TOUTE LA LISTE DU JEU : la base et les codes de ses comptes, chacun une fois, sans le fichier qui le
// porte (le nom d'un compte) ni son état ; un dossier absent prête une liste vide.
func TestLentGivesTheWholeListWithoutOrigins(t *testing.T) {
	dir := t.TempDir()
	if list, err := Lent(filepath.Join(dir, "absent")); err != nil || list == nil || len(list) != 0 {
		t.Fatalf("un dossier absent : %#v, %v", list, err)
	}
	for name, text := range map[string]string{
		LibretroFile:   "cheat0_desc = \"A\"\ncheat0_code = \"AAAA\"\ncheat0_enable = true\n",
		"gino.txt":     "cheat0_desc = \"Doublon\"\ncheat0_code = \"AAAA\"\ncheat1_desc = \"G\"\ncheat1_code = \"GGGG\"\n",
		"server-3.txt": "cheat0_desc = \"S\"\ncheat0_code = \"SSSS\"\n",
	} {
		if err := os.WriteFile(filepath.Join(dir, name), []byte(text), 0o644); err != nil {
			t.Fatal(err)
		}
	}

	list, err := Lent(dir)
	want := []Cheat{{Code: "AAAA", Description: "A"}, {Code: "GGGG", Description: "G"}, {Code: "SSSS", Description: "S"}}
	if err != nil || !reflect.DeepEqual(list, want) {
		t.Fatalf("got %#v, %v ; want %#v", list, err, want)
	}
}

// fakeLender — un pair qui répond une liste (en JSON, comme la route), ou une erreur.
type fakeLender struct {
	body  string
	err   error
	asked [2]string
}

func (lender *fakeLender) GameCheats(_ context.Context, consoleID, gameKey string, into any) error {
	lender.asked = [2]string{consoleID, gameKey}
	if lender.err != nil {
		return lender.err
	}

	return json.Unmarshal([]byte(lender.body), into)
}

// L'EMPRUNT VÉRIFIE CE QUI ARRIVE : un code sur une ligne (ses parties jointes), un code vide, trop long ou déjà lu
// sauté, un nom sur une ligne ; le refus du pair remonte tel quel.
func TestBorrowChecksEachCode(t *testing.T) {
	long := make([]byte, MaxCode+1)
	for i := range long {
		long[i] = 'A'
	}
	lender := &fakeLender{body: `[{"code":"AAAA\nBBBB","description":"Deux\nlignes","enabled":true},{"code":"  "},` +
		`{"code":"` + string(long) + `"},{"code":"AAAA+BBBB","description":"Doublon"},{"code":"CCCC"}]`}
	list, err := Borrow(context.Background(), lender, "nes", "crc-1234ABCD")
	want := []Cheat{{Code: "AAAA+BBBB", Description: "Deux lignes"}, {Code: "CCCC"}}
	if err != nil || !reflect.DeepEqual(list, want) || lender.asked != [2]string{"nes", "crc-1234ABCD"} {
		t.Fatalf("got %#v, %v (demandé %v) ; want %#v", list, err, lender.asked, want)
	}

	if list, err := Borrow(context.Background(), &fakeLender{body: `[]`}, "nes", "crc-1234ABCD"); err != nil || len(list) != 0 {
		t.Fatalf("un pair sans codes : %#v, %v", list, err)
	}
	if _, err := Borrow(context.Background(), &fakeLender{err: fs.ErrPermission}, "nes", "crc-1234ABCD"); !errors.Is(err, fs.ErrPermission) {
		t.Fatalf("un refus : %v", err)
	}
}

// LE FICHIER D'UN SERVEUR FÉDÉRÉ : `server-<id>.txt`, qu'aucun compte ne prend.
func TestServerFileIsReserved(t *testing.T) {
	if got := ServerFile(12); got != "server-12.txt" || !IsServerFile(got) {
		t.Fatalf("ServerFile(12) = %q", got)
	}
	if IsServerFile("server-.txt") || IsServerFile("server-1.txt.bak") || IsServerFile("gino.txt") {
		t.Fatal("IsServerFile reconnaît un nom qui n'est pas celui d'un serveur")
	}
	if got := OwnFile("server-12"); got == ServerFile(12) {
		t.Fatalf("OwnFile(server-12) = %q", got)
	}
}

// UN `gameId` VENU D'UN PAIR désigne un seul dossier, jamais au-dessus.
func TestValidGameKey(t *testing.T) {
	for _, key := range []string{"crc-1234ABCD", "SLUS00594", "0100ABCD1234E000", "WUP-P-ARPE", "3f2a1c9e-0d4b-4c51-9a77-1e6b2f0c8d10"} {
		if !ValidGameKey(key) {
			t.Errorf("ValidGameKey(%q) = false", key)
		}
	}
	for _, key := range []string{"", ".", "..", "../x", "a/b", `a\b`, ".cache", "a..b", "a b"} {
		if ValidGameKey(key) {
			t.Errorf("ValidGameKey(%q) = true", key)
		}
	}
}
