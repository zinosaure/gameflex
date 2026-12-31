// Command retrogaming runs ONE emulation session, in its own container. The
// kernel spawns that container per session (see docker.CreateAndStartRetro)
// with `retrogaming-child <sessionID>`: the process locks the game in
// (internal/confine) and holds its door; the game itself is this same binary,
// started again without rights nor network, that serves the session routes and
// exits when the game ends, which is what stops the container.
//
// It used to be a long-lived HTTP service that re-exec'd itself once per
// session, handing each child a pre-bound socket on fd 3, with a supervisor
// tracking them and a REST/WS surface on port 10210. All of that is gone: the
// kernel owns the retro API and the WS relay, the container IS the isolation.
// The word "child" survives in the argv verb and in a few identifiers because
// it is what the kernel passes.
package main

import (
	"log/slog"
	"os"

	"gameflex/retrogaming/internal/confine"
	"gameflex/retrogaming/internal/retrogaming"
)

func main() {
	slog.SetDefault(slog.New(slog.NewJSONHandler(os.Stdout, &slog.HandlerOptions{Level: slog.LevelInfo})))

	if len(os.Args) == 3 && os.Args[1] == confine.GameCommand {
		retrogaming.RunChild(os.Args[2])

		return
	}
	if len(os.Args) < 3 || os.Args[1] != "retrogaming-child" {
		slog.Error("usage: retrogaming retrogaming-child <sessionID>")
		os.Exit(2)
	}
	os.Exit(confine.Enter(os.Args[2]))
}
