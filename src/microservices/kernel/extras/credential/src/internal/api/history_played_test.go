package api

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"
	"strings"
	"testing"
	"time"
)

// LE TEMPS DE JEU QU'ON AVAIT À UN MOMENT : mes parties de ce jeu jusque-là, celle qu'une sauvegarde coupe jusqu'à elle ; ni celles d'un
// autre jeu ou d'un autre compte, ni celles qu'on a seulement regardées.
func TestTheTimePlayedWhenASaveWasMade(t *testing.T) {
	bench := newUsageBench(t)
	begin := time.Now().UTC().Add(-10 * time.Hour).Truncate(time.Second)
	at := func(minutes int) time.Time { return begin.Add(time.Duration(minutes) * time.Minute) }
	play := func(bearer, role, reference string, from, to int) {
		id := bench.play(bearer, role, "ps1", reference, reference, fmt.Sprintf("%s-%s-%d", reference, role, from))
		ended := any(at(to).Format("2006-01-02 15:04:05.999999"))
		if to == 0 {
			ended = nil
		}
		if _, err := bench.db.Exec(`UPDATE usage.play_history SET started_at = ?, ended_at = ? WHERE id = ?`, at(from).Format("2006-01-02 15:04:05.999999"), ended, id); err != nil {
			t.Fatal(err)
		}
	}
	play(bench.marc, "owner", "crash", 0, 30)
	play(bench.marc, "player", "crash", 60, 80)
	play(bench.marc, "spectator", "crash", 90, 100)
	play(bench.marc, "owner", "tekken", 100, 200)
	play(bench.admin, "owner", "crash", 0, 300)
	// Encore en cours : elle compte jusqu'à maintenant.
	play(bench.marc, "owner", "crash", 540, 0)

	ask := func(bearer string, moments ...time.Time) (int, []int64) {
		query := url.Values{"console_id": {"ps1"}, "reference": {"crash"}}
		for _, moment := range moments {
			query.Add("until", moment.Format(time.RFC3339Nano))
		}
		answer := bench.call(http.MethodGet, "/api/v1/history/played?"+query.Encode(), "", bearer)
		var body struct {
			Item struct {
				Seconds []int64 `json:"seconds"`
			} `json:"item"`
		}
		if answer.Code == http.StatusOK && json.Unmarshal(answer.Body.Bytes(), &body) != nil {
			t.Fatalf("la réponse ne se lit pas : %s", answer.Body.String())
		}

		return answer.Code, body.Item.Seconds
	}

	// Avant la première partie ; en plein dedans ; après elle ; dans la deuxième ; après celle qu'on a regardée ; et maintenant.
	code, seconds := ask(bench.marc, at(-5), at(10), at(45), at(70), at(120), time.Now().UTC().Add(time.Minute))
	expected := []int64{0, 10 * 60, 30 * 60, 40 * 60, 50 * 60, 110 * 60}
	if code != http.StatusOK || len(seconds) != len(expected) {
		t.Fatalf("le temps joué = %d %v", code, seconds)
	}
	for index, want := range expected {
		if gap := seconds[index] - want; gap < -5 || gap > 5 {
			t.Errorf("au moment %d : %d s, attendu %d", index, seconds[index], want)
		}
	}
	// Chacun le sien.
	if _, others := ask(bench.admin, at(120)); len(others) != 1 || others[0] != 120*60 {
		t.Errorf("celui d'un autre compte = %v, attendu deux heures", others)
	}

	if code, _ := ask(bench.marc); code != http.StatusUnprocessableEntity {
		t.Errorf("sans moment = %d", code)
	}
	for _, query := range []string{"console_id=ps1&until=2026-12-29T20:14:00Z", "console_id=ps1&reference=crash&until=hier",
		"console_id=ps1&reference=crash" + strings.Repeat("&until=2026-12-29T20:14:00Z", playedMoments+1)} {
		if answer := bench.call(http.MethodGet, "/api/v1/history/played?"+query, "", bench.marc); answer.Code != http.StatusUnprocessableEntity {
			t.Errorf("%.60s = %d", query, answer.Code)
		}
	}
	if answer := bench.call(http.MethodGet, "/api/v1/history/played?console_id=ps1&reference=crash&until=2026-12-29T20:14:00Z", "", ""); answer.Code != http.StatusUnauthorized {
		t.Errorf("sans compte = %d", answer.Code)
	}
}
