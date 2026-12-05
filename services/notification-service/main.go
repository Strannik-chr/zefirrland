package main

import (
	"context"
	"encoding/json"
	"net/http"
	"sync"
	"time"

	"github.com/zefirelle/platform/pkg/common"
)

type Notification struct {
	ID        string    `json:"id"`
	UserID    string    `json:"userId"`
	Title     string    `json:"title"`
	Body      string    `json:"body"`
	Category  string    `json:"category"`
	CreatedAt time.Time `json:"createdAt"`
}

var (
	mu    sync.RWMutex
	items = make([]Notification, 0)
	inbox = common.NewIdempotentInbox()
)

func main() {
	mux := http.NewServeMux()
	mux.HandleFunc("/health", common.HealthHandler("notification-service", "notification_db"))

	mux.HandleFunc("/api/v1/notifications/send", func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			common.WriteJSON(w, http.StatusMethodNotAllowed, map[string]string{"error": "method_not_allowed"})
			return
		}
		var req struct {
			EventID  string `json:"eventId"`
			UserID   string `json:"userId"`
			Title    string `json:"title"`
			Body     string `json:"body"`
			Category string `json:"category"`
		}
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil || req.UserID == "" || req.Title == "" {
			common.WriteJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid_notification"})
			return
		}
		if req.EventID != "" && !inbox.TryAcquire(req.EventID) {
			common.WriteJSON(w, http.StatusOK, map[string]any{"duplicate": true})
			return
		}
		n := Notification{
			ID:        "ntf_" + common.NewTraceID()[:12],
			UserID:    req.UserID,
			Title:     req.Title,
			Body:      req.Body,
			Category:  req.Category,
			CreatedAt: time.Now().UTC(),
		}
		mu.Lock()
		items = append(items, n)
		mu.Unlock()
		common.WriteJSON(w, http.StatusCreated, n)
	})

	_ = common.StartServiceHTTPServer(context.Background(), "notification-service", "8090", mux)
}
