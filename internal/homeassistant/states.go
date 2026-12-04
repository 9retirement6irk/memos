package homeassistant

import (
	"context"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"time"

	"github.com/pkg/errors"

	"github.com/usememos/memos/internal/safehttp"
)

const (
	// maxStatesBytes bounds the answer that lists every entity, which is far
	// larger than any other.
	maxStatesBytes = 32 << 20
	// MaxPictureBytes bounds a picture read from, or through, Home Assistant.
	MaxPictureBytes = 8 << 20
	// MaxHistoryEntities bounds the entities one history call asks about.
	MaxHistoryEntities = 24
	historyTimeLayout  = "2006-01-02T15:04:05Z"
)

// entityPattern is an entity ID as Home Assistant writes it, like
// "sensor.office_diffuser_active_fragrance".
var entityPattern = regexp.MustCompile(`^[a-z][a-z0-9_]{0,63}\.[a-z0-9_]{1,128}$`)

// IsEntityID reports whether id is an entity ID, safe to put in a path or query.
func IsEntityID(id string) bool {
	return entityPattern.MatchString(id)
}

// State is what an entity is now, with the attributes this client reads.
type State struct {
	EntityID string
	// State is the entity's value: a scent's name, "on", "unknown".
	State string
	// FriendlyName is the entity's name as Home Assistant shows it.
	FriendlyName string
	// Picture is where the entity's picture is: a path on this Home Assistant
	// or a whole address. Empty when it has none.
	Picture string
	// Color is the entity's colour as "#rrggbb", for the integrations that
	// give one. Empty otherwise.
	Color string
}

type stateJSON struct {
	EntityID   string `json:"entity_id"`
	State      string `json:"state"`
	Attributes struct {
		FriendlyName  string `json:"friendly_name"`
		EntityPicture string `json:"entity_picture"`
		Color         any    `json:"color"`
	} `json:"attributes"`
}

var hexColorPattern = regexp.MustCompile(`^#[0-9a-fA-F]{6}$`)

func (s stateJSON) toState() State {
	// Lights give their colour as numbers; only "#rrggbb" text is kept.
	color := ""
	if text, ok := s.Attributes.Color.(string); ok && hexColorPattern.MatchString(text) {
		color = text
	}
	return State{EntityID: s.EntityID, State: s.State, FriendlyName: s.Attributes.FriendlyName, Picture: s.Attributes.EntityPicture, Color: color}
}

// States lists every entity as it is now.
func (c *Client) States(ctx context.Context) ([]State, error) {
	raw := []stateJSON{}
	if err := c.doLimited(ctx, http.MethodGet, "/states", nil, &raw, maxStatesBytes); err != nil {
		return nil, err
	}
	states := make([]State, 0, len(raw))
	for _, state := range raw {
		states = append(states, state.toState())
	}
	return states, nil
}

// State returns the entity as it is now.
func (c *Client) State(ctx context.Context, entity string) (State, error) {
	if !IsEntityID(entity) {
		return State{}, errors.Errorf("home assistant: %q is not an entity", entity)
	}
	raw := stateJSON{}
	if err := c.do(ctx, http.MethodGet, "/states/"+entity, nil, &raw); err != nil {
		return State{}, err
	}
	return raw.toState(), nil
}

// HistoryState is one value an entity had, and when it took it.
type HistoryState struct {
	State string
	// At is when the entity took the value. For the value it already had when
	// the period began, At is not after the period's start.
	At time.Time
}

// History returns the values each of the entities had from start to end, oldest
// first, by entity ID. An entity's first value is the one it had when the
// period began, if Home Assistant knows it. An entity Home Assistant has
// nothing for is absent.
func (c *Client) History(ctx context.Context, entities []string, start, end time.Time) (map[string][]HistoryState, error) {
	if len(entities) == 0 {
		return map[string][]HistoryState{}, nil
	}
	if len(entities) > MaxHistoryEntities {
		return nil, errors.New("home assistant: too many entities for one history call")
	}
	for _, entity := range entities {
		if !IsEntityID(entity) {
			return nil, errors.Errorf("home assistant: %q is not an entity", entity)
		}
	}
	query := url.Values{}
	query.Set("end_time", end.UTC().Format(historyTimeLayout))
	query.Set("filter_entity_id", strings.Join(entities, ","))
	// Only the value and its time: attributes can be large and aren't read.
	path := "/history/period/" + start.UTC().Format(historyTimeLayout) + "?" + query.Encode() + "&minimal_response&no_attributes"
	raw := [][]struct {
		EntityID    string `json:"entity_id"`
		State       string `json:"state"`
		LastChanged string `json:"last_changed"`
	}{}
	if err := c.do(ctx, http.MethodGet, path, nil, &raw); err != nil {
		return nil, err
	}
	history := map[string][]HistoryState{}
	for _, rows := range raw {
		// Only an entity's first row names it.
		if len(rows) == 0 || !IsEntityID(rows[0].EntityID) {
			continue
		}
		states := make([]HistoryState, 0, len(rows))
		for _, row := range rows {
			at, err := time.Parse(time.RFC3339Nano, row.LastChanged)
			if err != nil {
				continue
			}
			states = append(states, HistoryState{State: row.State, At: at})
		}
		history[rows[0].EntityID] = states
	}
	return history, nil
}

// TodoItem is one item of a to-do list.
type TodoItem struct {
	UID         string `json:"uid"`
	Summary     string `json:"summary"`
	Description string `json:"description"`
}

// TodoItems lists the items of the to-do list entity, like "todo.fragrances".
func (c *Client) TodoItems(ctx context.Context, entity string) ([]TodoItem, error) {
	if !IsEntityID(entity) || !strings.HasPrefix(entity, "todo.") {
		return nil, errors.Errorf("home assistant: %q is not a to-do list", entity)
	}
	answer := struct {
		ServiceResponse map[string]struct {
			Items []TodoItem `json:"items"`
		} `json:"service_response"`
	}{}
	body := map[string]any{"entity_id": entity}
	if err := c.doLimited(ctx, http.MethodPost, "/services/todo/get_items?return_response", body, &answer, maxStatesBytes); err != nil {
		return nil, err
	}
	list, ok := answer.ServiceResponse[entity]
	if !ok {
		return nil, safehttp.ErrUnexpectedAnswer
	}
	if list.Items == nil {
		return []TodoItem{}, nil
	}
	return list.Items, nil
}

// Picture reads the picture at ref: a path on this Home Assistant, like
// "/local/parfumo/bottle.jpg" or an entity's "/api/image_proxy/…", or a whole
// https address, as a scent's picture on its maker's site is. It returns the
// picture with its media type; the caller closes the reader and reads no more
// than MaxPictureBytes.
//
// The access token goes only to this Home Assistant, never to another site.
func (c *Client) Picture(ctx context.Context, ref string) (io.ReadCloser, string, error) {
	address, own, err := c.pictureAddress(ref)
	if err != nil {
		return nil, "", err
	}
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, address, nil)
	if err != nil {
		return nil, "", errors.Wrap(err, "home assistant: failed to build request")
	}
	request.Header.Set("Accept", "image/*")
	if own {
		request.Header.Set("Authorization", "Bearer "+c.token)
	}
	response, err := c.http.Do(request)
	if err != nil {
		return nil, "", errors.Wrap(err, "home assistant: request failed")
	}
	contentType := response.Header.Get("Content-Type")
	if response.StatusCode != http.StatusOK || !strings.HasPrefix(contentType, "image/") || strings.HasPrefix(contentType, "image/svg") {
		_, _ = io.Copy(io.Discard, io.LimitReader(response.Body, maxBodyBytes))
		_ = response.Body.Close()
		if response.StatusCode != http.StatusOK {
			return nil, "", &safehttp.StatusError{Code: response.StatusCode}
		}
		return nil, "", safehttp.ErrUnexpectedAnswer
	}
	return response.Body, contentType, nil
}

// pictureAddress turns a picture reference into the address to fetch, and
// reports whether it is on this Home Assistant.
func (c *Client) pictureAddress(ref string) (string, bool, error) {
	ref = strings.TrimSpace(ref)
	if strings.HasPrefix(ref, "/") && !strings.HasPrefix(ref, "//") && !strings.Contains(ref, "\\") {
		parsed, err := url.Parse(ref)
		if err != nil || parsed.Host != "" || parsed.Scheme != "" {
			return "", false, errors.New("home assistant: not a picture path")
		}
		return c.baseURL + parsed.RequestURI(), true, nil
	}
	parsed, err := url.Parse(ref)
	if err != nil || parsed.Scheme != "https" || parsed.Host == "" || parsed.User != nil {
		return "", false, errors.New("home assistant: not a picture address")
	}
	return parsed.String(), false, nil
}
