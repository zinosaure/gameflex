package nightly

import (
	"context"
	"log/slog"
)

// Core — un émulateur d'ici, et ses fichiers : un sur un appareil ; sur un serveur, sa version et celle des téléphones, qui se mettent à jour ensemble.
type Core struct {
	ConsoleID, Name string
	Files           []File
}

// File — un fichier d'un émulateur, l'adresse de sa source officielle, et comment son hôte le remplace par la dernière version.
type File struct {
	Path, Source string
	Replace      func(ctx context.Context) error
}

// State — ce que la page dit d'un émulateur : `latest`, la date d'une version plus récente que celle d'ici, `previous`, celle de la version d'avant ;
// vides, il n'y en a pas.
type State struct {
	ConsoleID string `json:"consoleId"`
	Core      string `json:"core"`
	Latest    string `json:"latest"`
	Previous  string `json:"previous"`
}

// States — où en est chacun ; `reached` faux : la source officielle ne répond pas, et ce qu'elle a ne se sait pas.
func States(ctx context.Context, cores []Core) (states []State, reached bool) {
	states, reached = []State{}, true
	for _, core := range cores {
		state := State{ConsoleID: core.ConsoleID, Core: core.Name}
		for _, file := range core.Files {
			state.Previous = max(state.Previous, Previous(file.Path))
			if !reached {
				continue
			}
			latest, err := newer(ctx, file)
			if err != nil {
				slog.Warn("émulateurs rétro : la source officielle ne répond pas", "error", err)
				reached = false

				continue
			}
			state.Latest = max(state.Latest, latest)
		}
		if !reached {
			state.Latest = ""
		}
		states = append(states, state)
	}

	return states, reached
}

// newer — la date de ce que la source a, quand c'est plus récent que ce fichier ; vide sinon.
func newer(ctx context.Context, file File) (string, error) {
	latest, err := Latest(ctx, file.Source)
	if err != nil || latest <= Version(file.Path) {
		return "", err
	}

	return latest, nil
}

// Update — cet émulateur, dans la dernière version de sa source ; celle d'ici devient la version d'avant. `updated` faux : il l'avait déjà. Une erreur
// laisse chaque fichier tel qu'il était.
func Update(ctx context.Context, core Core) (updated bool, err error) {
	for _, file := range core.Files {
		latest, err := newer(ctx, file)
		if err != nil {
			return updated, err
		}
		if latest == "" {
			continue
		}
		keep, drop, err := Hold(file.Path)
		if err != nil {
			return updated, err
		}
		if err := file.Replace(ctx); err != nil {
			drop()

			return updated, err
		}
		if err := keep(); err != nil {
			slog.Warn("émulateur mis à jour sans garder la version d'avant", "core", core.Name, "error", err)
		}
		updated = true
	}

	return updated, nil
}

// Failure — un émulateur qui n'a pas pu se mettre à jour, et pourquoi.
type Failure struct {
	Core Core
	Err  error
}

// UpdateAll — chacun à son tour ; un échec n'arrête pas les suivants, une annulation, si. `step` : avant chacun, combien sont passés.
func UpdateAll(ctx context.Context, cores []Core, step func(done int)) (updated []Core, failures []Failure) {
	for index, core := range cores {
		step(index)
		changed, err := Update(ctx, core)
		switch {
		case ctx.Err() != nil:
			return updated, append(failures, Failure{core, ctx.Err()})
		case err != nil:
			slog.Warn("émulateur pas mis à jour", "console", core.ConsoleID, "core", core.Name, "error", err)
			failures = append(failures, Failure{core, err})
		case changed:
			updated = append(updated, core)
		}
	}

	return updated, failures
}

// RestoreCore — la version d'avant de chacun de ses fichiers qui en a une ; ErrNoPrevious quand aucun n'en a.
func RestoreCore(core Core) error {
	err := ErrNoPrevious
	for _, file := range core.Files {
		if Previous(file.Path) == "" {
			continue
		}
		if err = Restore(file.Path); err != nil {
			return err
		}
	}

	return err
}
