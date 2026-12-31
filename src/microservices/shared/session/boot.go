package session

// LE CHILD DIT LUI-MÊME QU'IL EST PRÊT (#751) — le kernel ne sonde plus son `/status` pour le savoir.
//
// Le kernel lançait un conteneur, puis lui redemandait `/status` toutes les secondes, jusqu'à quatre-vingt-dix,
// pour savoir quand il répondait, et, sur streamex, où en était le déballage d'un jeu (`#262`). C'est un sondage, et
// la règle du porteur n'en admet aucun (« Tous les sondages se font par websocket. Pas d'exception », 2026-11-16 ;
// CODE_CONVENTIONS.md, « Pas de sondage »). Celui qui sait qu'il est prêt, c'est le child : il le dit, une fois, quand
// son port écoute. Le déballage de streamex est rapporté de la même façon, à chaque relevé de son avancée.
//
// La route est `POST <kernel>/internal/sessions/<id>/boot`, sous le secret de la partie, comme le miroir.

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net"
	"net/http"
	"strings"
	"time"
)

// Boot — ce que le child dit de son démarrage : « booting » avec l'avancée d'un déballage, ou « ready ».
type Boot struct {
	State     string         `json:"state"`
	Unpacking *BootUnpacking `json:"unpacking,omitempty"`
}

// BootUnpacking — un déballage en cours : octets écrits sur ce que pèse l'archive.
type BootUnpacking struct {
	Done  int64 `json:"done"`
	Total int64 `json:"total"`
}

// BootReady — le child écoute : le kernel peut lui parler.
var BootReady = Boot{State: "ready"}

// kernelClient — de quoi parler au kernel : le client, et l'adresse où ses routes commencent. « unix:<prise> » passe par une prise du
// conteneur : une partie rétro est enfermée, sans réseau, et c'est son portier qui la relie au kernel (retrogaming/internal/confine).
func kernelClient(kernelURL string, timeout time.Duration) (client *http.Client, address string) {
	client = &http.Client{Timeout: timeout}
	socket, found := strings.CutPrefix(kernelURL, "unix:")
	if !found {
		return client, strings.TrimSuffix(kernelURL, "/")
	}
	client.Transport = &http.Transport{
		DisableKeepAlives: true,
		DialContext: func(ctx context.Context, _, _ string) (net.Conn, error) {
			return (&net.Dialer{}).DialContext(ctx, "unix", socket)
		},
	}

	return client, "http://kernel"
}

// ReportBoot pousse un état de démarrage au kernel. Sans adresse ni secret, rien ne part — une erreur le dit.
func ReportBoot(kernelURL, secret, sessionID string, boot Boot) error {
	if kernelURL == "" || secret == "" || sessionID == "" {
		return fmt.Errorf("boot report: no kernel url, secret or session id")
	}
	body, err := json.Marshal(boot)
	if err != nil {
		return err
	}
	client, address := kernelClient(kernelURL, 5*time.Second)
	request, err := http.NewRequest(http.MethodPost, address+"/internal/sessions/"+sessionID+"/boot", bytes.NewReader(body))
	if err != nil {
		return err
	}
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("X-Internal-Secret", secret)

	response, err := client.Do(request)
	if err != nil {
		return err
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		return fmt.Errorf("boot report: kernel answered %s", response.Status)
	}

	return nil
}

// AnnounceReady pousse BootReady, et le redit au plus trois fois si l'envoi échoue : perdu, il laisserait le lancement
// attendre jusqu'à son échéance un child qui écoute déjà. Un refus du kernel (secret faux) ne se redit pas.
func AnnounceReady(kernelURL, secret, sessionID string) error {
	err := ReportBoot(kernelURL, secret, sessionID, BootReady)
	for _, wait := range []time.Duration{500 * time.Millisecond, time.Second, 2 * time.Second} {
		if err == nil || strings.Contains(err.Error(), "kernel answered") {
			break
		}
		time.Sleep(wait)
		err = ReportBoot(kernelURL, secret, sessionID, BootReady)
	}

	return err
}
