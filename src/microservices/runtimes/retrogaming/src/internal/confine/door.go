package confine

import (
	"errors"
	"io"
	"log/slog"
	"net"
	"net/http"
	"net/http/httputil"
	"net/url"
	"sync"
	"time"
)

// wayOut — CE QUE LA PARTIE JOINT, et rien d'autre : la passerelle, pour y pousser son image, et les routes du kernel qui parlent
// d'elle. Le portier lui prêterait sinon toute l'API du serveur, depuis l'adresse du serveur. Son secret, qui voyage avec, n'ouvre
// qu'elle (gameflex/auth.SessionSecret).
func wayOut(sessionID string, gateway, kernel *url.URL) http.Handler {
	to := func(service *url.URL) http.Handler {
		return &httputil.ReverseProxy{Rewrite: func(request *httputil.ProxyRequest) { request.SetURL(service) }}
	}
	routes := http.NewServeMux()
	routes.Handle("/internal/stream/ws", to(gateway))
	routes.Handle("/internal/sessions/"+sessionID+"/", to(kernel))

	return routes
}

// bringIn mène à la partie chaque connexion qui arrive sur son port. Tant qu'elle n'écoute pas, la connexion se ferme : celui qui l'a
// ouverte réessaie (retro_relay.go, dans le kernel).
func bringIn(outside net.Listener, game func() (net.Conn, error)) {
	for {
		caller, err := outside.Accept()
		if errors.Is(err, net.ErrClosed) {
			return
		}
		if err != nil {
			slog.Warn("connection not accepted", "at", outside.Addr().String(), "error", err)
			time.Sleep(100 * time.Millisecond)

			continue
		}
		go func() {
			answer, err := game()
			if err != nil {
				_ = caller.Close()

				return
			}
			join(caller, answer)
		}()
	}
}

// join recopie chaque côté dans l'autre, tel quel, jusqu'à ce que les deux aient fini.
func join(caller, game net.Conn) {
	var sides sync.WaitGroup
	carry := func(to, from net.Conn) {
		defer sides.Done()
		if _, err := io.Copy(to, from); err != nil {
			_, _ = to.Close(), from.Close()

			return
		}
		// Ce côté n'a plus rien à dire ; l'autre peut encore répondre.
		if half, ok := to.(interface{ CloseWrite() error }); ok {
			_ = half.CloseWrite()
		}
	}
	sides.Add(2)
	go carry(caller, game)
	go carry(game, caller)
	sides.Wait()
	_, _ = caller.Close(), game.Close()
}
