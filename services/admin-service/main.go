package main

import (
	"context"
	"encoding/json"
	"net/http"
	"sync"
	"time"

	"github.com/zefirelle/platform/pkg/common"
)

type AuditEntry struct {
	ID         string    `json:"id"`
	ActorID    string    `json:"actorId"`
	ActorEmail string    `json:"actorEmail"`
	Action     string    `json:"action"`
	TargetType string    `json:"targetType"`
	TargetID   string    `json:"targetId"`
	Details    string    `json:"details"`
	CreatedAt  time.Time `json:"createdAt"`
}

var (
	mu   sync.RWMutex
	logs = make([]AuditEntry, 0)
)

func main() {
	mux := http.NewServeMux()
	mux.HandleFunc("/health", common.HealthHandler("admin-service", "admin_db"))

	mux.HandleFunc("/api/v1/admin/audit", func(w http.ResponseWriter, r *http.Request) {
		role := r.Header.Get("X-User-Role")
		if role != "admin" && role != "superadmin" {
			common.WriteJSON(w, http.StatusForbidden, map[string]string{"error": "admin_role_required"})
			return
		}
		if r.Method == http.MethodPost {
			var entry AuditEntry
			if err := json.NewDecoder(r.Body).Decode(&entry); err != nil || entry.Action == "" {
				common.WriteJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid_audit_entry"})
				return
			}
			entry.ID = "aud_" + common.NewTraceID()[:12]
			entry.CreatedAt = time.Now().UTC()
			mu.Lock()
			logs = append(logs, entry)
			mu.Unlock()
			common.WriteJSON(w, http.StatusCreated, entry)
			return
		}
		mu.RLock()
		out := make([]AuditEntry, len(logs))
		copy(out, logs)
		mu.RUnlock()
		common.WriteJSON(w, http.StatusOK, map[string]any{"items": out})
	})

	_ = common.StartServiceHTTPServer(context.Background(), "admin-service", "8091", mux)
}
