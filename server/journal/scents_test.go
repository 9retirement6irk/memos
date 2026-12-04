package journal

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/stretchr/testify/require"

	"github.com/usememos/memos/internal/homeassistant"
)

var scentDay = time.Date(2026, 12, 2, 5, 0, 0, 0, time.UTC)

func at(hour, minute int) time.Time {
	return scentDay.Add(time.Duration(hour)*time.Hour + time.Duration(minute)*time.Minute)
}

func TestParseFragrance(t *testing.T) {
	t.Parallel()
	item := homeassistant.TodoItem{
		UID:         "88959752",
		Summary:     " Dossier Ambery Oakwood ",
		Description: "Brand: Dossier\nType: Eau de parfum\nLast used: 2026-12-04\nParfumo: https://www.example.com/Perfumes/dossier/ambery-oakwood\nImage: /local/parfumo/oakwood.jpg\nno colon here\nNotes: Cognac, Oak wood",
	}
	require.Equal(t, fragrance{uid: "88959752", summary: "Dossier Ambery Oakwood", brand: "Dossier", image: "/local/parfumo/oakwood.jpg", lastUsed: "2026-12-04"}, parseFragrance(item))
	// An address keeps its own colons.
	require.Equal(t, "https://shop.example.com/a.jpg?v=1&width=480", parseFragrance(homeassistant.TodoItem{Description: "Image: https://shop.example.com/a.jpg?v=1&width=480"}).image)
}

func TestScentName(t *testing.T) {
	t.Parallel()
	require.Equal(t, "Ambery Oakwood", scentName("Dossier Ambery Oakwood", "Dossier"))
	require.Equal(t, "Peppermint Bark Truffle", scentName("Bath & Body Works Peppermint Bark Truffle", "bath & body works"))
	// A name that doesn't start with its brand, or is nothing else, stays whole.
	require.Equal(t, "Frutiger Aero", scentName("Frutiger Aero", "Unjust Jewelry"))
	require.Equal(t, "Lushious", scentName("Lushious", "Lush"))
	require.Equal(t, "Lush", scentName("Lush", "Lush"))
	require.Equal(t, "Skype", scentName("Skype", ""))
}

func TestPersonalScents(t *testing.T) {
	t.Parallel()
	fragrances := []fragrance{
		{uid: "a", summary: "Dossier Ambery Oakwood", brand: "Dossier", image: "/local/oakwood.jpg", lastUsed: "2026-12-02"},
		{uid: "b", summary: "Dossier Autumn Rendezvous", brand: "Dossier", lastUsed: "2026-12-02"},
		{uid: "c", summary: "Burberry London for Men", brand: "Burberry", image: "/local/london.jpg", lastUsed: "2026-12-02"},
		{uid: "d", summary: "Lush Karma", brand: "Lush", image: "/local/karma.jpg", lastUsed: "2026-11-29"},
	}
	rows := []homeassistant.HistoryState{
		// What it already held at midnight wasn't put on today.
		{State: "Lush Karma", At: scentDay},
		{State: "Dossier Ambery Oakwood", At: at(9, 0)},
		{State: "unknown", At: at(9, 30)},
		{State: "dossier autumn rendezvous", At: at(15, 17)},
		{State: "Something New", At: at(16, 0)},
		{State: "Dossier Ambery Oakwood", At: at(18, 7)},
	}
	evening := at(18, 7)
	afternoon := at(15, 17)
	later := at(16, 0)
	require.Equal(t, []PersonalScent{
		// Marked as used today in the list, with no time: first.
		{Name: "London for Men", Brand: "Burberry", Picture: "item=c"},
		{Name: "Autumn Rendezvous", Brand: "Dossier", At: &afternoon},
		// Not in the list: its name as it is, no brand or picture.
		{Name: "Something New", At: &later},
		// Worn twice: once, where it was last put on, so the most recent is last.
		{Name: "Ambery Oakwood", Brand: "Dossier", At: &evening, Picture: "item=a"},
	}, personalScents(rows, scentDay, fragrances, "2026-12-02"))

	require.Empty(t, personalScents(rows[:1], scentDay, fragrances[3:], "2026-12-02"), "nothing put on, nothing marked")
	require.Empty(t, personalScents(nil, scentDay, fragrances, ""), "without a date nothing is marked as that day's")
}

func TestHomeScents(t *testing.T) {
	t.Parallel()
	states := []homeassistant.State{
		{EntityID: "sensor.office_active", State: "none"},
		{EntityID: "sensor.office_slot_1", State: "Tanzania", Picture: "https://cdn.example.com/tanzania.png", Color: "#aa3300"},
		{EntityID: "sensor.office_slot_2", State: "Chandelier", Picture: "https://cdn.example.com/chandelier.png", Color: "#CCBB8E"},
		{EntityID: "input_select.bedroom_bar", State: "Desert Twilight"},
		{EntityID: "input_select.bathroom_bar", State: "None"},
	}
	history := map[string][]homeassistant.HistoryState{
		"sensor.office_active": {
			{State: "none", At: scentDay},
			{State: "Chandelier", At: at(8, 0)},
			{State: "none", At: at(10, 0)},
			{State: "Tanzania", At: at(13, 0)},
			{State: "chandelier", At: at(17, 0)},
			{State: "unavailable", At: at(18, 0)},
		},
		// Already in the warmer at midnight: still what the room smelled of.
		"input_select.bedroom_bar": {{State: "Desert Twilight", At: scentDay}},
	}
	rooms := []string{"input_select.bedroom_bar", "sensor.office_active", "input_select.bathroom_bar", "sensor.gone"}
	require.Equal(t, []HomeScent{
		{Entity: "input_select.bedroom_bar", Name: "Desert Twilight"},
		{Entity: "sensor.office_active", Name: "Chandelier", Color: "#CCBB8E", Picture: "entity=sensor.office_slot_2"},
		{Entity: "sensor.office_active", Name: "Tanzania", Color: "#aa3300", Picture: "entity=sensor.office_slot_1"},
	}, homeScents(rooms, history, states))

	// With nothing recorded, a room counts as it is now.
	require.Equal(t, []HomeScent{{Entity: "input_select.bedroom_bar", Name: "Desert Twilight"}}, homeScents(rooms, nil, states))
}

func TestRoomLabel(t *testing.T) {
	t.Parallel()
	for name, want := range map[string]string{
		"Bedroom Scentsy Bar":                 "Bedroom",
		"Main Room Diffuser Active fragrance": "Main Room",
		"Bathroom Active fragrance":           "Bathroom",
		"Kitchen Candle":                      "Kitchen",
		"  Office   Wax Warmer ":              "Office",
		// A name that is nothing but those words stays as it is.
		"Scentsy Bar": "Scentsy Bar",
		"":            "",
	} {
		require.Equal(t, want, roomLabel(name), name)
	}
}

func TestFindScents(t *testing.T) {
	t.Parallel()
	state := func(id, name string) homeassistant.State {
		return homeassistant.State{EntityID: id, FriendlyName: name}
	}
	states := []homeassistant.State{
		state("todo.shopping", "Shopping"),
		state("todo.fragrances", "Fragrances"),
		state("input_text.wear_suggestion_day", "Wear Suggestion Day"),
		state("input_text.wearing_now", "Wearing Now"),
		state("input_text.scent_scores_office", "Scent Scores Office"),
		state("input_select.bedroom_scentsy_bar", "Bedroom Scentsy Bar"),
		state("input_select.main_room_scentsy_bar", "Main Room Scentsy Bar"),
		state("input_select.tv_source", "TV Source"),
		state("sensor.office_diffuser_active_fragrance", "Office Diffuser Active fragrance"),
		state("sensor.bedroom_diffuser_active_fragrance", "Bedroom Active fragrance"),
		// A diffuser's slots, levels and its slot chooser aren't what the room smells of.
		state("sensor.office_diffuser_slot_2_fragrance", "Office Diffuser Slot 2 fragrance"),
		state("sensor.office_diffuser_slot_2_fragrance_remaining", "Office Diffuser Slot 2 fragrance remaining"),
		state("select.office_diffuser_fragrance", "Office Diffuser Fragrance"),
		state("binary_sensor.office_slot_1_low_fragrance", "Office Slot 1 low fragrance"),
		state("light.desk", "Desk"),
		state("not an entity", "Scent"),
	}
	require.Equal(t, ScentsFound{
		Wearing:    "input_text.wearing_now",
		Fragrances: "todo.fragrances",
		Rooms: []ScentRoom{
			{Entity: "input_select.bedroom_scentsy_bar", Label: "Bedroom"},
			{Entity: "sensor.bedroom_diffuser_active_fragrance", Label: "Bedroom"},
			{Entity: "input_select.main_room_scentsy_bar", Label: "Main Room"},
			{Entity: "sensor.office_diffuser_active_fragrance", Label: "Office"},
		},
	}, findScents(states))

	// The same whatever order Home Assistant lists them in.
	slices.Reverse(states)
	require.Equal(t, "input_text.wearing_now", findScents(states).Wearing)
	require.Len(t, findScents(states).Rooms, 4)

	// Nothing that looks like a scent: nothing found, and an empty list, not null.
	none := findScents([]homeassistant.State{state("light.desk", "Desk"), state("todo.shopping", "Shopping")})
	require.Equal(t, ScentsFound{Rooms: []ScentRoom{}}, none)

	many := []homeassistant.State{}
	for i := range maxHomeScentEntities + 5 {
		many = append(many, state("input_select.scent_"+strings.Repeat("a", i+1), "Room Scent"))
	}
	require.Len(t, findScents(many).Rooms, maxHomeScentEntities)
}

// askedLog counts the requests a fake Home Assistant was sent.
type askedLog struct {
	mu    sync.Mutex
	count int
}

func (l *askedLog) add() {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.count++
}

func (l *askedLog) total() int {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.count
}

// scentHome is a Home Assistant with fragrances, diffusers and their pictures.
func scentHome(t *testing.T, fake *fakeHomeAssistant) *askedLog {
	t.Helper()
	asked := &askedLog{}
	mux := http.NewServeMux()
	handle := func(pattern string, next http.HandlerFunc) {
		mux.HandleFunc(pattern, func(w http.ResponseWriter, r *http.Request) {
			asked.add()
			if r.Header.Get("Authorization") != "Bearer good-token" {
				w.WriteHeader(http.StatusUnauthorized)
				return
			}
			next(w, r)
		})
	}
	handle("GET /api/{$}", func(w http.ResponseWriter, _ *http.Request) {
		_, _ = io.WriteString(w, `{"message":"API running."}`)
	})
	office := `{"entity_id":"sensor.office_slot_2","state":"Chandelier","attributes":{"friendly_name":"Office Slot 2","entity_picture":"/local/pura/chandelier.png","color":"#CCBB8E"}}`
	handle("GET /api/states", func(w http.ResponseWriter, _ *http.Request) {
		_, _ = io.WriteString(w, `[
			{"entity_id":"input_text.wearing_now","state":"Dossier Ambery Oakwood","attributes":{"friendly_name":"Wearing Now"}},
			{"entity_id":"sensor.office_active","state":"none","attributes":{"friendly_name":"Office Active fragrance"}},
			`+office+`,
			{"entity_id":"light.desk","state":"on","attributes":{"friendly_name":"Desk"}},
			{"entity_id":"todo.fragrances","state":"2","attributes":{"friendly_name":"Fragrances"}}
		]`)
	})
	handle("GET /api/states/{entity}", func(w http.ResponseWriter, r *http.Request) {
		if r.PathValue("entity") != "sensor.office_slot_2" {
			w.WriteHeader(http.StatusNotFound)
			return
		}
		_, _ = io.WriteString(w, office)
	})
	handle("GET /api/history/period/{start}", func(w http.ResponseWriter, r *http.Request) {
		require.Equal(t, "2026-12-02T05:00:00Z", r.PathValue("start"))
		require.Equal(t, "input_text.wearing_now,sensor.office_active", r.URL.Query().Get("filter_entity_id"))
		_, _ = io.WriteString(w, `[
			[{"entity_id":"input_text.wearing_now","state":"Lush Karma","last_changed":"2026-12-02T05:00:00+00:00"},
			 {"state":"Dossier Autumn Rendezvous","last_changed":"2026-12-02T20:17:42+00:00"},
			 {"state":"Dossier Ambery Oakwood","last_changed":"2026-12-02T23:07:39+00:00"}],
			[{"entity_id":"sensor.office_active","state":"none","last_changed":"2026-12-02T05:00:00+00:00"},
			 {"state":"Chandelier","last_changed":"2026-12-02T13:00:00+00:00"}]
		]`)
	})
	handle("POST /api/services/todo/get_items", func(w http.ResponseWriter, _ *http.Request) {
		_, _ = io.WriteString(w, `{"service_response":{"todo.fragrances":{"items":[
			{"uid":"88959752","summary":"Dossier Ambery Oakwood","description":"Brand: Dossier\nImage: /local/parfumo/oakwood.jpg"},
			{"uid":"46ba11ee","summary":"Dossier Autumn Rendezvous","description":"Brand: Dossier"}
		]}}}`)
	})
	handle("GET /local/parfumo/oakwood.jpg", func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "image/jpeg")
		_, _ = io.WriteString(w, "oakwood jpeg")
	})
	handle("GET /local/pura/chandelier.png", func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "image/png")
		_, _ = io.WriteString(w, "chandelier png")
	})
	fake.Server = httptest.NewServer(mux)
	return asked
}

const scentsBody = `{"date":"2026-12-02","start":"2026-12-02T00:00:00-05:00","end":"2026-12-03T00:00:00-05:00",
	"wearing":"input_text.wearing_now","fragrances":"todo.fragrances","home":["sensor.office_active"]}`

func TestScentsOfADay(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	fake := &fakeHomeAssistant{}
	asked := scentHome(t, fake)
	defer fake.Close()
	env := newTestEnv(ctx, t, fake)

	// Nothing is read until Home Assistant is connected, and only for someone signed in.
	require.Equal(t, http.StatusBadRequest, env.request(http.MethodPost, "/api/journal/scents", scentsBody, true).Code)
	require.Equal(t, http.StatusUnauthorized, env.request(http.MethodPost, "/api/journal/scents", scentsBody, false).Code)
	require.Zero(t, asked.total())
	saved := env.request(http.MethodPut, "/api/journal/reminder", reminderBody(fake.URL, "good-token"), true)
	require.Equal(t, http.StatusOK, saved.Code, saved.Body.String())

	recorder := env.request(http.MethodPost, "/api/journal/scents", scentsBody, true)
	require.Equal(t, http.StatusOK, recorder.Code, recorder.Body.String())
	response := ScentsResponse{}
	require.NoError(t, json.Unmarshal(recorder.Body.Bytes(), &response))
	afternoon := time.Date(2026, 12, 2, 20, 17, 42, 0, time.UTC)
	evening := time.Date(2026, 12, 2, 23, 7, 39, 0, time.UTC)
	require.Len(t, response.Personal, 2)
	require.Equal(t, "Autumn Rendezvous", response.Personal[0].Name)
	require.True(t, response.Personal[0].At.Equal(afternoon))
	require.Empty(t, response.Personal[0].Picture)
	require.Equal(t, "Ambery Oakwood", response.Personal[1].Name)
	require.Equal(t, "Dossier", response.Personal[1].Brand)
	require.True(t, response.Personal[1].At.Equal(evening))
	require.Equal(t, "item=88959752&list=todo.fragrances", response.Personal[1].Picture)
	require.Equal(t, []HomeScent{{Entity: "sensor.office_active", Name: "Chandelier", Color: "#CCBB8E", Picture: "entity=sensor.office_slot_2"}}, response.Home)
	require.NotContains(t, recorder.Body.String(), "good-token")
	require.NotContains(t, recorder.Body.String(), "/local/", "the browser is never told where a picture is")

	// The pictures, by the queries the list gave.
	picture := env.request(http.MethodGet, "/api/journal/scents/picture?"+response.Personal[1].Picture, "", true)
	require.Equal(t, http.StatusOK, picture.Code, picture.Body.String())
	require.Equal(t, "image/jpeg", picture.Header().Get("Content-Type"))
	require.Equal(t, "nosniff", picture.Header().Get("X-Content-Type-Options"))
	require.Equal(t, "oakwood jpeg", picture.Body.String())
	picture = env.request(http.MethodGet, "/api/journal/scents/picture?"+response.Home[0].Picture, "", true)
	require.Equal(t, http.StatusOK, picture.Code, picture.Body.String())
	require.Equal(t, "chandelier png", picture.Body.String())

	for query, status := range map[string]int{
		"":                                     http.StatusBadRequest,
		"list=todo.fragrances&item=46ba11ee":   http.StatusNotFound,
		"list=todo.fragrances&item=nobody":     http.StatusNotFound,
		"list=todo.fragrances":                 http.StatusNotFound,
		"entity=sensor.gone":                   http.StatusBadGateway,
		"entity=" + url.QueryEscape("../x"):    http.StatusBadGateway,
		"list=sensor.fragrances&item=88959752": http.StatusBadGateway,
	} {
		require.Equal(t, status, env.request(http.MethodGet, "/api/journal/scents/picture?"+query, "", true).Code, query)
	}
	require.Equal(t, http.StatusUnauthorized, env.request(http.MethodGet, "/api/journal/scents/picture?entity=sensor.office_slot_2", "", false).Code)
}

func TestScentsRequestIsChecked(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	fake := &fakeHomeAssistant{}
	asked := scentHome(t, fake)
	defer fake.Close()
	env := newTestEnv(ctx, t, fake)
	require.Equal(t, http.StatusOK, env.request(http.MethodPut, "/api/journal/reminder", reminderBody(fake.URL, "good-token"), true).Code)
	before := asked.total()

	day := `"start":"2026-12-02T00:00:00-05:00","end":"2026-12-03T00:00:00-05:00"`
	for name, body := range map[string]string{
		"not JSON":           `nope`,
		"no day":             `{"wearing":"input_text.wearing_now"}`,
		"a backwards day":    `{"start":"2026-12-03T00:00:00Z","end":"2026-12-02T00:00:00Z"}`,
		"a week":             `{"start":"2026-12-01T00:00:00Z","end":"2026-12-08T00:00:00Z"}`,
		"a wearing address":  `{` + day + `,"wearing":"https://example.com/x"}`,
		"a list not a to-do": `{` + day + `,"wearing":"input_text.wearing_now","fragrances":"sensor.fragrances"}`,
		"a room not an ID":   `{` + day + `,"home":["sensor.a,sensor.b"]}`,
		"too many rooms":     `{` + day + `,"home":["` + strings.Repeat(`sensor.a","`, maxHomeScentEntities) + `sensor.z"]}`,
	} {
		require.Equal(t, http.StatusBadRequest, env.request(http.MethodPost, "/api/journal/scents", body, true).Code, name)
	}
	require.Equal(t, before, asked.total(), "Home Assistant is asked nothing for a request that isn't sound")

	// Nothing chosen: nothing to read, an empty card.
	recorder := env.request(http.MethodPost, "/api/journal/scents", `{`+day+`}`, true)
	require.Equal(t, http.StatusOK, recorder.Code, recorder.Body.String())
	require.JSONEq(t, `{"personal":[],"home":[]}`, recorder.Body.String())
}

func TestScentEntitiesToChooseFrom(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	fake := &fakeHomeAssistant{}
	scentHome(t, fake)
	defer fake.Close()
	env := newTestEnv(ctx, t, fake)
	require.Equal(t, http.StatusBadRequest, env.request(http.MethodGet, "/api/journal/scents/entities", "", true).Code)
	require.Equal(t, http.StatusOK, env.request(http.MethodPut, "/api/journal/reminder", reminderBody(fake.URL, "good-token"), true).Code)

	recorder := env.request(http.MethodGet, "/api/journal/scents/entities", "", true)
	require.Equal(t, http.StatusOK, recorder.Code, recorder.Body.String())
	// Sorted by ID; the light can't name a scent.
	require.JSONEq(t, `{"entities":[
		{"id":"input_text.wearing_now","name":"Wearing Now"},
		{"id":"sensor.office_active","name":"Office Active fragrance"},
		{"id":"sensor.office_slot_2","name":"Office Slot 2"},
		{"id":"todo.fragrances","name":"Fragrances"}
	]}`, recorder.Body.String())
	require.Equal(t, http.StatusUnauthorized, env.request(http.MethodGet, "/api/journal/scents/entities", "", false).Code)

	// And what looks like the user's scents among them.
	recorder = env.request(http.MethodGet, "/api/journal/scents/detect", "", true)
	require.Equal(t, http.StatusOK, recorder.Code, recorder.Body.String())
	require.JSONEq(t, `{"wearing":"input_text.wearing_now","fragrances":"todo.fragrances","rooms":[]}`, recorder.Body.String())
	require.Equal(t, http.StatusUnauthorized, env.request(http.MethodGet, "/api/journal/scents/detect", "", false).Code)
}
