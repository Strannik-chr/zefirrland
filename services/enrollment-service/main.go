package main

import (
	"context"
	"encoding/json"
	"net/http"
	"sync"
	"time"

	"github.com/zefirelle/platform/pkg/common"
)

type EnrollmentRecord struct {
	ID        string    `json:"id"`
	UserID    string    `json:"userId"`
	CourseID  string    `json:"courseId"`
	OrderID   string    `json:"orderId"`
	Status    string    `json:"status"`
	GrantedBy string    `json:"grantedBy"`
	GrantedAt time.Time `json:"grantedAt"`
}

var (
	mu          sync.RWMutex
	enrollments = make(map[string]EnrollmentRecord)
	inbox       = common.NewIdempotentInbox()
)

func main() {
	mux := http.NewServeMux()
	mux.HandleFunc("/health", common.HealthHandler("enrollment-service", "enrollment_db"))

	// Idempotent consumer endpoint for payment.succeeded / payment.refunded Saga events
	mux.HandleFunc("/api/v1/enrollments/events", func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			common.WriteJSON(w, http.StatusMethodNotAllowed, map[string]string{"error": "method_not_allowed"})
			return
		}
		var evt struct {
			EventID    string `json:"eventId"`
			RoutingKey string `json:"routingKey"`
			UserID     string `json:"userId"`
			CourseID   string `json:"courseId"`
			OrderID    string `json:"orderId"`
		}
		if err := json.NewDecoder(r.Body).Decode(&evt); err != nil || evt.EventID == "" || evt.UserID == "" || evt.CourseID == "" {
			common.WriteJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid_event"})
			return
		}

		if !inbox.TryAcquire(evt.EventID) {
			common.WriteJSON(w, http.StatusOK, map[string]any{"duplicate": true, "eventId": evt.EventID})
			return
		}

		detKey := evt.UserID + "_" + evt.CourseID
		status := "active"
		if evt.RoutingKey == "payment.refunded" {
			status = "revoked"
		}

		rec := EnrollmentRecord{
			ID:        detKey,
			UserID:    evt.UserID,
			CourseID:  evt.CourseID,
			OrderID:   evt.OrderID,
			Status:    status,
			GrantedBy: "payment_saga",
			GrantedAt: time.Now().UTC(),
		}

		mu.Lock()
		enrollments[detKey] = rec
		mu.Unlock()

		common.WriteJSON(w, http.StatusOK, map[string]any{
			"duplicate":  false,
			"enrollment": rec,
		})
	})

	// Access check endpoint called by Video Service before issuing playback tokens
	mux.HandleFunc("/api/v1/enrollments/check", func(w http.ResponseWriter, r *http.Request) {
		userID := r.URL.Query().Get("userId")
		courseID := r.URL.Query().Get("courseId")
		detKey := userID + "_" + courseID

		mu.RLock()
		rec, ok := enrollments[detKey]
		mu.RUnlock()

		allowed := ok && rec.Status == "active"
		common.WriteJSON(w, http.StatusOK, map[string]any{
			"allowed":      allowed,
			"enrollmentId": detKey,
		})
	})

	_ = common.StartServiceHTTPServer(context.Background(), "enrollment-service", "8087", mux)
}
