package main

import (
	"context"
	"encoding/json"
	"net/http"
	"sync"
	"time"

	"github.com/zefirelle/platform/pkg/common"
)

type LessonProgress struct {
	UserID              string    `json:"userId"`
	CourseID            string    `json:"courseId"`
	LessonID            string    `json:"lessonId"`
	Completed           bool      `json:"completed"`
	LastPositionSeconds int       `json:"lastPositionSeconds"`
	UpdatedAt           time.Time `json:"updatedAt"`
}

var (
	mu       sync.RWMutex
	progress = make(map[string]LessonProgress)
)

func main() {
	mux := http.NewServeMux()
	mux.HandleFunc("/health", common.HealthHandler("learning-service", "learning_db"))

	mux.HandleFunc("/api/v1/learning/progress", func(w http.ResponseWriter, r *http.Request) {
		userID := r.Header.Get("X-User-Id")
		if userID == "" {
			common.WriteJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
			return
		}
		if r.Method == http.MethodPost {
			var p LessonProgress
			if err := json.NewDecoder(r.Body).Decode(&p); err != nil || p.LessonID == "" {
				common.WriteJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid_payload"})
				return
			}
			p.UserID = userID
			p.UpdatedAt = time.Now().UTC()
			key := userID + "_" + p.LessonID
			mu.Lock()
			progress[key] = p
			mu.Unlock()
			common.WriteJSON(w, http.StatusOK, p)
			return
		}
		mu.RLock()
		items := []LessonProgress{}
		for _, item := range progress {
			if item.UserID == userID {
				items = append(items, item)
			}
		}
		mu.RUnlock()
		common.WriteJSON(w, http.StatusOK, map[string]any{"items": items})
	})

	_ = common.StartServiceHTTPServer(context.Background(), "learning-service", "8084", mux)
}
