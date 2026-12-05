package main

import (
	"context"
	"net/http"
	"net/http/httputil"
	"net/url"
	"os"
	"strings"
	"sync"
	"time"

	"github.com/zefirelle/platform/pkg/common"
)

type rateBucket struct {
	count   int
	resetAt time.Time
}

var (
	rlMu      sync.Mutex
	rlBuckets = make(map[string]*rateBucket)
)

func allowRate(ip string, limit int, window time.Duration) bool {
	rlMu.Lock()
	defer rlMu.Unlock()
	now := time.Now()
	b, ok := rlBuckets[ip]
	if !ok || now.After(b.resetAt) {
		rlBuckets[ip] = &rateBucket{count: 1, resetAt: now.Add(window)}
		return true
	}
	b.count++
	return b.count <= limit
}

func reverseProxyOrStatus(targetEnv, defaultURL, serviceName string) http.HandlerFunc {
	rawURL := os.Getenv(targetEnv)
	if rawURL == "" {
		rawURL = defaultURL
	}
	parsed, err := url.Parse(rawURL)
	if err != nil {
		return common.HealthHandler(serviceName, "gateway_route")
	}
	proxy := httputil.NewSingleHostReverseProxy(parsed)
	return func(w http.ResponseWriter, r *http.Request) {
		ip := r.RemoteAddr
		if !allowRate(ip, 120, time.Minute) {
			common.WriteJSON(w, http.StatusTooManyRequests, map[string]any{
				"error": map[string]string{
					"code":    "RATE_LIMIT_EXCEEDED",
					"message": "Превышен лимит запросов к API Gateway.",
				},
			})
			return
		}
		traceID := r.Header.Get("X-Trace-Id")
		if traceID == "" {
			traceID = common.NewTraceID()
		}
		r.Header.Set("X-Trace-Id", traceID)
		w.Header().Set("X-Trace-Id", traceID)
		proxy.ServeHTTP(w, r)
	}
}

func main() {
	mux := http.NewServeMux()
	mux.HandleFunc("/health", common.HealthHandler("api-gateway", "stateless_edge"))
	mux.HandleFunc("/ready", common.HealthHandler("api-gateway", "stateless_edge"))

	routes := map[string][2]string{
		"/api/v1/auth/":          {"AUTH_SERVICE_URL", "http://auth-service:8081"},
		"/api/v1/users/":         {"USER_SERVICE_URL", "http://user-service:8082"},
		"/api/v1/courses/":       {"COURSE_SERVICE_URL", "http://course-service:8083"},
		"/api/v1/learning/":      {"LEARNING_SERVICE_URL", "http://learning-service:8084"},
		"/api/v1/orders/":        {"ORDER_SERVICE_URL", "http://order-service:8085"},
		"/api/v1/payments/":      {"PAYMENT_SERVICE_URL", "http://payment-service:8086"},
		"/api/v1/enrollments/":   {"ENROLLMENT_SERVICE_URL", "http://enrollment-service:8087"},
		"/api/v1/video/":         {"VIDEO_SERVICE_URL", "http://video-service:8088"},
		"/api/v1/media/":         {"MEDIA_SERVICE_URL", "http://media-service:8089"},
		"/api/v1/notifications/": {"NOTIFICATION_SERVICE_URL", "http://notification-service:8090"},
		"/api/v1/admin/":         {"ADMIN_SERVICE_URL", "http://admin-service:8091"},
	}

	for prefix, cfg := range routes {
		svcName := strings.Trim(prefix, "/")
		mux.HandleFunc(prefix, reverseProxyOrStatus(cfg[0], cfg[1], svcName))
	}

	_ = common.StartServiceHTTPServer(context.Background(), "api-gateway", "8080", mux)
}
