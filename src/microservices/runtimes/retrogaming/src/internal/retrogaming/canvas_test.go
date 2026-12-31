package retrogaming

import (
	"math"
	"testing"

	"gameflex/consoles"
)

// #908 — LE CANEVAS ENCODÉ : le double du jeu sous la résolution choisie, sa taille sinon, la résolution choisie pour
// un jeu plus grand qu'elle (canvasFor).
func TestTheCanvasIsTheGameDoubledUnderTheChosenResolution(t *testing.T) {
	cases := []struct {
		name         string
		gameW, gameH int
		gameAspect   float64
		capW, capH   int
		wantW, wantH int
		wantAspect   float64
	}{
		// Une Super Nintendo en 4:3 : le double, et la page étire.
		{"snes 720p", 256, 224, 4.0 / 3, 1280, 720, 512, 448, 4.0 / 3},
		// Une NES sans ses lignes de bord, comme fceumm la rend.
		{"nes 540p", 256, 224, 4.0 / 3, 960, 540, 512, 448, 4.0 / 3},
		// Le plafond compte les pixels : le double d'une DS est plus haut que 720p, mais il en a moins.
		{"ds 720p", 256, 384, 2.0 / 3, 1280, 720, 512, 768, 2.0 / 3},
		// Une PlayStation en 640x480 : son double dépasse les pixels du 720p, même sous un flux 1080p ; sa taille passe.
		{"ps1 720p", 640, 480, 4.0 / 3, 1280, 720, 640, 480, 4.0 / 3},
		{"ps1 1080p", 640, 480, 4.0 / 3, 1920, 1080, 640, 480, 4.0 / 3},
		{"ctr 1080p", 640, 512, 4.0 / 3, 1920, 1080, 640, 512, 4.0 / 3},
		// Une PlayStation en 320x240 : doublée.
		{"ps1 basse 1080p", 320, 240, 4.0 / 3, 1920, 1080, 640, 480, 4.0 / 3},
		// Une PSP (480x272, comme PPSSPP la rend) : doublée sous 720p ; sous 540p, son double a quatre lignes de trop,
		// elle part à sa taille.
		{"psp 720p", 480, 272, 16.0 / 9, 1280, 720, 960, 544, 16.0 / 9},
		{"psp 540p", 480, 272, 16.0 / 9, 960, 540, 480, 272, 16.0 / 9},
		// Une GameCube rendue à 2x en interne, plus grande que 720p : la résolution choisie, pixels carrés.
		{"gc 720p", 1280, 1056, 4.0 / 3, 1280, 720, 1280, 720, 0},
		// Une taille impaire : une ligne de plus, libx264 refuse l'impair.
		{"impair 540p", 640, 447, 4.0 / 3, 960, 540, 640, 448, 4.0 / 3},
		// Des proportions que le cœur n'a pas dites : celles des pixels du jeu.
		{"sans proportions", 160, 144, 0, 1280, 720, 320, 288, 160.0 / 144},
		// Sans résolution choisie : le double.
		{"sans choix", 256, 224, 4.0 / 3, 0, 0, 512, 448, 4.0 / 3},
		// Une image minuscule ne dit pas la taille du jeu.
		{"minuscule", 1, 1, 1, 1280, 720, 1280, 720, 0},
		{"minuscule sans choix", 1, 1, 1, 0, 0, 1280, 720, 0},
	}
	for _, c := range cases {
		w, h, aspect := canvasFor(c.gameW, c.gameH, c.gameAspect, c.capW, c.capH)
		if w != c.wantW || h != c.wantH || math.Abs(aspect-c.wantAspect) > 1e-9 {
			t.Errorf("%s : %dx%d à %.4f, attendu %dx%d à %.4f", c.name, w, h, aspect, c.wantW, c.wantH, c.wantAspect)
		}
	}
}

// Une image aux proportions du jeu remplit le canevas ; une autre s'y range à ses proportions ; sur un canevas aux
// pixels carrés, rien ne change (canvasAspect).
func TestAFrameKeepsItsProportionsOnTheShownCanvas(t *testing.T) {
	// Les proportions du jeu : celles du canevas lui-même, que FitBGRA remplit.
	if got := canvasAspect(4.0/3, 512, 448, 4.0/3); math.Abs(got-512.0/448) > 1e-9 {
		t.Errorf("même proportions : %.4f, attendu %.4f", got, 512.0/448)
	}
	// Une scène en 16:9 sur un canevas montré en 4:3 : plus large que lui d'autant.
	if got, want := canvasAspect(16.0/9, 640, 480, 4.0/3), 16.0/9*(640.0/480)/(4.0/3); math.Abs(got-want) > 1e-9 {
		t.Errorf("16:9 sur 4:3 : %.4f, attendu %.4f", got, want)
	}
	// Pixels carrés (la résolution choisie) : les proportions de l'image, comme avant.
	if got := canvasAspect(4.0/3, 1280, 720, 0); got != 4.0/3 {
		t.Errorf("pixels carrés : %.4f, attendu %.4f", got, 4.0/3)
	}
	// Des proportions inconnues : l'image remplit le canevas.
	if got := canvasAspect(0, 512, 448, 4.0/3); math.Abs(got-512.0/448) > 1e-9 {
		t.Errorf("proportions inconnues : %.4f, attendu %.4f", got, 512.0/448)
	}
}

// Les pixels du flux par pixel du jeu (gameScale) : ce que la page lit pour tracer les lignes du jeu (#929).
func TestTheStreamSaysHowManyOfItsPixelsMakeAGamePixel(t *testing.T) {
	cases := []struct {
		name           string
		canvasH, gameH int
		shown          float64
		want           int
	}{
		{"snes doublée", 448, 224, 4.0 / 3, 2},
		{"ps1 à sa taille", 480, 480, 4.0 / 3, 1},
		{"taille impaire", 448, 447, 4.0 / 3, 1},
		{"le plafond", 720, 1056, 0, 0},
		{"jeu inconnu", 448, 0, 4.0 / 3, 0},
	}
	for _, c := range cases {
		if got := gameScale(c.canvasH, c.gameH, c.shown); got != c.want {
			t.Errorf("%s : %d, attendu %d", c.name, got, c.want)
		}
	}
}

// « RÉSOLUTION DE LA CONSOLE » EN PLEINE PARTIE (chantier 108) : le plafond se retire, et le canevas suit le jeu ; une
// taille inconnue ne change rien.
func TestTheConsoleResolutionLiftsTheCeiling(t *testing.T) {
	session := &emulationSession{capW: 1280, capH: 720}
	session.handleResolution("480p")
	if session.capW != 1280 || session.capH != 720 {
		t.Fatalf("une taille inconnue a changé le plafond : %dx%d", session.capW, session.capH)
	}
	session.handleResolution(consoles.ConsoleResolution)
	if session.capW != 0 || session.capH != 0 {
		t.Fatalf("la taille de la console garde un plafond : %dx%d", session.capW, session.capH)
	}
	if w, h, _ := canvasFor(256, 224, 0, session.capW, session.capH); w != 512 || h != 448 {
		t.Errorf("le canevas sans plafond = %dx%d ; attendu 512x448", w, h)
	}
	session.handleResolution("360p")
	if session.capW != 640 || session.capH != 360 {
		t.Errorf("le 360p : %dx%d", session.capW, session.capH)
	}
}
