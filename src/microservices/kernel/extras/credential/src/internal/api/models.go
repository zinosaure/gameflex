package api

import (
	"database/sql"
	"encoding/json"
	"fmt"
	"strings"
	"time"
)

// now — LES DATES DE LA BASE SONT EN UTC, sans le dire (« 2026-12-28 02:05:32.78 », l'héritage du service Python). Elles étaient à
// l'heure de la machine : la même chose dans un conteneur, qui n'a pas d'autre fuseau ; sur un PC réglé à Paris, le pilote
// SQLite, qui relit une colonne DATETIME comme de l'UTC, les rendait en avance d'une heure (`#1050`).
func now() string {
	return time.Now().UTC().Format("2006-01-02 15:04:05.999999")
}

// ── Row shapes (mirror the Python SchemaResponse models exactly) ──

type userResponse struct {
	ID          int64  `json:"id"`
	Username    string `json:"username"`
	DisplayName string `json:"display_name"`
	RoleLevel   int    `json:"role_level"`
	CreatedAt   any    `json:"created_at"`
	CreatedByID any    `json:"created_by_id"`
	// Consoles — ce que le compte peut lancer (chantier 20) : `*` tout,
	// `retro` tout le rétro, puis des consoles une à une ; vide, aucune. Un
	// administrateur a toujours `*`. Voir gameflex/consoles, grants.go.
	Consoles []string `json:"consoles"`
	// Connections — le nombre de ses connexions qui valent encore (chantier 90), pour l'administrateur — JAMAIS leurs
	// jetons : ils sont à leur propriétaire seul (le porteur, 2026-11-20 : « ça ne sert à rien l'accès au token »).
	Connections int `json:"connections"`
	// PasswordSetAt — quand le membre a choisi son mot de passe (chantier 55) ;
	// null, il attend son lien.
	PasswordSetAt any `json:"password_set_at"`
	// LastLogin — sa dernière connexion par mot de passe ou par son lien (la fiche d'un membre, « Infos ») ; null, jamais.
	LastLogin any `json:"last_login"`
	// Invitation — son lien vivant, pour l'administrateur seulement
	// (member_links.go) ; absent, il n'en a pas.
	Invitation *memberLinkResponse `json:"invitation,omitempty"`
	// MfaRequired — l'administrateur lui impose la double authentification (chantier 80) ; MfaEnabled — il l'a
	// activée. La règle de tout le serveur n'est pas ici : GET /auth/mfa la dit à son titulaire.
	MfaRequired bool `json:"mfa_required"`
	MfaEnabled  bool `json:"mfa_enabled"`
	// SuspendedAt — quand un administrateur l'a suspendu (`#852`) ; DeactivatedAt — quand son membre l'a désactivé
	// (`#853`). Null, non (account_state.go).
	SuspendedAt   any `json:"suspended_at"`
	DeactivatedAt any `json:"deactivated_at"`
	// PinRequired — à une session fédérée seulement (`/auth/me`) : sa connexion exige-t-elle À L'INSTANT « Mon code PIN
	// de fédération » avant chaque partie (pin.go) ? La session la disait à son ouverture, et elle dure des jours : la
	// page du kiosque la relit ici avant de fermer l'écran du lancement. Absent ailleurs.
	PinRequired *bool `json:"pin_required,omitempty"`
	// RemoteAdmin — à une session fédérée seulement : sa connexion permet-elle « Ce serveur peut m'administrer », pour un
	// compte qui le peut (remote_admin.go) ? Le menu de la page d'en face en grise les Réglages avancés. Absent ailleurs.
	RemoteAdmin *bool `json:"remote_admin,omitempty"`
	// Appearance — à son titulaire seulement (ownAccount) : l'apparence de l'interface qu'il a choisie (`#1073`,
	// appearanceOf) ; absente, celle d'un compte neuf.
	Appearance json.RawMessage `json:"appearance,omitempty"`
}

// userColumns — les colonnes d'un compte, dans l'ordre que scanUser lit.
const userColumns = "id, username, display_name, role_level, created_at, created_by_id, consoles, password_set_at, last_login, " +
	"mfa_required, EXISTS (SELECT 1 FROM user_mfa WHERE user_mfa.user_id = users.id AND user_mfa.enabled_at IS NOT NULL), suspended_at, deactivated_at"

type historyResponse struct {
	ID          int64  `json:"id"`
	UserID      int64  `json:"user_id"`
	ConsoleID   string `json:"console_id"`
	Reference   string `json:"reference"`
	Title       any    `json:"title"`
	GoSessionID any    `json:"go_session_id"`
	// Role — ce qu'on y a fait : sa partie, celle d'un autre une manette en main, ou regardée (usage.go).
	Role      string `json:"role"`
	StartedAt any    `json:"started_at"`
	EndedAt   any    `json:"ended_at"`
	// BytesReceived — ce que la page a reçu pendant la partie (chantier 109) ; null pour celles d'avant.
	BytesReceived any `json:"bytes_received"`
}

type controllerMappingResponse struct {
	ID        int64  `json:"id"`
	UserID    int64  `json:"user_id"`
	ConsoleID string `json:"console_id"`
	Keyboard  any    `json:"keyboard"`
	Gamepad   any    `json:"gamepad"`
	UpdatedAt any    `json:"updated_at"`
}

type keyMappingResponse struct {
	ID                 int64           `json:"id"`
	UserID             int64           `json:"user_id"`
	PhysicalDeviceID   string          `json:"physical_device_id"`
	PhysicalDeviceType string          `json:"physical_device_type"`
	ControllerName     string          `json:"controller_name"`
	Mapping            json.RawMessage `json:"mapping"`
	UpdatedAt          any             `json:"updated_at"`
}

type keyPositioningResponse struct {
	ID             int64           `json:"id"`
	UserID         int64           `json:"user_id"`
	ControllerName string          `json:"controller_name"`
	SlotIndex      int             `json:"slot_index"`
	IsDefault      bool            `json:"is_default"`
	Layout         json.RawMessage `json:"layout"`
	Opacity        float64         `json:"opacity"`
	UpdatedAt      any             `json:"updated_at"`
}

type notificationPreferenceResponse struct {
	NotificationType string `json:"notification_type"`
	Enabled          bool   `json:"enabled"`
}

// isoDatetime renders SQLite datetime strings the way Pydantic's
// model_dump(mode="json") did: naive ISO 8601, ".000000" fractional seconds
// trimmed, NULL stays null.
// text — une colonne de TEXTE nullable, rendue telle quelle.
//
// Elle existe parce que son absence a coûté : les titres de jeux et les
// identifiants de session passaient par isoDatetime, le formateur de DATES.
// Celui-ci remplace la première espace par « T » et rogne les zéros après un
// point — parfait pour « 2026-09-01 12:00:00 », désastreux pour un titre.
//
// « Banjo Kazooie » sortait donc « BanjoTKazooie », et « Sonic 3D Blast 2000 »
// aurait perdu ses zéros. Constaté le 2026-09-01 sur les favoris et sur le
// « reprends là où tu t'étais arrêté » du tableau de bord.
//
// Deux types de données, deux fonctions : une valeur qui n'est pas une date
// ne doit pas traverser un formateur de dates.
func text(raw sql.NullString) any {
	if !raw.Valid {
		return nil
	}

	return raw.String
}

// nullableInt — un entier qui peut manquer : null plutôt que 0, qui dirait « rien reçu » d'une partie jamais mesurée.
func nullableInt(raw sql.NullInt64) any {
	if !raw.Valid {
		return nil
	}

	return raw.Int64
}

// isoDatetime — une date de la base telle que la page la lit, TOUJOURS AVEC SON FUSEAU (`#1050`). Le pilote rend une colonne
// DATETIME en RFC 3339 ; une expression (`MAX(started_at)`) revient telle qu'elle est écrite, sans fuseau, et un navigateur
// en France la lisait comme une heure d'ici : une heure trop tôt.
func isoDatetime(raw sql.NullString) any {
	if !raw.Valid {
		return nil
	}
	value := raw.String
	value = strings.Replace(value, " ", "T", 1)
	if idx := strings.Index(value, "."); idx >= 0 {
		value = strings.TrimRight(value, "0")
		if strings.HasSuffix(value, ".") {
			value = strings.TrimSuffix(value, ".")
		}
	}
	if _, err := time.Parse("2006-01-02T15:04:05.999999999", value); err == nil {
		return value + "Z"
	}

	return value
}

func scanUser(rows interface{ Scan(...any) error }) (userResponse, error) {
	var user userResponse
	var createdAt sql.NullString
	var createdBy sql.NullInt64
	var grants string
	var passwordSetAt, lastLogin, suspendedAt, deactivatedAt sql.NullString
	err := rows.Scan(&user.ID, &user.Username, &user.DisplayName, &user.RoleLevel, &createdAt, &createdBy, &grants, &passwordSetAt, &lastLogin,
		&user.MfaRequired, &user.MfaEnabled, &suspendedAt, &deactivatedAt)
	if err != nil {
		return user, err
	}
	user.Consoles = effectiveGrants(user.RoleLevel, grants)
	user.CreatedAt = isoDatetime(createdAt)
	user.PasswordSetAt = isoDatetime(passwordSetAt)
	user.LastLogin = isoDatetime(lastLogin)
	user.SuspendedAt = isoDatetime(suspendedAt)
	user.DeactivatedAt = isoDatetime(deactivatedAt)
	if createdBy.Valid {
		user.CreatedByID = createdBy.Int64
	}
	return user, nil
}

// ── search parsing (libs/skeleton.py build_statement subset) ──
//
// search is a JSON object (one AND group) or array of objects (OR groups).
// Fields not in the allowed set are ignored, like Python's
// column_names ∩ search_fields. Returns a WHERE fragment and its args.

func parseSearch(raw, allowedColumns string) (string, []any, error) {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return "", nil, nil
	}

	var decoded any
	if err := json.Unmarshal([]byte(raw), &decoded); err != nil {
		return "", nil, fmt.Errorf("invalid search parameter")
	}

	allowed := map[string]bool{}
	for _, column := range strings.Split(allowedColumns, ",") {
		allowed[column] = true
	}

	var groups []map[string]any
	switch value := decoded.(type) {
	case map[string]any:
		groups = []map[string]any{value}
	case []any:
		for _, item := range value {
			if group, ok := item.(map[string]any); ok {
				groups = append(groups, group)
			}
		}
	default:
		return "", nil, fmt.Errorf("invalid search parameter")
	}

	var clauses []string
	var args []any
	for _, group := range groups {
		var groupClauses []string
		for field, rawCondition := range group {
			if !allowed[field] {
				continue
			}
			op, value := "=", rawCondition
			if condition, ok := rawCondition.(map[string]any); ok {
				for operator, operand := range condition {
					op, value = strings.ToLower(operator), operand
					break
				}
			}
			clause, clauseArgs, ok := buildCondition(field, op, value)
			if !ok {
				continue
			}
			groupClauses = append(groupClauses, clause)
			args = append(args, clauseArgs...)
		}
		if len(groupClauses) > 0 {
			clauses = append(clauses, "("+strings.Join(groupClauses, " AND ")+")")
		}
	}
	return strings.Join(clauses, " OR "), args, nil
}

func buildCondition(column, operator string, value any) (string, []any, bool) {
	switch operator {
	case "=", "==":
		return fmt.Sprintf("%s = ?", column), []any{value}, true
	case "!=":
		return fmt.Sprintf("%s != ?", column), []any{value}, true
	case ">":
		return fmt.Sprintf("%s > ?", column), []any{value}, true
	case "<":
		return fmt.Sprintf("%s < ?", column), []any{value}, true
	case ">=":
		return fmt.Sprintf("%s >= ?", column), []any{value}, true
	case "<=":
		return fmt.Sprintf("%s <= ?", column), []any{value}, true
	case "like":
		return fmt.Sprintf("%s LIKE ?", column), []any{"%" + fmt.Sprint(value) + "%"}, true
	case "not_like":
		return fmt.Sprintf("%s NOT LIKE ?", column), []any{"%" + fmt.Sprint(value) + "%"}, true
	case "startwith":
		return fmt.Sprintf("%s LIKE ?", column), []any{fmt.Sprint(value) + "%"}, true
	case "endwith":
		return fmt.Sprintf("%s LIKE ?", column), []any{"%" + fmt.Sprint(value)}, true
	case "in":
		list := toList(value)
		placeholders := strings.TrimSuffix(strings.Repeat("?,", len(list)), ",")
		return fmt.Sprintf("%s IN (%s)", column, placeholders), list, len(list) > 0
	case "not_in":
		list := toList(value)
		placeholders := strings.TrimSuffix(strings.Repeat("?,", len(list)), ",")
		return fmt.Sprintf("%s NOT IN (%s)", column, placeholders), list, len(list) > 0
	case "between":
		list := toList(value)
		if len(list) != 2 {
			return "", nil, false
		}
		return fmt.Sprintf("%s BETWEEN ? AND ?", column), list, true
	case "null":
		return fmt.Sprintf("%s IS NULL", column), nil, true
	case "not_null":
		return fmt.Sprintf("%s IS NOT NULL", column), nil, true
	default:
		return "", nil, false
	}
}

func toList(value any) []any {
	if list, ok := value.([]any); ok {
		return list
	}
	return []any{value}
}
