package federation

import (
	"encoding/json"
	"net/http"
	"strings"
	"testing"
)

// LA RECHERCHE SUR MES SERVEURS (chantier 107) : les jeux du serveur principal que le kernel trouve (Kiosk.OwnGames), puis
// ceux de chaque serveur de ma liste FE, lus dans la copie de son listing — avec ce qui mène à leur fiche (le code
// d'adresse, la référence `srv<id>:…`), et seulement ce que mon compte y voit (le compte de marc n'ouvre que la NES).
// Le titre exact d'abord (`#1018`). Un serveur à la fois ou tous, certaines consoles ou toutes ; moins de deux caractères,
// rien ; un serveur hors de ma liste, 404. La seconde route dit les consoles de chacun.
func TestTheSearchReadsMineThenTheCopiesOfMyList(t *testing.T) {
	distant := peer(t, &fakeHost{})
	kiosk := &fakeKiosk{member: "marc", entries: []Entry{
		{ID: 3, Link: distant.URL, Code: "abc123", Hostname: "Chez Paul",
			Accounts: []EntryAccount{{Username: "marc", Account: "marc", Token: accountToken}}},
		{ID: 5, Link: distant.URL, Hostname: "Chez Léa", Accounts: []EntryAccount{{Username: "lea", Account: "lea", Token: accountToken}}},
	}}
	kiosk.copies.Dir = t.TempDir()
	mine, _ := kiosk.entries[0].AsMember("marc")
	if _, err := kiosk.copies.Refresh(mine.Peer()); err != nil {
		t.Fatalf("la copie du listing : %v", err)
	}
	search := func(query string) (int, string) {
		t.Helper()
		answer := gesture(kiosk, http.MethodGet, "/api/v1/retrogaming/search?"+strings.ReplaceAll(query, " ", "+"), "")
		var hits struct {
			Data []GameHit `json:"data"`
		}
		_ = json.Unmarshal(answer.Body.Bytes(), &hits)
		found := []string{}
		for _, hit := range hits.Data {
			found = append(found, hit.Title+"@"+hit.ConsoleID+"/"+hit.Reference+"/"+hit.Code)
		}

		return answer.Code, strings.Join(found, ", ")
	}
	for query, want := range map[string]string{
		"q=zel":                        "Zelda@nes/srv3:u2/abc123, Zelda Classic@nes/zc/",
		"q=zelda":                      "Zelda@nes/srv3:u2/abc123, Zelda Classic@nes/zc/",
		"q=zel&server=0":               "Zelda Classic@nes/zc/",
		"q=zel&server=3":               "Zelda@nes/srv3:u2/abc123",
		"q=ma&consoles=snes":           "",
		"q=o&consoles=gba":             "",
		"q=go&consoles=gba,snes":       "Golden Sun@gba/gs/",
		"q=METROID&server=3&consoles=": "Metroid@nes/srv3:u1/abc123",
		"q=classic zelda":              "Zelda Classic@nes/zc/",
		"q=sun":                        "Golden Sun@gba/gs/",
	} {
		if code, got := search(query); code != http.StatusOK || got != want {
			t.Errorf("%s = %d « %s », attendu « %s »", query, code, got, want)
		}
	}
	for query, want := range map[string]int{"q=zel&server=5": http.StatusNotFound, "q=zel&server=99": http.StatusNotFound, "q=zel&server=x": http.StatusBadRequest} {
		if code, _ := search(query); code != want {
			t.Errorf("%s = %d, attendu %d", query, code, want)
		}
	}

	answer := gesture(kiosk, http.MethodGet, "/api/v1/retrogaming/search/consoles", "")
	var consoles struct {
		Data []searchedConsoles `json:"data"`
	}
	if err := json.Unmarshal(answer.Body.Bytes(), &consoles); err != nil || len(consoles.Data) != 2 ||
		consoles.Data[0].ServerID != 0 || strings.Join(consoles.Data[0].Consoles, ",") != "gba,nes" ||
		consoles.Data[1].ServerID != 3 || strings.Join(consoles.Data[1].Consoles, ",") != "nes" {
		t.Fatalf("les consoles = %d %s", answer.Code, answer.Body.String())
	}
}
