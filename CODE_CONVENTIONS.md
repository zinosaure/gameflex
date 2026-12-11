# Code conventions

These rules apply to every change in this repository, whoever writes it: a person or an AI agent. Most of them exist
because the opposite already caused a real bug here. [CONTRIBUTING.md](CONTRIBUTING.md) says how a pull request
travels; this file says what the code in it should look like.

## Contents

- [How to approach a change](#how-to-approach-a-change)
- [General: every language](#general-every-language)
- [Naming: English everywhere](#naming-english-everywhere)
- [Indentation: 4 columns, tabs or spaces](#indentation-4-columns-tabs-or-spaces)
- [Comments](#comments)
- [Web interface (edge)](#web-interface-edge)
- [Interface texts and translations](#interface-texts-and-translations)
- [API routes: `/api/v1/<domain>`](#api-routes-apiv1domain)
- [No polling: WebSocket or WebRTC](#no-polling-websocket-or-webrtc)
- [One channel per kernel](#one-channel-per-kernel)
- [Backend: validate again on the server](#backend-validate-again-on-the-server)
- [Go](#go)
- [Name intentions with verbs, not booleans](#name-intentions-with-verbs-not-booleans)
- [Secrets](#secrets)
- [Docker images and session containers](#docker-images-and-session-containers)
- [Commits and the changelog](#commits-and-the-changelog)

---

## How to approach a change

- **Read the code around the feature first.** Find where the logic already lives, and extend it rather than writing
  a second version next to it.
- **Follow the patterns already used**, even where you would have chosen differently. Past decisions are
  constraints: if one looks wrong, say so in an issue, but do not undo it in a pull request about something else.
- **Touch as few files as you can.** No new architecture, no new UI pattern, no change to the design system, no new
  abstraction "for later" without discussing it in an issue first.
- **Priorities, in this order:** consistency with the existing code, simplicity, readability, and performance only
  where it is needed.
- **Check it in real conditions.** Build the image you changed, run the tests of the Go module you touched, and try
  the change in the running interface, error cases included. Code that only compiles is not done. CONTRIBUTING.md has
  the commands.

## General: every language

- **Long, explicit names everywhere** (`userProfile`, not `usrProf`), local variables and Go receivers included. No
  abbreviations.
- **Always braces** on `if`, `else`, `for` and `while`, even around a single line.
- Compact code: no temporary variable that only renames an expression.
- **Blank lines:** one before each control keyword (`if`, `for`, `while`, `return`, `try`, `func`, `function`,
  `class`…), except when it is the first statement of its block. None before a declaration (`const`, `let`, `var`,
  `import`). Declarations go together at the top of a block, then a blank line before the first control statement.

```javascript
const first = ...;
const second = ...;

if (...) {
    let index = ...;

    for (...) {
        if (...) {
            return first;
        }
    }
}

return ...;
```

## Naming: English everywhere

Files, folders, components, functions, variables, route names and translation keys are **in English**, even though
the interface is also in French. French lives only in the translation file (`fr.json`) and, here and there, in
comments.

Go modules are written without a hyphen (`mobilekernel`, `gatewaystreams`). A few names keep a hyphen on purpose
because they are shared with closed components: the `gameflex-gateway-webrtc` container, the
`/api/v1/gateway-webrtc` route domain and `use-gateway-webrtc-connection.js`. Do not "fix" them.

When you rename a component, change the file, its exported function and every import of it in the same commit.

## Indentation: 4 columns, tabs or spaces

**One level is 4 columns,** with tabs or with spaces, **never both in the same file.** Keep what the file already
uses; do not convert a file you are not otherwise changing.

| | |
|---|---|
| Go | tabs, set by `gofmt` |
| JavaScript and JSX | 4 spaces (or tabs, when the file already uses them) |
| `src/microservices/edge/src/app/skeleton/` | a React framework taken from another project: do not change it |

Converting JavaScript has one real trap: inside a multi-line template literal (backticks) the indentation is part of
the string. Leave those alone.

## Comments

Comments explain **why**, not what: the constraint that dictated the choice, not a paraphrase of the next line. Much
of the existing code is commented in French. Write yours in English, and do not translate or reformat existing
comments: a mass rewrite buries the history for no gain.

## Web interface (edge)

The interface is **edge**, in `src/microservices/edge/src/app/`: React with functional components and hooks, Bootstrap,
and the Skeleton framework (`skeleton/`). Its building blocks are defined **once** and every page is made of them:

| Folder | What is there |
|---|---|
| `bricks/` | one building block per file: groups and rows (`Rows`, `NavRow`, `InfoRow`, `SwitchRow`…), `Listing`, `PageHeader`, `EmptyRow`, `Pill`, `GuideSection`… Their shared rules are in `bricks/README.md` |
| `ui/Forms.jsx` | form fields (Skeleton's `Form` and `Ruleset`), `FormButton`, `FormButtons`, `NewPassword` |
| `libs/ui.js` | the button colours and their places (`BUTTON_SETS`, `useButton()`, `choiceButton`) |
| `libs/links.js` | the guides of `docs/` that the pages link to (`GUIDES`) |
| `libs/kernel-channel.js` | the WebSocket to a kernel |

**Consistency is the base rule.** A difference between two pages is defined once, in the building block, never page
by page: otherwise the next page forgets it. Before writing anything generic, look in `bricks/`, `ui/` and Skeleton,
and copy the closest existing page rather than designing a new one.

### Layout

- **No tiles: sections and their rows, everywhere.** An action or a setting is a row of a section (`NavRow`,
  `SwitchRow`), never a tile: in the Settings, a game's settings panel, the game menu, the apps' home screen (in the
  Android app, `Bricks.Row` and `Bricks.Switch`) and a choice dialog (`useConfirm` with `choice`).
- **The Settings pages are routes, one file each,** never side panels. `SidePanel` is only for what sits on top of a
  screen: the game menu, a game's settings, a list's filters.
- **A Settings page is found by the search.** Its route in `SETTINGS_ROUTES` (`globals/routes.js`) carries `title`, the
  key of the title the page shows; `search: false` is for a page whose title comes from what it shows (a game). The
  chips suggested under the field are three keywords, the name of a section (`SUGGESTED_KEYWORDS`,
  `settings/Search.jsx`), and only those that find a page the account can open. A page reserved to a right or a capability says so in its route (`capability`): the search
  only offers it to whoever can open it. Outside a release build, `SettingsPage` warns in the console about a page
  missing from the index, or whose title no longer matches it.
- **The order of a page:** its lists first, then its other sections, then *More*, then *Danger*, then *Good to know*
  and *Guide*, always last. A page opens other pages through rows of *More*, never through tabs.
- **One form with a button per page.** A page shows at most one `FormButton` at a time, or a single `FormButtons`
  pair. Two forms with a button become two child pages, opened by rows of *More* (of *Danger* for one that destroys
  something). A section that saves on change has no button and does not count; neither do forms that replace each
  other (one step, then the next), the two actions of a notification, nor the game menu's panels, open one at a time.
- **No form next to a list.** A page that shows a list has no field to add an entry to it. Adding has its own page
  (one more panel in the game menu), opened by an "Add …" row of *More*; it closes once the entry is added, with the
  focus on the new entry. When the list's page opens, the focus is on a row, never on a field.
- **A list** is a `Listing`, in the settings as in a game menu panel, and it always comes first on its page, before
  *More*, even with hundreds of rows: the pagination keeps the add row within reach of a controller. Its search box,
  then its rows and their pagination. The search and the filter button only show beyond one page of items; the search
  says how many entries there are, so no row repeats that number. Its filters go in a side panel behind the button
  next to the search. Every list read asynchronously is paginated.
- **No icons in a listing.** Only game covers. What a row has to say goes in its subtitle, as short facts joined by
  " • ", coloured by their state with `Pill` (green for a good state, red for a bad one).
- **An empty list keeps its box:** `EmptyRow` (or `EmptyState`), a greyed row that says "No …".
- **The right edge of a row says what it does** (`NavRow`, `opens`): a chevron opens a page, "?" asks a confirmation,
  "i" informs, an arrow leaves for another tab, a downward arrow downloads a file to this device, nothing for an
  action in place.
- **A row's title and description never change.** `label` and `help` say what the row sets, whatever its value. What
  depends on the value or the state (what the chosen option does, why the row is disabled) is a paragraph under the
  control: `note` on `SwitchRow`, `SelectRow` and `StackRow`, the third item of a `ChoiceRow` option
  (`[value, label, note]`), drawn by `RowNote`. Never `help={x ? … : …}`. A section whose settings do not apply to the
  current choice stays on screen, greyed out and inert (`Section disabled`).
- **Every section has a description under its title:** `help` on `Section`, `SaveSection` and `TextSection`, and on
  every filter group (`switchGroup`). One sentence that says what the section gathers, the same whatever the state.
  "More" and "Details" get their own, specific to the page. Outside a release build, `Section` logs a missing one in the
  console (`[section] sans description`).
- **A piece of information is a row** (`InfoRow`): its label, then its value under it, then its help. No Bootstrap
  `alert` anywhere; an error is a muted line (`Note`).
- **A switch row is a column:** its title, the switch below it, aligned with the title, then its description and its
  note (`SwitchRow`), close together. The switch is never pushed to the right edge. It is drawn as a pill, the same as
  the badges of a game's page: green with its "on" text, red with its "off" text, no sliding knob (`launcher.css`, once
  for every switch). Its switch icon (`bi-toggle-on` or `bi-toggle-off`, following its state) sits inside the pill,
  left of its text; the pill has the padding of `py-1 px-2`.
- **A group of controls is a form:** no separator lines between its rows, and a switch never has an icon on its left
  (only the switch icon inside its pill). The rows of
  a `Listing` are not a form: a list keeps its lines, even when its rows are switches. Only groups
  of links and of information have lines.
- **A form's button is `FormButton`.** At rest (nothing changed, disabled, invalid or pending) it is greyed and shows
  "•••". "Nothing changed" is a boolean comparison passed as `isReplaced`, never a `Ruleset` error: an unchanged value
  is not invalid. Its answer appears in its section (see below), not as a toast.
- **A form's button has its own section, after the sections of its fields:** `ButtonSection`, inside the same `<Form>`.
  As an exception, it has no title and no description: an `mt-3` space separates it from the section before, then
  comes the button's state, then the line and the button (or a `FormButtons` pair). A form that saves gives its state with
  `saveState(t, { changed, broken, pending })`: nothing changed, changes to save, a field to fix, sending. An action
  that saves nothing has its own state: "Nothing measured yet", then "Measured at 14:32: 54 ms, 14.14 Mbps". This holds
  everywhere: the settings, the sign-in screens, the game menu.
- **The button's answer takes the place of its state:** `bi-check-circle-fill` for a success, `bi-x-circle-fill` for a
  failure, `bi-exclamation-triangle-fill` for a warning, `bi-info-circle-fill` for information, the icon larger than
  the text (`fs-4`) at the top left, the text on its right, the whole text in the answer's colour: success, danger,
  warning, info. An answer with several things to say lists them as bullets under its text:
  `reply.success(text, [item, item])` (`useFormReply(values)`, its `view` passed as the `reply` property of
  `ButtonSection`). The state has its icon too, `bi-info-circle-fill` in the state's grey, so the section keeps its
  shape before and after the answer.
  It clears at the next change of a field. Skeleton's dialog stays only for a double confirmation.
- **What has no button to answer under answers with a toast in its colour** (`toast(text, tone)`): a row that acts, a
  "Danger" action, the success of a form that leaves its page. Such a form's failure still appears under its button:
  a refusal never leaves the page. No answer opens a dialog.
- **A setting with a predefined state saves on change, without a button:** a switch, a select, a slider or a segmented
  choice is sent on its own 600 ms after the last change (`useAutoSave`, `SaveSection`), with no confirmation. A toast
  says it was saved; if it was refused, the field goes back to the saved value and the toast says why. Nothing is
  greyed while it is sent, so the controller focus stays. Only a typed field (`input`, `textarea`) needs the form's
  button. The button also stays for what creates something, for an action, for a set that makes a single entry, and
  for the controller layout editor.
- **Two buttons sit side by side, never one above the other:** `FormButtons`, split 25/75, 50/50 or 75/25.
- **A button has a text or an icon, never both.** A field's button (copy, search, detect) sits under the field, full
  width, with its text (`FieldButton`, placed by `StackRow`), never an icon next to the field. One exception: a list's
  filter button stays attached to its search (the input group of `Listing`). A field of a form that
  has a save button has no clear button: it is emptied and saved with the others. An action that belongs to no group is a row, not a button: in
  *Danger* if it destroys something, otherwise in *More*. Every confirmation is Skeleton's dialog (`useConfirm`).
- **A page that explains something links to its guide** in `docs/` (`GuideSection`).

### Colours

- **Buttons are filled, and a button never picks its own colour:** it reads its kind and its place (`useButton()`).
  In Settings, primary validates and danger is for what is destructive or disabled; on the other screens, success is
  for the main action and the icon buttons (kind `round`). An icon-only button is a square with the radius of every
  button, never a circle. Everything rounded shares one radius, 10 px (`$gf-radius`): buttons, fields, sections,
  dialogs, toasts and badges; a new rounded element reads `--gf-radius` or Bootstrap's radius, never a number of its
  own. Only true circles stay circles (avatars, status dots, the switch thumb, the round keys of the on-screen
  controller). A segmented choice is primary when checked, outline-primary otherwise.
- **No `light`, `outline-light`, `text-white` or `bg-black`:** they ignore the theme and give white on white. The
  exceptions are what is drawn over a game's video, whose background is always black, the launcher's toast and the
  game page's neutral notices (`bg-white text-dark`): their two colours are fixed together, so they are never white on
  white.
- **A toast's colour says what it announces:** `toast(text, tone)`, with `success` for something done, `danger` for a
  refusal or a failure, `warning` for a warning and `info` for information (a wait, a cancellation); without a tone it
  stays white. The game page's notices use the same table (`toastTone` in `libs/ui.js`). A new call to the toast picks
  its tone.
- **No custom CSS** for what Bootstrap already does, and no design change that nobody asked for.

### JavaScript and React

- **`import React` in every file that contains JSX.** The project uses the classic JSX transform: webpack compiles a
  file without it, and the page crashes only when that JSX runs.
- Each file in the same order: imports, then logic, then JSX.
- **No line beyond 200 columns.** Beyond it, a component's properties go one per line (and likewise an object's keys,
  parameters, arguments and import names), indented 4 more than the line. Comments wrap around 120 columns.
- **The height of the screen is `var(--gameflex-visible-height)`, never `100vh`:** a controller clipped to a phone can
  hide half of the screen, and `vh` would run under it.
- **Valid HTML:** a `<button>` never contains another one. A clickable row that holds an action is a `div` with
  `role="button"`, `tabIndex` and a key handler.
- Errors: `try`/`catch`, and a feedback from Skeleton.
- **Run eslint before each commit that touches edge.** It runs in a throwaway Node container, nothing to install:

  ```bash
  tools/audit/eslint.sh                  # exits 1 on an error; warnings are read one by one
  tools/audit/eslint.sh settings/        # only some files or folders, relative to the app folder
  ```

- Interface tests use Playwright, not Jest.

## Interface texts and translations

- **No visible string written in the JSX.** Every text goes through `t("…")`, and every key exists in **both**
  `locales/en.json` and `locales/fr.json`: a missing key shows as the raw key on screen.
- **Plurals** use i18next's `_one` and `_other` forms (`t("key", { count })`), never an "s" added by hand.
- **Keys are identifiers,** in English. Remove the keys a change no longer uses in the same commit.
- **Check the keys** with the audit, which also flags texts that break the rules below:

  ```bash
  docker run --rm -i -v "$PWD/src/microservices/edge/src/app:/app:ro" -w /app node:20 \
      node - < tools/audit/i18n.js
  ```

**Writing a text.** The texts are for anyone who installs GameFlex at home.

1. **A help text is one sentence that says what the page, the section or the setting allows.** A second sentence
   only for a consequence to know before acting (a loss, a cost, data leaving the server). At most 160 characters,
   60 for the subtitle of a row.
2. **No tour of the screen and no "the administrator does…".** When the reader's only move is to ask someone, say it
   in the imperative ("ask an administrator to turn it on").
3. **No particular case, no example from one setup.** The general rule, in one sentence.
4. **Details go in the documentation** (`docs/`, in English), which the page's *Guide* section links to.
5. **The user's words, one name per thing.** No internal names (kernel, listing, compose, streamex…).
6. **French uses "vous" and the imperative; English is short and direct, verb first, without "please".** Both say
   the same thing, nothing more or less.
7. **Titles are short nouns without an article** (one to three words). A row or button label is a noun or a verb.
8. **An error says what happened, then what the reader can do,** in two sentences at most. Never the server's raw
   English: each refusal carries a code (`writeErrorCode` in the kernel, `respondErrorCode` in the account service),
   translated once in edge (`libs/api.js`). A new code adds its translations in the same commit.
9. **A "Settings › …" pointer only when the reader must go there to act,** one per text, with the current names.
10. **An empty list says "No …",** in a few words; the way to add one is right below.

## API routes: `/api/v1/<domain>`

Every route a browser calls is under **`/api/v1/<domain>/…`**, and **a domain belongs to one service.** Edge routes on
that single segment, with one table read by the development server and the production front end:
`src/microservices/edge/src/api-domains.json`.

- **A new route** goes in an existing domain of the same service. A domain owned by another service is not shared:
  name a new one, and add it to the table.
- **The same path everywhere:** a relay passes the path as it is, and a route the phone serves has the same path as
  the server's.
- **Service to service** is under `/internal/…`, never under `/api`, never relayed by edge.
- **Write `/api/v1/` in full** in every path (`` `/api/v1/${platform}/…` ``), never an `/api` kept in a variable and
  completed later: the next rename searches for `/api/v1/` and would miss it.

## No polling: WebSocket or WebRTC

**Nothing asks for a state again and again: not a page, not a service, not the kernel, not the phone.** What changes
is **pushed**, over a WebSocket (or the WebRTC data channel), from the place where it changes.

- A state that changes on demand (sessions, presence, a launch): the service publishes each change, and each
  subscriber gets a fresh snapshot.
- A continuous measure (the performance panel): pushed at the rate the subscriber asks for, bounded by the server,
  only while someone is subscribed.
- A request that waits for a state waits for the event on the server side, with a bound, instead of a refusal that
  the client repeats.
- The kernel does not poll its containers: a session says it is ready, and Docker's events say which one exits.
- A browser cannot sign a WebSocket handshake: the token travels as `?token=` and the handler checks it.

These are not polling: a displayed clock or an animation, the ping that keeps a socket alive, a bounded reconnection
delay after a cut, Docker's `HEALTHCHECK`, and reading local browser state (`getStats()`).

## One channel per kernel

A page opens **one** WebSocket to each kernel it talks to: `/api/v1/facade/ws`. The message's **type** says who it is
for. The server and the phone speak the same protocol by construction: the mechanics live in the shared package
`src/microservices/shared/facade`, and each kernel only plugs in its topics and commands.

```
page → kernel   {type, id?, data?}
kernel → page   {type, id?, topic?, status?, launchId?, data?}
```

- **A subscription:** `subscribe {topic}` and `unsubscribe {topic}`. The kernel pushes what it knows at once, then
  each change. A page that reconnects subscribes again and starts from a snapshot: nothing is replayed.
- **A command:** `{type, id, data}`, answered by a `reply` with the same `id`, the HTTP status and the body the HTTP
  handler would have given. The channel reimplements nothing: it calls the same handler, behind the same
  authentication (`facade.Call`).
- **On the page:** `libs/kernel-channel.js`, one connection per origin and token, shared. The address and the token
  are passed in, never read from a global state.
- **What does not go through it:** what is decided inside a game session (joining, asking for the controller) goes to
  the session's own channel; game input and video go through WebRTC; files, administration and sign-in stay HTTP.
- **A closing says why:** `facade.Close(code, …)`. On a 1008 (session ended) the page checks its token, and signs out
  only on a 401 to the current token.

## Backend: validate again on the server

- **Every rule a form checks is checked again by the server.** The form is not the only way to reach a route.
- **Every path built from a request** goes through a helper that refuses to leave its root (`safeJoin` and its kin),
  never a bare `filepath.Join`.
- **Authenticate before you authorize.** A role (owner, player, spectator) comes from a token verified by the
  server, **never** from a field the client declares nor from a URL parameter.
- **Every refusal carries an error code** (see rule 8 of the texts above), so that the page can explain it.

## Go

- `gofmt`, `goimports` and `go vet` before every commit.
- **Long, explicit names, receivers and local variables included.** This departs from Go habits on purpose. Short
  receivers already in the code are renamed when a change touches them, never in a mass rename.
- Errors are values, wrapped with `fmt.Errorf("…: %w", err)`. No `panic` in a normal flow.
- Logs: structured `slog`, with `session_id` as soon as it is known.
- Concurrency: one mutex per session, never a lock held during blocking I/O, one goroutine per timer.
- A service: `cmd/<service>/main.go` and `internal/{config,api,<domain>}`; environment variables prefixed with
  `GAMEFLEX_`; a health check.
- Multi-word package folders in **snake_case** (`retro_files`, `ice_servers`).
- HTTP: the standard `net/http` (Go 1.22 routing), or chi where the code already uses it; one error envelope, plural
  resources, standard status codes.
- **Run `go test` on the package you changed** before committing a change of behaviour: a changed rule often breaks a
  test that encoded the old one.
- **Prove code is dead before removing it:** `deadcode ./cmd/<service>/` from the module says what no production path
  reaches. A text search does not.

## Name intentions with verbs, not booleans

When two callers give different meanings to the same parameter, they are not two calls of one function: they are two
functions. A positional boolean that crosses a platform boundary is a trap. For example, leaving a game session is
three functions without a parameter:

| Verb | Meaning |
|---|---|
| `disconnect()` | I leave; the session goes on for the others |
| `terminate()` | I end the session |
| `saveOnQuit()` | the save made when leaving (retro sessions only; `null` elsewhere) |

The old `disconnect(bool)` meant "save the progress" on one platform and "explicit exit" on the other: leaving with
"save" checked ended a PlayStation session.

## Secrets

- **Never print, log or commit the value of a secret,** not even while debugging.
- **No default secret** written into an image, a compose file or the code.
- **An empty secret refuses; it never opens.** `subtle.ConstantTimeCompare("", "")` is 1: comparing a missing header
  with a missing variable lets everyone in. Test `secret == ""` first and refuse. Compare secrets with
  `auth.SameSecret` (constant time, refuses an empty expected secret).
- **No secret of the installation inside a game container:** it runs an emulator, which is code we do not control. A
  game session gets the public key (`GAMEFLEX_JWT_PUBLIC_KEY`) and a secret of its own (`auth.SessionSecret`), which
  opens only its own `/internal/sessions/{id}/…` routes.
- **Never include games, BIOS files, firmware or keys** in a commit.

## Docker images and session containers

- **One Dockerfile, two targets.** The `release` stage (the binary alone, on `debian:bookworm-slim`) comes before the
  development stage, which stays last and is therefore the default.
- **No `go mod tidy` in a release stage:** `GOFLAGS=-mod=readonly`. `go.sum` is committed; an incomplete one must
  break the build, not be repaired silently.
- **One `Dockerfile.dockerignore` per Dockerfile,** letting in only what its `COPY` lines read.
- **A closed service takes its binary as an argument** (`ARG GATEWAY_BIN`, then `FROM ${GATEWAY_BIN} AS bin`): this
  repository builds it from the published image of the same version (`docker-compose.build.yml`).
- **Game session containers use `network_mode: host`,** never a bridge with published ports, and the kernel reaches
  each session as `PublicHost:port`, never through a container IP or a DNS alias. A service that runs with host
  networking filters the network interfaces it offers to ICE (only the real ones), or the negotiation drowns in
  unusable candidates.
- Propose any large change to the compose files in an issue first.

## Commits and the changelog

- **One subject per commit.** The first line is a short summary in English, an area in front is welcome
  (`kernel: …`, `edge: …`, `docs: …`); the body says **why**, not only what.
- **A change visible to someone who installs GameFlex adds a line to `CHANGELOG.md`,** under `## [Unreleased]`, in the
  same commit, in the section that fits: `Added`, `Changed`, `Fixed`, `Removed` or `Security`. The changelog is in
  English and follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).
- **Do not change version numbers:** the maintainer sets them at release time.
