package remote_test

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
	"time"

	"gameflex/storage/gamestatus"
	"gameflex/storage/listing"
	"gameflex/storage/remote"
)

func peerAt(fake *fakePeer, id int64) remote.Peer {
	return remote.Peer{ID: id, Link: fake.URL, Token: "bon-jeton"}
}

// LA COPIE SE PREND UNE FOIS, PUIS SUIT LA DATE (chantier 15) : on ne
// re-télécharge un ami que si son listing a avancé.
func TestUneCopieSePrendUneFoisPuisSuitLaDate(t *testing.T) {
	fake := newFakePeer(t, "bon-jeton")
	copies := &remote.Copies{Dir: t.TempDir(), Every: time.Nanosecond}
	peer := peerAt(fake, 3)

	header, err := copies.Fresh(peer)
	if err != nil {
		t.Fatalf("première copie : %v", err)
	}
	// LA COPIE DIT CE QU'ELLE EST, et ce que notre jeton nous y ouvre.
	if header.Source != listing.PeerSource || header.Name != "nas-du-salon" || len(header.Scopes) != 2 {
		t.Errorf("en-tête de la copie = %+v", header)
	}
	if served, _ := fake.counts(); served != 1 {
		t.Fatalf("listings servis = %d, attendu 1", served)
	}

	if _, err := copies.Fresh(peer); err != nil {
		t.Fatal(err)
	}
	if served, asked := fake.counts(); served != 1 || asked != 2 {
		t.Fatalf("même date : %d listings, %d dates — attendu 1 et 2", served, asked)
	}

	fake.mu.Lock()
	fake.listing = sampleListing(t0.Add(time.Hour))
	fake.listing.Roms["nes"] = append(fake.listing.Roms["nes"], listing.Item{ID: "zelda", Name: "Zelda"})
	fake.listing.Header.Sections[listing.Roms] = listing.SectionInfo{UpdatedAt: t0.Add(time.Hour), Consoles: map[string]int{"nes": 2, "ps1": 1}}
	fake.mu.Unlock()
	items, err := copies.Items(peer, listing.Roms, "nes")
	if err != nil || len(items) != 2 {
		t.Fatalf("après sa mise à jour : %+v (%v)", items, err)
	}
	if served, _ := fake.counts(); served != 2 {
		t.Fatalf("listings servis = %d, attendu 2", served)
	}

	// L'icône re-télécharge toujours.
	if _, err := copies.Refresh(peer); err != nil {
		t.Fatal(err)
	}
	if served, _ := fake.counts(); served != 3 {
		t.Fatalf("après l'icône : %d listings, attendu 3", served)
	}
}

// UNE PORTÉE ACCORDÉE CHEZ L'AMI se voit dans la copie à la question suivante,
// sans tout re-télécharger : elle ne change pas la date de son listing.
func TestUnePorteeAccordeeSeVoitSansReTelecharger(t *testing.T) {
	fake := newFakePeer(t, "bon-jeton")
	fake.mu.Lock()
	fake.listing.Header.Scopes = []string{"catalog"}
	fake.mu.Unlock()
	copies := &remote.Copies{Dir: t.TempDir(), Every: time.Nanosecond}
	peer := peerAt(fake, 3)
	if header, err := copies.Fresh(peer); err != nil || len(header.Scopes) != 1 {
		t.Fatalf("première copie : %+v (%v)", header.Scopes, err)
	}

	fake.mu.Lock()
	fake.listing.Header.Scopes = []string{"catalog", "devices"}
	fake.mu.Unlock()
	header, err := copies.Fresh(peer)
	if err != nil || len(header.Scopes) != 2 {
		t.Fatalf("après « Consoles » accordée : %+v (%v)", header.Scopes, err)
	}
	if kept, _ := copies.Header(peer); len(kept.Scopes) != 2 {
		t.Fatalf("la copie garde %v", kept.Scopes)
	}
	if served, _ := fake.counts(); served != 1 {
		t.Fatalf("listings servis = %d, attendu 1 : la portée ne re-télécharge rien", served)
	}
}

// LES TAILLES DU FLUX DE SES CONSOLES (chantier 108) se voient dans la copie à la question suivante, sans tout
// re-télécharger, comme une portée ; un serveur d'avant, qui ne les dit pas, n'en a pas.
func TestLesTaillesDuFluxSeVoientSansReTelecharger(t *testing.T) {
	fake := newFakePeer(t, "bon-jeton")
	copies := &remote.Copies{Dir: t.TempDir(), Every: time.Nanosecond}
	peer := peerAt(fake, 3)
	if header, err := copies.Fresh(peer); err != nil || header.StreamSizes != nil {
		t.Fatalf("un serveur d'avant : %v (%v)", header.StreamSizes, err)
	}

	fake.mu.Lock()
	fake.listing.Header.StreamSizes = map[string][]string{"ps1": {"360p", "540p"}}
	fake.mu.Unlock()
	header, err := copies.Fresh(peer)
	if err != nil || fmt.Sprint(header.StreamSizes["ps1"]) != "[360p 540p]" {
		t.Fatalf("après le réglage chez l'ami : %v (%v)", header.StreamSizes, err)
	}
	if kept, _ := copies.Header(peer); fmt.Sprint(kept.StreamSizes["ps1"]) != "[360p 540p]" {
		t.Fatalf("la copie garde %v", kept.StreamSizes)
	}
	if served, _ := fake.counts(); served != 1 {
		t.Fatalf("listings servis = %d, attendu 1 : les tailles ne re-téléchargent rien", served)
	}
}

// LA FICHE D'UN JEU DEMANDE MAINTENANT (Check) : une portée retirée chez l'ami
// dans la minute se voit tout de suite — là où la liste, elle, attend.
func TestCheckDemandeSansAttendreLaMinute(t *testing.T) {
	fake := newFakePeer(t, "bon-jeton")
	copies := &remote.Copies{Dir: t.TempDir()}
	peer := peerAt(fake, 3)
	if header, err := copies.Fresh(peer); err != nil || len(header.Scopes) != 2 {
		t.Fatalf("première copie : %+v (%v)", header.Scopes, err)
	}

	fake.mu.Lock()
	fake.listing.Header.Scopes = []string{"catalog"}
	fake.mu.Unlock()
	if header, _ := copies.Fresh(peer); len(header.Scopes) != 2 {
		t.Fatalf("la liste, dans la minute, ne redemande pas : %v", header.Scopes)
	}
	header, err := copies.Check(peer)
	if err != nil || len(header.Scopes) != 1 || header.Scopes[0] != "catalog" {
		t.Fatalf("la fiche voit la portée retirée : %+v (%v)", header.Scopes, err)
	}
	if served, asked := fake.counts(); served != 1 || asked != 2 {
		t.Fatalf("%d listings, %d dates — attendu 1 et 2 : la portée ne re-télécharge rien", served, asked)
	}
}

// LA QUESTION SE RETIENT LA MINUTE : dix affichages ne font pas dix
// allers-retours, et un ami éteint ne fait pas attendre chacun d'eux.
func TestLaQuestionSeRetientLaMinute(t *testing.T) {
	fake := newFakePeer(t, "bon-jeton")
	copies := &remote.Copies{Dir: t.TempDir()}
	peer := peerAt(fake, 3)

	for i := 0; i < 5; i++ {
		if _, err := copies.Fresh(peer); err != nil {
			t.Fatal(err)
		}
	}
	if served, asked := fake.counts(); served != 1 || asked != 1 {
		t.Fatalf("cinq affichages : %d listings, %d dates — attendu 1 et 1", served, asked)
	}

	silent := newFakePeer(t, "bon-jeton")
	silent.Close()
	other := peerAt(silent, 4)
	_, first := copies.Fresh(other)
	_, second := copies.Fresh(other)
	if first == nil || first.Error() != second.Error() {
		t.Fatalf("un ami éteint : %v puis %v", first, second)
	}
	if got := remote.Refusal(first); got.Status != http.StatusBadGateway {
		t.Errorf("un ami éteint se dit %d, attendu 502", got.Status)
	}
}

// LA VERSION D'UN AMI SE LIT À CHAQUE LECTURE (chantier 107, point 3c) : jumelé à la même version, il passe ensuite à une
// autre — un GameFlex mis à jour d'un côté seulement. Sa copie part, et sa ligne dit lequel des deux mettre à jour, au
// lieu d'une liste vide qui laisserait croire qu'il n'a rien ; ses fichiers et sa session se refusent de même. Revenu à
// notre version, il se relit.
func TestAPeerOfAnotherVersionIsSaidAtEveryRead(t *testing.T) {
	fake := newFakePeer(t, "bon-jeton")
	copies := &remote.Copies{Dir: t.TempDir(), Every: time.Nanosecond}
	peer := peerAt(fake, 3)
	if _, err := copies.Refresh(peer); err != nil {
		t.Fatal(err)
	}

	for _, check := range []struct {
		protocol, state string
		err             error
	}{
		{"none", "peerOutdated", remote.ErrPeerOutdated},
		{"0", "peerOutdated", remote.ErrPeerOutdated},
		{"2", "selfOutdated", remote.ErrSelfOutdated},
	} {
		fake.speaks(check.protocol)
		if _, err := copies.Check(peer); !errors.Is(err, check.err) {
			t.Fatalf("version %q : %v, attendu %v", check.protocol, err, check.err)
		}
		if state := copies.State(peer); state != check.state {
			t.Fatalf("version %q : état %q, attendu %q", check.protocol, state, check.state)
		}
		if _, kept := copies.Header(peer); kept {
			t.Fatalf("version %q : sa copie est restée", check.protocol)
		}
		client, _ := remote.New(fake.URL, "bon-jeton")
		if _, err := client.StreamRom(context.Background(), "nes", marioID, nil); !errors.Is(err, check.err) {
			t.Fatalf("version %q : son jeu = %v", check.protocol, err)
		}
		account, _ := remote.New(fake.URL, accountToken)
		if _, err := account.OpenSession(remote.Caller{Name: "Salon"}); !errors.Is(err, check.err) {
			t.Fatalf("version %q : sa session = %v", check.protocol, err)
		}
		if status, code, ok := remote.RefusalCode(wrapped(check.err)); !ok || code != check.state || status != http.StatusConflict {
			t.Fatalf("version %q : RefusalCode %d %q %v", check.protocol, status, code, ok)
		}
	}

	fake.speaks("")
	if _, err := copies.Check(peer); err != nil {
		t.Fatalf("revenu à notre version : %v", err)
	}
	if state := copies.State(peer); state != "online" {
		t.Fatalf("revenu à notre version : %q", state)
	}

	// UN 5XX SANS ANNONCE est le proxy devant un kernel arrêté : une panne, jamais « à mettre à jour » — sa copie reste.
	down := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { w.WriteHeader(http.StatusBadGateway) }))
	defer down.Close()
	stopped := remote.Peer{ID: 4, Link: down.URL, Token: "bon-jeton"}
	if _, err := copies.Check(stopped); err == nil || remote.Outdated(err) != "" {
		t.Fatalf("un kernel arrêté derrière son proxy : %v", err)
	}
	if state := copies.State(stopped); state != "offline" {
		t.Fatalf("un kernel arrêté derrière son proxy : %q", state)
	}
}

// wrapped — l'erreur telle qu'un geste la reçoit, enveloppée.
func wrapped(cause error) error { return fmt.Errorf("lecture : %w", cause) }

// UN AMI QUI REFUSE NOTRE JETON PERD SA COPIE ; un ami muet garde la sienne.
func TestUnRefusEffaceLaCopieUnSilenceLaGarde(t *testing.T) {
	fake := newFakePeer(t, "bon-jeton")
	copies := &remote.Copies{Dir: t.TempDir(), Every: time.Nanosecond}
	peer := peerAt(fake, 3)
	// SA DERNIÈRE RÉPONSE, RETENUE (chantier 100, idée 1) : rien avant la première question, puis ce qu'il a répondu.
	if state := copies.State(peer); state != "" {
		t.Fatalf("avant toute question : %q", state)
	}
	if _, err := copies.Fresh(peer); err != nil {
		t.Fatal(err)
	}
	if state := copies.State(peer); state != "online" {
		t.Fatalf("un ami qui répond : %q", state)
	}

	fake.Close()
	if _, err := copies.Fresh(peer); err == nil || errors.Is(err, remote.ErrDenied) {
		t.Fatalf("un ami éteint = %v", err)
	}
	if state := copies.State(peer); state != "offline" {
		t.Fatalf("un ami éteint : %q", state)
	}
	if _, kept := copies.Header(peer); !kept {
		t.Fatal("un ami éteint a perdu sa copie")
	}

	refusing := newFakePeer(t, "bon-jeton")
	other := peerAt(refusing, 4)
	if _, err := copies.Fresh(other); err != nil {
		t.Fatal(err)
	}
	refusing.mu.Lock()
	refusing.denied = true
	refusing.mu.Unlock()
	_, err := copies.Fresh(other)
	if !errors.Is(err, remote.ErrDenied) || remote.Refusal(err).Status != http.StatusForbidden {
		t.Fatalf("un ami qui refuse = %v", err)
	}
	if _, kept := copies.Header(other); kept {
		t.Fatal("un ami qui refuse notre jeton a gardé sa copie")
	}
	if state := copies.State(other); state != "refused" {
		t.Fatalf("un ami qui refuse : %q", state)
	}
}

// UN AMI RETENU HORS LIGNE QUI RÉPOND AILLEURS (une session ouverte chez lui) ne l'est plus, et sa copie se redemande sans
// attendre la minute ; un ami qui refuse, ou à qui l'on n'a rien demandé, garde sa réponse.
func TestAnAnswerElsewhereEndsTheOfflineState(t *testing.T) {
	fake := newFakePeer(t, "bon-jeton")
	copies := &remote.Copies{Dir: t.TempDir()}
	peer, unknown := peerAt(fake, 3), remote.Peer{ID: 9, Link: "http://203.0.113.9:10200", Token: "bon-jeton"}
	if _, err := copies.Fresh(peer); err != nil {
		t.Fatal(err)
	}
	fake.Close()
	if _, err := copies.Check(peer); err == nil {
		t.Fatal("un ami éteint a répondu")
	}
	copies.Heard(peer)
	copies.Heard(unknown)
	if state := copies.State(peer); state != "online" {
		t.Fatalf("après sa réponse : %q", state)
	}
	if state := copies.State(unknown); state != "" {
		t.Fatalf("un ami à qui l'on n'a rien demandé : %q", state)
	}
	// La minute ne retient pas l'ancienne erreur : on lui redemande, et il est toujours éteint.
	if _, err := copies.Fresh(peer); err == nil || copies.State(peer) != "offline" {
		t.Fatalf("la copie n'a pas été redemandée : %v, %q", err, copies.State(peer))
	}

	refusing := newFakePeer(t, "bon-jeton")
	other := peerAt(refusing, 4)
	refusing.mu.Lock()
	refusing.denied = true
	refusing.mu.Unlock()
	_, _ = copies.Fresh(other)
	copies.Heard(other)
	if state := copies.State(other); state != "refused" {
		t.Fatalf("un ami qui refuse : %q", state)
	}
}

// UN JEU D'UN AMI SE TROUVE PAR SON UUID dans sa copie ; un inconnu répond 404.
func TestUnJeuDUnAmiSeTrouveParSonUUID(t *testing.T) {
	fake := newFakePeer(t, "bon-jeton")
	copies := &remote.Copies{Dir: t.TempDir()}
	peer := peerAt(fake, 3)

	game, err := copies.Game(peer, "nes", marioID)
	if err != nil || game.Name != "Super Mario Bros" {
		t.Fatalf("Mario = %+v (%v)", game, err)
	}
	var refused *remote.StatusError
	if _, err := copies.Game(peer, "nes", "inconnu"); !errors.As(err, &refused) || refused.Status != http.StatusNotFound {
		t.Fatalf("un jeu inconnu = %v, attendu 404", err)
	}
	bios, err := copies.SectionAll(peer, listing.Bios)
	if err != nil || len(bios["ps1"]) != 1 {
		t.Fatalf("BIOS = %+v (%v)", bios, err)
	}
}

// UN AMI RETIRÉ EMPORTE SA COPIE — et rien d'autre : ni le listing de ce
// serveur, ni celui d'une ressource.
func TestPruneNeRetireQueLesCopiesDesAmisPartis(t *testing.T) {
	dir := t.TempDir()
	copies := &remote.Copies{Dir: dir}
	kept, gone := newFakePeer(t, "bon-jeton"), newFakePeer(t, "bon-jeton")
	for index, fake := range []*fakePeer{kept, gone} {
		if _, err := copies.Refresh(peerAt(fake, int64(index+1))); err != nil {
			t.Fatal(err)
		}
	}
	for key, source := range map[string]string{listing.SelfKey: listing.SelfSource, "partage": "webdav"} {
		if err := listing.Save(dir, key, listing.New(source, key)); err != nil {
			t.Fatal(err)
		}
	}

	// Prise à l'instant : elle reste, la liste comparée a pu être lue avant
	// l'ajout de cet ami.
	copies.Prune([]remote.Peer{peerAt(kept, 1)})
	if _, ok := copies.Header(peerAt(gone, 2)); !ok {
		t.Fatal("une copie prise à l'instant a été retirée")
	}
	old := time.Now().Add(-2 * listing.PruneGrace)
	if err := os.Chtimes(filepath.Join(dir, remote.Key(peerAt(gone, 2)), "listing.json"), old, old); err != nil {
		t.Fatal(err)
	}

	copies.Prune([]remote.Peer{peerAt(kept, 1)})

	if _, ok := copies.Header(peerAt(kept, 1)); !ok {
		t.Error("la copie d'un ami gardé a disparu")
	}
	if _, ok := copies.Header(peerAt(gone, 2)); ok {
		t.Error("la copie d'un ami retiré est restée")
	}
	for _, key := range []string{listing.SelfKey, "partage"} {
		if !listing.Scanned(dir, key) {
			t.Errorf("%s a été retiré avec les amis", key)
		}
	}
}

// LES JEUX D'UN AMI, À LA FORME DE L'ÉCRAN : console par console, la référence
// est l'UUID, un dossier le dit.
func TestRomSectionsALaFormeDeLEcran(t *testing.T) {
	sections := remote.RomSections(sampleListing(t0).Roms, nil)
	if len(sections) != 2 || sections[0].ConsoleID != "nes" || sections[0].Console == "nes" {
		t.Fatalf("sections = %+v", sections)
	}
	if mario := sections[0].Roms[0]; mario.Reference != marioID || mario.Title != "Super Mario Bros" || mario.Folder {
		t.Errorf("Mario = %+v", mario)
	}
	if ace := sections[1].Roms[0]; ace.Reference != aceID || !ace.Folder || len(ace.Files) != 2 {
		t.Errorf("Ace Combat = %+v", ace)
	}
}

// LE STATUT DES JEUX D'UN AMI (chantier 30) : celui qu'il a établi chez lui
// — ses signalements, et le statut de sa console pour les autres.
func TestRomSectionsPortentLeStatutDeLAmi(t *testing.T) {
	roms := sampleListing(t0).Roms
	roms["nes"][0].Reports = []gamestatus.Report{{Status: gamestatus.Crashes, Note: "plante au niveau 4", By: "alex", At: t0}}
	sections := remote.RomSections(roms, map[string]string{"nes": gamestatus.Playable})
	if mario := sections[0].Roms[0]; mario.Status == nil || mario.Status.Status != gamestatus.Crashes || len(mario.Status.Notes) != 1 {
		t.Fatalf("Mario = %+v", mario.Status)
	}
	if ace := sections[1].Roms[0]; ace.Status == nil || ace.Status.Status != gamestatus.Playable {
		t.Fatalf("un jeu d'une console rétro sans statut doit être jouable : %+v", ace.Status)
	}
}

// LES CORRECTIFS, À LA FORME DE L'ÉCRAN : console par console, et « aussi ici »
// quand on les a.
func TestPatchSectionsDisentCeQuiEstAussiIci(t *testing.T) {
	sections := remote.PatchSections(map[string][]listing.Item{
		"wiiu":    {{Name: "NewSuperMarioBrosU", Dir: true, Files: []string{"CrashFix"}, Size: 5}},
		"bizarre": {{Name: "x.bin", Size: 1}},
	}, func(consoleID, name string) bool { return name == "NewSuperMarioBrosU" })
	if len(sections) != 2 || sections[0].ConsoleID != "wiiu" || sections[1].ConsoleID != "bizarre" {
		t.Fatalf("sections = %+v", sections)
	}
	if pack := sections[0].Items[0]; !pack.Dir || !pack.Installed || pack.Files[0] != "CrashFix" {
		t.Fatalf("pack = %+v", pack)
	}
	for _, name := range []string{"", ".", "..", ".cache", "a/b", `a\b`} {
		if remote.PatchName(name) {
			t.Errorf("%q accepté comme nom de correctif", name)
		}
	}
	if !remote.PatchName("NewSuperMarioBrosU") {
		t.Error("un nom ordinaire refusé")
	}
}
