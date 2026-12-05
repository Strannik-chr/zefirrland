package main

import (
	"context"
	"encoding/json"
	"net/http"
	"sync"

	"github.com/zefirelle/platform/pkg/common"
)

type CourseItem struct {
	ID           string `json:"id"`
	Slug         string `json:"slug"`
	Title        string `json:"title"`
	PriceKopecks int64  `json:"priceKopecks"`
	Status       string `json:"status"`
}

var (
	mu      sync.RWMutex
	courses = map[string]CourseItem{
		"course_zefir_floristry_foundation": {
			ID:           "course_zefir_floristry_foundation",
			Slug:         "iskusstvo-zefirnoy-floristiki",
			Title:        "Искусство зефирной флористики: полный базовый курс",
			PriceKopecks: 1890000,
			Status:       "published",
		},
		"course_author_bouquets_master": {
			ID:           "course_author_bouquets_master",
			Slug:         "avtorskie-zefirnye-bukety",
			Title:        "Авторские зефирные букеты и сезонные коллекции",
			PriceKopecks: 2490000,
			Status:       "published",
		},
	}
)

func main() {
	mux := http.NewServeMux()
	mux.HandleFunc("/health", common.HealthHandler("course-service", "course_db"))

	mux.HandleFunc("/api/v1/courses/", func(w http.ResponseWriter, r *http.Request) {
		if r.Method == http.MethodGet {
			mu.RLock()
			list := make([]CourseItem, 0, len(courses))
			for _, c := range courses {
				list = append(list, c)
			}
			mu.RUnlock()
			common.WriteJSON(w, http.StatusOK, map[string]any{"items": list})
			return
		}
		if r.Method == http.MethodPost {
			var item CourseItem
			if err := json.NewDecoder(r.Body).Decode(&item); err != nil || item.ID == "" {
				common.WriteJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid_course"})
				return
			}
			mu.Lock()
			courses[item.ID] = item
			mu.Unlock()
			common.WriteJSON(w, http.StatusCreated, item)
			return
		}
		common.WriteJSON(w, http.StatusMethodNotAllowed, map[string]string{"error": "method_not_allowed"})
	})

	_ = common.StartServiceHTTPServer(context.Background(), "course-service", "8083", mux)
}
