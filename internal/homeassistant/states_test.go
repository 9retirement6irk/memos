package homeassistant

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"slices"
	"sync"
	"testing"
	"time"

	"github.com/stretchr/testify/require"

	"github.com/usememos/memos/internal/safehttp"
)

// askedLog records the path and query of each request a fake was sent.
type askedLog struct {
	mu    sync.Mutex
	paths []string
}

func (l *askedLog) add(path string) {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.paths = append(l.paths, path)
}

func (l *askedLog) all() []string {
	l.mu.Lock()
	defer l.mu.Unlock()
	return slices.Clone(l.paths)
}

// fakeScentHome is a Home Assistant with a fragrance worn, a diffuser and a
// list of fragrances.
func fakeScentHome(t *testing.T, asked *askedLog) *httptest.Server {
	t.Helper()
	mux := http.NewServeMux()
	handle := func(pattern string, next http.HandlerFunc) {
		mux.HandleFunc(pattern, func(w http.ResponseWriter, r *http.Request) {
			asked.add(r.URL.RequestURI())
			if r.Header.Get("Authorization") != "Bearer good-token" {
				w.WriteHeader(http.StatusUnauthorized)
				return
			}
			next(w, r)
		})
	}
	handle("GET /api/states", func(w http.ResponseWriter, _ *http.Request) {
		_, _ = io.WriteString(w, `[
			{"entity_id":"input_text.wearing_now","state":"Dossier Ambery Oakwood","attributes":{"friendly_name":"Wearing Now"}},
			{"entity_id":"sensor.office_slot_2","state":"Chandelier","attributes":{"friendly_name":"Office Slot 2","entity_picture":"https://cdn.example.com/chandelier.png","color":"#CCBB8E"}},
			{"entity_id":"light.desk","state":"on","attributes":{"friendly_name":"Desk","color":[255,0,0]}}
		]`)
	})
	handle("GET /api/states/{entity}", func(w http.ResponseWriter, r *http.Request) {
		if r.PathValue("entity") != "sensor.office_slot_2" {
			w.WriteHeader(http.StatusNotFound)
			return
		}
		_, _ = io.WriteString(w, `{"entity_id":"sensor.office_slot_2","state":"Chandelier","attributes":{"entity_picture":"/api/image_proxy/office","color":"#CCBB8E"}}`)
	})
	handle("GET /api/history/period/{start}", func(w http.ResponseWriter, _ *http.Request) {
		_, _ = io.WriteString(w, `[
			[
				{"entity_id":"input_text.wearing_now","state":"Bath & Body Works Bourbon","last_changed":"2026-12-02T05:00:00+00:00"},
				{"state":"Dossier Autumn Rendezvous","last_changed":"2026-12-02T20:17:42.613980+00:00"},
				{"state":"Dossier Ambery Oakwood","last_changed":"2026-12-02T23:07:39.916842+00:00"},
				{"state":"broken","last_changed":"yesterday"}
			],
			[],
			[{"entity_id":"not an entity","state":"x","last_changed":"2026-12-02T05:00:00+00:00"}]
		]`)
	})
	handle("POST /api/services/todo/get_items", func(w http.ResponseWriter, r *http.Request) {
		body := map[string]any{}
		require.NoError(t, json.NewDecoder(r.Body).Decode(&body))
		entity, ok := body["entity_id"].(string)
		require.True(t, ok)
		if entity != "todo.fragrances" {
			_, _ = io.WriteString(w, `{"service_response":{}}`)
			return
		}
		_, _ = io.WriteString(w, `{"service_response":{"todo.fragrances":{"items":[
			{"uid":"7117a142","summary":"Dossier Ambery Oakwood","status":"needs_action","description":"Brand: Dossier\nImage: /local/parfumo/oakwood.jpg"}
		]}}}`)
	})
	handle("GET /local/parfumo/oakwood.jpg", func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "image/jpeg")
		_, _ = io.WriteString(w, "jpeg bytes")
	})
	handle("GET /local/page.html", func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "text/html")
		_, _ = io.WriteString(w, "<html>")
	})
	handle("GET /local/drawing.svg", func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "image/svg+xml")
		_, _ = io.WriteString(w, "<svg/>")
	})
	return httptest.NewServer(mux)
}

func scentClient(t *testing.T, server *httptest.Server) *Client {
	t.Helper()
	client, err := NewClient(server.URL, "good-token", server.Client())
	require.NoError(t, err)
	return client
}

func TestIsEntityID(t *testing.T) {
	t.Parallel()
	for _, id := range []string{"input_text.wearing_now", "sensor.office_diffuser_slot_2_fragrance", "todo.fragrances"} {
		require.True(t, IsEntityID(id), id)
	}
	for _, id := range []string{"", "sensor", "sensor.", "Sensor.x", "sensor.a b", "sensor.a,sensor.b", "sensor.a/../b", "sensor.a?x=1"} {
		require.False(t, IsEntityID(id), id)
	}
}

func TestStates(t *testing.T) {
	t.Parallel()
	asked := &askedLog{}
	server := fakeScentHome(t, asked)
	defer server.Close()

	states, err := scentClient(t, server).States(context.Background())
	require.NoError(t, err)
	require.Equal(t, []State{
		{EntityID: "input_text.wearing_now", State: "Dossier Ambery Oakwood", FriendlyName: "Wearing Now"},
		{EntityID: "sensor.office_slot_2", State: "Chandelier", FriendlyName: "Office Slot 2", Picture: "https://cdn.example.com/chandelier.png", Color: "#CCBB8E"},
		// A colour that isn't "#rrggbb" text, as a light's is, is left out.
		{EntityID: "light.desk", State: "on", FriendlyName: "Desk"},
	}, states)
}

func TestState(t *testing.T) {
	t.Parallel()
	asked := &askedLog{}
	server := fakeScentHome(t, asked)
	defer server.Close()
	client := scentClient(t, server)

	state, err := client.State(context.Background(), "sensor.office_slot_2")
	require.NoError(t, err)
	require.Equal(t, State{EntityID: "sensor.office_slot_2", State: "Chandelier", Picture: "/api/image_proxy/office", Color: "#CCBB8E"}, state)

	statusError := &safehttp.StatusError{}
	_, err = client.State(context.Background(), "sensor.gone")
	require.ErrorAs(t, err, &statusError)
	_, err = client.State(context.Background(), "sensor.a/../../config")
	require.Error(t, err)
	require.Len(t, asked.all(), 2)
}

func TestHistory(t *testing.T) {
	t.Parallel()
	asked := &askedLog{}
	server := fakeScentHome(t, asked)
	defer server.Close()
	client := scentClient(t, server)
	start := time.Date(2026, 12, 2, 5, 0, 0, 0, time.UTC)

	history, err := client.History(context.Background(), []string{"input_text.wearing_now", "sensor.office"}, start, start.Add(24*time.Hour))
	require.NoError(t, err)
	require.Equal(t,
		[]string{"/api/history/period/2026-12-02T05:00:00Z?end_time=2026-12-03T05%3A00%3A00Z&filter_entity_id=input_text.wearing_now%2Csensor.office&minimal_response&no_attributes"},
		asked.all())
	require.Len(t, history, 1, "an entity with nothing recorded, or no name, is absent")
	worn := history["input_text.wearing_now"]
	require.Len(t, worn, 3, "a row without a time is left out")
	require.Equal(t, "Bath & Body Works Bourbon", worn[0].State)
	require.False(t, worn[0].At.After(start), "the first value is the one it had when the period began")
	require.Equal(t, "Dossier Ambery Oakwood", worn[2].State)
	require.Equal(t, time.Date(2026, 12, 2, 23, 7, 39, 916842000, time.UTC), worn[2].At.UTC())

	none, err := client.History(context.Background(), nil, start, start.Add(time.Hour))
	require.NoError(t, err)
	require.Empty(t, none)
	_, err = client.History(context.Background(), []string{"sensor.a,sensor.b"}, start, start.Add(time.Hour))
	require.Error(t, err)
	_, err = client.History(context.Background(), make([]string, MaxHistoryEntities+1), start, start.Add(time.Hour))
	require.Error(t, err)
	require.Len(t, asked.all(), 1, "nothing is asked for entities that aren't entities")
}

func TestTodoItems(t *testing.T) {
	t.Parallel()
	asked := &askedLog{}
	server := fakeScentHome(t, asked)
	defer server.Close()
	client := scentClient(t, server)

	items, err := client.TodoItems(context.Background(), "todo.fragrances")
	require.NoError(t, err)
	require.Equal(t, []TodoItem{{UID: "7117a142", Summary: "Dossier Ambery Oakwood", Description: "Brand: Dossier\nImage: /local/parfumo/oakwood.jpg"}}, items)

	_, err = client.TodoItems(context.Background(), "todo.gone")
	require.ErrorIs(t, err, safehttp.ErrUnexpectedAnswer)
	_, err = client.TodoItems(context.Background(), "sensor.fragrances")
	require.Error(t, err)
}

func TestPicture(t *testing.T) {
	t.Parallel()
	asked := &askedLog{}
	server := fakeScentHome(t, asked)
	defer server.Close()
	client := scentClient(t, server)

	body, contentType, err := client.Picture(context.Background(), "/local/parfumo/oakwood.jpg")
	require.NoError(t, err)
	data, err := io.ReadAll(body)
	require.NoError(t, err)
	require.NoError(t, body.Close())
	require.Equal(t, "image/jpeg", contentType)
	require.Equal(t, "jpeg bytes", string(data))

	// Only pictures, and not ones that can carry scripts.
	_, _, err = client.Picture(context.Background(), "/local/page.html")
	require.ErrorIs(t, err, safehttp.ErrUnexpectedAnswer)
	_, _, err = client.Picture(context.Background(), "/local/drawing.svg")
	require.ErrorIs(t, err, safehttp.ErrUnexpectedAnswer)
	statusError := &safehttp.StatusError{}
	_, _, err = client.Picture(context.Background(), "/local/missing.jpg")
	require.ErrorAs(t, err, &statusError)
	require.Equal(t, http.StatusNotFound, statusError.Code)
}

func TestPictureAddress(t *testing.T) {
	t.Parallel()
	client, err := NewClient("https://ha.example.com", "good-token", nil)
	require.NoError(t, err)

	address, own, err := client.pictureAddress(" /local/parfumo/a b.jpg?v=2 ")
	require.NoError(t, err)
	require.True(t, own, "a path is on this Home Assistant, which gets the token")
	require.Equal(t, "https://ha.example.com/local/parfumo/a%20b.jpg?v=2", address)

	address, own, err = client.pictureAddress("https://cdn.example.com/files/chandelier.png?v=1755019063")
	require.NoError(t, err)
	require.False(t, own, "another site never gets the token")
	require.Equal(t, "https://cdn.example.com/files/chandelier.png?v=1755019063", address)

	for _, ref := range []string{"", "local/a.jpg", "//evil.example.com/a.jpg", "/\\evil.example.com/a.jpg", "http://cdn.example.com/a.jpg", "https://user:pass@cdn.example.com/a.jpg", "file:///etc/passwd", "javascript:alert(1)"} {
		_, _, err := client.pictureAddress(ref)
		require.Error(t, err, ref)
	}
}
