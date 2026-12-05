package main

import (
	"context"
	"encoding/json"
	"net/http"
	"sync"
	"time"

	"github.com/zefirelle/platform/pkg/common"
)

type Profile struct {
	UserID           string    `json:"userId"`
	Email            string    `json:"email"`
	DisplayName      string    `json:"displayName"`
	Phone            string    `json:"phone"`
	MarketingConsent bool      `json:"marketingConsent"`
	UpdatedAt        time.Time `json:"updatedAt"`
}

var (
	mu       sync.RWMutex
	profiles = make(map[string]Profile)
)

func main() {
	mux := http.NewServeMux()
	mux.HandleFunc("/health", common.HealthHandler("user-service", "user_db"))

	mux.HandleFunc("/api/v1/users/profile", func(w http.ResponseWriter, r *http.Request) {
		userID := r.Header.Get("X-User-Id")
		if userID == "" {
			common.WriteJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
			return
		}
		if r.Method == http.MethodGet {
			mu.RLock()
			p, ok := profiles[userID]
			mu.RUnlock()
			if !ok {
				common.WriteJSON(w, http.StatusNotFound, map[string]string{"error": "profile_not_found"})
				return
			}
			common.WriteJSON(w, http.StatusOK, p)
			return
		}
		if r.Method == http.MethodPut {
			var next Profile
			if err := json.NewDecoder(r.Body).Decode(&next); err != nil {
				common.WriteJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid_json"})
				return
			}
			next.UserID = userID
			next.UpdatedAt = time.Now().UTC()
			mu.Lock()
			profiles[userID] = next
			mu.Unlock()
			common.WriteJSON(w, http.StatusOK, next)
			return
		}
		common.WriteJSON(w, http.StatusMethodNotAllowed, map[string]string{"error": "method_not_allowed"})
	})

	_ = common.StartServiceHTTPServer(context.Background(), "user-service", "8082", mux)
}
