package journal

import (
	"cmp"
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/url"
	"slices"
	"strings"
	"time"

	"github.com/usememos/memos/internal/homeassistant"
	"github.com/usememos/memos/internal/httphandler"
)

// The scent card: what the user wore and what the house smelled of on one
// day, read from their own Home Assistant. The browser says which entities
// hold that (they are part of the journal settings it keeps) and draws the
// card; the server only reads, with the address and access token saved for
// the streak reminder, which never leave it.

const (
	// maxScentPeriod bounds the day asked about; a day is 23 to 25 hours.
	maxScentPeriod = 48 * time.Hour
	// maxHomeScentEntities bounds the rooms on a card.
	maxHomeScentEntities = 16
	// maxScentEntities bounds the entities offered to choose from.
	maxScentEntities = 4000
	// carriedOver is how close to the period's start a value's time is when
	// the entity already had it: Home Assistant stamps that value with the start.
	carriedOver = time.Second
)

// ScentsRequest asks what was worn and what the house smelled of in a period.
type ScentsRequest struct {
	// Date is the day as the user's calendar has it, "2006-01-02".
	Date string `json:"date"`
	// Start and End bound that day in the user's time zone.
	Start time.Time `json:"start"`
	End   time.Time `json:"end"`
	// Wearing is the entity whose value is the fragrance worn now; empty for none.
	Wearing string `json:"wearing"`
	// Fragrances is the to-do list with an item for each fragrance; empty for none.
	Fragrances string `json:"fragrances"`
	// Home lists the entities whose value is a room's scent.
	Home []string `json:"home"`
}

// PersonalScent is one fragrance worn on the day.
type PersonalScent struct {
	Name  string `json:"name"`
	Brand string `json:"brand"`
	// At is when it was put on; nil when only the day is known.
	At *time.Time `json:"at"`
	// Picture is the query that fetches its picture from the picture route;
	// empty when it has none.
	Picture string `json:"picture"`
}

// HomeScent is one scent a room had on the day.
type HomeScent struct {
	// Entity is the entity it was read from, which the browser has a room name for.
	Entity string `json:"entity"`
	Name   string `json:"name"`
	// Color is the scent's colour as "#rrggbb"; empty when Home Assistant gives none.
	Color   string `json:"color"`
	Picture string `json:"picture"`
}

// ScentsResponse lists the day's scents: personal ones oldest first, so the
// most recent is last.
type ScentsResponse struct {
	Personal []PersonalScent `json:"personal"`
	Home     []HomeScent     `json:"home"`
}

// ScentEntity is an entity the user can choose in the scent settings.
type ScentEntity struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

// fragrance is one item of the fragrance list, as its description spells it
// out in "Key: value" lines.
type fragrance struct {
	uid, summary, brand, image, lastUsed string
}

func parseFragrance(item homeassistant.TodoItem) fragrance {
	parsed := fragrance{uid: item.UID, summary: strings.TrimSpace(item.Summary)}
	for line := range strings.SplitSeq(item.Description, "\n") {
		key, value, ok := strings.Cut(line, ":")
		if !ok {
			continue
		}
		value = strings.TrimSpace(value)
		switch strings.ToLower(strings.TrimSpace(key)) {
		case "brand":
			parsed.brand = value
		case "image":
			parsed.image = value
		case "last used":
			parsed.lastUsed = value
		default:
			// The other lines (notes, votes, sizes) aren't on the card.
		}
	}
	return parsed
}

// scentName is the fragrance's name without its brand in front, which the
// card shows on its own line: "Ambery Oakwood" for "Dossier Ambery Oakwood".
func scentName(summary, brand string) string {
	if brand == "" || len(summary) <= len(brand) || !strings.EqualFold(summary[:len(brand)], brand) || summary[len(brand)] != ' ' {
		return summary
	}
	return cmp.Or(strings.TrimSpace(summary[len(brand):]), summary)
}

// isScent reports whether an entity's value names a scent, and not that it
// is off or that Home Assistant doesn't know.
func isScent(state string) bool {
	switch strings.ToLower(strings.TrimSpace(state)) {
	case "", "none", "off", "unknown", "unavailable":
		return false
	default:
		return true
	}
}

// personalScents lists the fragrances worn on the day, oldest first: each
// value the "wearing" entity took during it, once, where it was last put on;
// before those, the fragrances the list marks as last used that day that the
// entity didn't record, as when the same one is worn two days running.
func personalScents(rows []homeassistant.HistoryState, start time.Time, fragrances []fragrance, date string) []PersonalScent {
	byName := map[string]fragrance{}
	for _, item := range fragrances {
		byName[strings.ToLower(item.summary)] = item
	}
	describe := func(name string, at *time.Time) PersonalScent {
		scent := PersonalScent{Name: name, At: at}
		if item, ok := byName[strings.ToLower(name)]; ok {
			scent.Name, scent.Brand = scentName(item.summary, item.brand), item.brand
			if item.image != "" && item.uid != "" {
				scent.Picture = url.Values{"item": {item.uid}}.Encode()
			}
		}
		return scent
	}

	type worn struct {
		name string
		at   time.Time
	}
	timed := []worn{}
	for _, row := range rows {
		name := strings.TrimSpace(row.State)
		// The value it already had at midnight wasn't put on today.
		if !isScent(name) || !row.At.After(start.Add(carriedOver)) {
			continue
		}
		timed = slices.DeleteFunc(timed, func(earlier worn) bool { return strings.EqualFold(earlier.name, name) })
		timed = append(timed, worn{name: name, at: row.At})
	}

	scents := []PersonalScent{}
	for _, item := range fragrances {
		if item.lastUsed != date || date == "" || item.summary == "" {
			continue
		}
		if !slices.ContainsFunc(timed, func(entry worn) bool { return strings.EqualFold(entry.name, item.summary) }) {
			scents = append(scents, describe(item.summary, nil))
		}
	}
	for _, entry := range timed {
		scents = append(scents, describe(entry.name, &entry.at))
	}
	return scents
}

// homeScents lists what each room smelled of on the day, in the order the
// rooms were given: every scent the room's entity named during it, the one it
// had at midnight included. An entity with no history counts as it is now.
func homeScents(entities []string, history map[string][]homeassistant.HistoryState, states []homeassistant.State) []HomeScent {
	now := map[string]homeassistant.State{}
	for _, state := range states {
		now[state.EntityID] = state
	}
	// A scent's picture and colour are on whichever entity is named for it, as
	// a diffuser's slot is, and not always on the one chosen for the room.
	look := func(name string) (string, string) {
		picture, color := "", ""
		for _, state := range states {
			if !strings.EqualFold(strings.TrimSpace(state.State), name) {
				continue
			}
			if picture == "" && state.Picture != "" {
				picture = url.Values{"entity": {state.EntityID}}.Encode()
			}
			color = cmp.Or(color, state.Color)
		}
		return picture, color
	}

	scents := []HomeScent{}
	for _, entity := range entities {
		names := []string{}
		for _, row := range history[entity] {
			names = append(names, row.State)
		}
		if len(history[entity]) == 0 {
			names = append(names, now[entity].State)
		}
		seen := []string{}
		for _, name := range names {
			name = strings.TrimSpace(name)
			if !isScent(name) || slices.ContainsFunc(seen, func(earlier string) bool { return strings.EqualFold(earlier, name) }) {
				continue
			}
			seen = append(seen, name)
			picture, color := look(name)
			scents = append(scents, HomeScent{Entity: entity, Name: name, Color: color, Picture: picture})
		}
	}
	return scents
}

// homeAssistantClient returns a client for the user's Home Assistant, from the
// connection saved for the streak reminder.
func (s *Service) homeAssistantClient(ctx context.Context, userID int32) (*homeassistant.Client, error) {
	reminder, err := s.loadReminder(ctx, userID)
	if err != nil {
		return nil, err
	}
	if reminder == nil || reminder.Token == "" {
		return nil, badRequest("connect Home Assistant first")
	}
	client, err := homeassistant.NewClient(reminder.URL, reminder.Token, s.HTTPClient)
	if err != nil {
		return nil, badRequest(err.Error())
	}
	return client, nil
}

func (request *ScentsRequest) validate() error {
	if request.Start.IsZero() || !request.End.After(request.Start) || request.End.Sub(request.Start) > maxScentPeriod {
		return badRequest("the day's start and end are missing or too far apart")
	}
	if request.Wearing != "" && !homeassistant.IsEntityID(request.Wearing) {
		return badRequest("the entity for what you're wearing isn't an entity ID")
	}
	if request.Fragrances != "" && (!homeassistant.IsEntityID(request.Fragrances) || !strings.HasPrefix(request.Fragrances, "todo.")) {
		return badRequest("the fragrance list isn't a to-do list entity")
	}
	if len(request.Home) > maxHomeScentEntities {
		return badRequest("too many home scent entities")
	}
	for _, entity := range request.Home {
		if !homeassistant.IsEntityID(entity) {
			return badRequest("a home scent entity isn't an entity ID")
		}
	}
	return nil
}

func (s *Service) listScents(w http.ResponseWriter, r *http.Request) error {
	user, err := s.currentUser(r)
	if err != nil {
		return err
	}
	request := ScentsRequest{}
	if err := json.NewDecoder(io.LimitReader(r.Body, maxRequestBytes)).Decode(&request); err != nil {
		return &httphandler.Error{Code: http.StatusBadRequest, Message: "invalid request body", Cause: err}
	}
	if err := request.validate(); err != nil {
		return err
	}
	client, err := s.homeAssistantClient(r.Context(), user.ID)
	if err != nil {
		return err
	}

	entities := slices.Clone(request.Home)
	if request.Wearing != "" {
		entities = append(entities, request.Wearing)
	}
	slices.Sort(entities)
	history, err := client.History(r.Context(), slices.Compact(entities), request.Start, request.End)
	if err != nil {
		return homeAssistantError(err)
	}
	response := ScentsResponse{Personal: []PersonalScent{}, Home: []HomeScent{}}
	if request.Wearing != "" {
		fragrances := []fragrance{}
		if request.Fragrances != "" {
			items, err := client.TodoItems(r.Context(), request.Fragrances)
			if err != nil {
				return homeAssistantError(err)
			}
			for _, item := range items {
				fragrances = append(fragrances, parseFragrance(item))
			}
		}
		response.Personal = personalScents(history[request.Wearing], request.Start, fragrances, request.Date)
		for i := range response.Personal {
			if response.Personal[i].Picture != "" {
				response.Personal[i].Picture += "&" + url.Values{"list": {request.Fragrances}}.Encode()
			}
		}
	}
	if len(request.Home) > 0 {
		states, err := client.States(r.Context())
		if err != nil {
			return homeAssistantError(err)
		}
		response.Home = homeScents(request.Home, history, states)
	}
	return httphandler.JSON(w, http.StatusOK, response)
}

// scentPicture sends a scent's picture: a fragrance's, named by its list and
// item, or an entity's. The browser never names an address: the server reads
// where the picture is from Home Assistant itself.
func (s *Service) scentPicture(w http.ResponseWriter, r *http.Request) error {
	user, err := s.currentUser(r)
	if err != nil {
		return err
	}
	client, err := s.homeAssistantClient(r.Context(), user.ID)
	if err != nil {
		return err
	}
	query := r.URL.Query()
	ref := ""
	switch entity, list := query.Get("entity"), query.Get("list"); {
	case entity != "":
		state, err := client.State(r.Context(), entity)
		if err != nil {
			return homeAssistantError(err)
		}
		ref = state.Picture
	case list != "":
		items, err := client.TodoItems(r.Context(), list)
		if err != nil {
			return homeAssistantError(err)
		}
		for _, item := range items {
			if item.UID != "" && item.UID == query.Get("item") {
				ref = parseFragrance(item).image
			}
		}
	default:
		return badRequest("name an entity, or a list and an item")
	}
	if ref == "" {
		return &httphandler.Error{Code: http.StatusNotFound, Message: "that scent has no picture"}
	}
	body, contentType, err := client.Picture(r.Context(), ref)
	if err != nil {
		return homeAssistantError(err)
	}
	defer body.Close()
	w.Header().Set("Content-Type", contentType)
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Cache-Control", "private, max-age=3600")
	w.WriteHeader(http.StatusOK)
	_, err = io.Copy(w, io.LimitReader(body, homeassistant.MaxPictureBytes))
	return err
}

// scentDomains are the kinds of entity whose value can be a scent's name, and
// the to-do lists, one of which lists the fragrances.
var scentDomains = []string{"input_select", "input_text", "select", "sensor", "todo"}

// listScentEntities lists the entities the user can choose in the scent
// settings, by ID.
func (s *Service) listScentEntities(w http.ResponseWriter, r *http.Request) error {
	user, err := s.currentUser(r)
	if err != nil {
		return err
	}
	client, err := s.homeAssistantClient(r.Context(), user.ID)
	if err != nil {
		return err
	}
	states, err := client.States(r.Context())
	if err != nil {
		return homeAssistantError(err)
	}
	entities := []ScentEntity{}
	for _, state := range states {
		domain, _, _ := strings.Cut(state.EntityID, ".")
		if homeassistant.IsEntityID(state.EntityID) && slices.Contains(scentDomains, domain) {
			entities = append(entities, ScentEntity{ID: state.EntityID, Name: state.FriendlyName})
		}
	}
	slices.SortFunc(entities, func(a, b ScentEntity) int { return strings.Compare(a.ID, b.ID) })
	if len(entities) > maxScentEntities {
		entities = entities[:maxScentEntities]
	}
	return httphandler.JSON(w, http.StatusOK, map[string][]ScentEntity{"entities": entities})
}
