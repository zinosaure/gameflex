package remote

import (
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

// UN TRANSFERT DURE TANT QUE QUELQUE CHOSE ARRIVE : il était coupé à deux minutes en tout, et une copie plus longue n'arrivait
// jamais. C'est le silence qui l'arrête, avant le premier octet comme au milieu.
func TestATransferLastsAsLongAsSomethingArrives(t *testing.T) {
	before := quiet
	quiet = 200 * time.Millisecond
	t.Cleanup(func() { quiet = before })
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		chunks := map[string]int{"/lent": 8, "/coupe": 1}[r.URL.Path]
		for index := 0; index < chunks; index++ {
			_, _ = w.Write([]byte("octets"))
			w.(http.Flusher).Flush()
			time.Sleep(60 * time.Millisecond)
		}
		if r.URL.Path != "/lent" {
			<-r.Context().Done()
		}
	}))
	t.Cleanup(server.Close)
	client, err := New(server.URL, "jeton")
	if err != nil {
		t.Fatal(err)
	}

	response, err := client.get("/lent")
	if err != nil {
		t.Fatal(err)
	}
	defer response.Body.Close()
	if data, err := io.ReadAll(response.Body); err != nil || len(data) != 8*len("octets") {
		t.Errorf("huit morceaux sur plus que le silence permis : %d octets, %v", len(data), err)
	}
	if _, err := client.get("/muet"); !errors.Is(err, errQuiet) {
		t.Errorf("un serveur qui ne répond rien : %v ; want le silence", err)
	}
	cut, err := client.get("/coupe")
	if err != nil {
		t.Fatal(err)
	}
	defer cut.Body.Close()
	if data, err := io.ReadAll(cut.Body); !errors.Is(err, errQuiet) || len(data) != len("octets") {
		t.Errorf("un serveur qui se tait en route : %d octets, %v ; want le silence", len(data), err)
	}
}
