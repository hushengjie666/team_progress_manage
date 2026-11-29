package main

import (
	"database/sql"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/DATA-DOG/go-sqlmock"
	"github.com/gorilla/websocket"
)

func TestHealthStorageCacheAndProbe(t *testing.T) {
	a, m := mockApp(t)
	a.cfg.mysqlDSN = "user@tcp(localhost)/sample"
	counts := func(n int) {
		for _, spec := range businessEntityTables {
			m.ExpectQuery("SELECT COUNT.*FROM " + spec.table + "$").WillDelayFor(time.Millisecond).WillReturnRows(sqlmock.NewRows([]string{"count"}).AddRow(n))
		}
	}
	counts(2)
	want := map[string]any{"driver": "mysql", "database": "sample", "business_projects": 2, "business_tasks": 2, "business_rows": 2 * len(businessEntityTables)}
	var wg sync.WaitGroup
	for i := 0; i < 32; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			if got := a.healthStorageSummary(t.Context()); !reflect.DeepEqual(got, want) {
				t.Errorf("summary=%v", got)
			}
		}()
	}
	wg.Wait()
	if !reflect.DeepEqual(a.healthStorageSummary(t.Context()), want) {
		t.Fatal("cached summary changed")
	}
	a.health.expires = time.Now().Add(-time.Second)
	counts(3)
	if a.healthStorageSummary(t.Context())["business_tasks"] != 3 {
		t.Fatal("expired summary was reused")
	}
	for _, status := range []int{200, 503} {
		ping := m.ExpectPing()
		if status == 503 {
			ping.WillReturnError(errors.New("unavailable"))
		}
		w := httptest.NewRecorder()
		a.handleHealth(w, httptest.NewRequest("GET", "/health?probe=1", nil))
		if w.Code != status || strings.Contains(w.Body.String(), "business_rows") {
			t.Fatalf("probe %d: %s", w.Code, w.Body.String())
		}
	}
}

func TestLoginBudgetsAndWindowRecovery(t *testing.T) {
	a, m := mockApp(t)
	a.cfg.LoginIPLimit = 4
	a.cfg.LoginAccountLimit = 3
	login := func(ip, email string, want int) {
		t.Helper()
		if want == 401 {
			m.ExpectQuery("FROM accounts WHERE email").WithArgs(normalizeEmail(email)).WillReturnError(sql.ErrNoRows)
		}
		r := httptest.NewRequest("POST", "/auth/login", strings.NewReader(fmt.Sprintf(`{"email":%q,"device_id":"test","password":"invalid"}`, email)))
		r.RemoteAddr = ip
		w := httptest.NewRecorder()
		a.handleLogin(w, r)
		if w.Code != want {
			t.Fatalf("login returned %d, want %d", w.Code, want)
		}
	}
	for i := 0; i < 3; i++ {
		login("127.0.0.1:123", "test@example.com", 401)
	}
	login("127.0.0.2:123", "TEST@example.com", 429)
	login("127.0.0.1:124", "other@example.com", 401)
	login("127.0.0.1:125", "third@example.com", 429)
	a.logins.expires = time.Now()
	login("127.0.0.2:123", "test@example.com", 401)
	if len(a.logins.ips) != 1 || len(a.logins.accounts) != 1 {
		t.Fatal("expired buckets retained")
	}
	a.cfg.LoginAccountLimit = 0
	a.cfg.LoginIPLimit = 0
	for i := 0; i < 6; i++ {
		login("127.0.0.1:123", "test@example.com", 401)
	}
}

func TestOriginPolicyHTTPAndWebSocket(t *testing.T) {
	for _, configured := range []bool{true, false} {
		a := testApp(t)
		if configured {
			a.cfg.AllowedOrigins = []string{"tauri://localhost"}
		}
		h := withCORS(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { w.WriteHeader(200) }), a.cfg.AllowedOrigins...)
		s := httptest.NewServer(http.HandlerFunc(a.handleRealtimeEvents))
		for _, origin := range []string{"https://other.example", "tauri://localhost", ""} {
			allowed := !configured || origin != "https://other.example"
			headers := http.Header{}
			if origin != "" {
				headers.Set("Origin", origin)
			}
			r := httptest.NewRequest("OPTIONS", "/health", nil)
			r.Header = headers
			w := httptest.NewRecorder()
			h.ServeHTTP(w, r)
			if allowed && w.Code != 204 || !allowed && (w.Code != 403 || w.Header().Get("Access-Control-Allow-Origin") != "") {
				t.Fatalf("CORS %q returned %d", origin, w.Code)
			}
			ticket, _ := a.realtime.issueTicket(authContext{AccountID: "a"})
			c, response, err := websocket.DefaultDialer.Dial("ws"+strings.TrimPrefix(s.URL, "http")+"?ticket="+ticket, headers)
			if allowed {
				if err != nil {
					t.Fatal(err)
				}
				c.Close()
			} else if err == nil || response.StatusCode != 403 {
				t.Fatalf("unexpected handshake: %v", err)
			}
		}
		s.Close()
	}
}

func TestServerOptionFileAndEnvironment(t *testing.T) {
	path := filepath.Join(t.TempDir(), "options.json")
	if err := os.WriteFile(path, []byte(`{}`), 0600); err != nil {
		t.Fatal(err)
	}
	cfg := defaultConfig()
	if err := applyConfigFile(&cfg, path); err != nil || !reflect.DeepEqual(cfg.serverOptions, defaultServerOptions()) {
		t.Fatal("old config lost defaults", err)
	}
	if err := os.WriteFile(path, []byte(`{"mysql_max_open_conns":14,"mysql_max_idle_conns":0,"mysql_conn_max_idle_seconds":8,"login_ip_limit":0,"login_account_limit":4,"allowed_origins":["tauri://localhost"]}`), 0600); err != nil {
		t.Fatal(err)
	}
	if err := applyConfigFile(&cfg, path); err != nil {
		t.Fatal(err)
	}
	t.Setenv("TM_BACKEND_LOGIN_ACCOUNT_LIMIT", "6")
	t.Setenv("TM_BACKEND_ALLOWED_ORIGINS", "https://test.example, tauri://localhost")
	if err := cfg.applyEnvironment(); err != nil {
		t.Fatal(err)
	}
	if cfg.MySQLMaxOpen != 14 || cfg.MySQLMaxIdle != 0 || cfg.MySQLIdleSeconds != 8 || cfg.LoginIPLimit != 0 || cfg.LoginAccountLimit != 6 || !reflect.DeepEqual(cfg.AllowedOrigins, []string{"https://test.example", "tauri://localhost"}) {
		t.Errorf("options = %+v", cfg.serverOptions)
	}
}

func TestConfiguredMySQLPool(t *testing.T) {
	dsn, cleanup := mysqlTestDSN(t)
	defer cleanup()
	cfg := defaultConfig()
	cfg.mysqlDSN = dsn
	cfg.MySQLMaxOpen = 7
	cfg.MySQLMaxIdle = 0
	db, err := openConfiguredMySQLDB(cfg)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if stats := db.Stats(); stats.MaxOpenConnections != 7 || stats.Idle != 0 {
		t.Fatalf("pool=%+v", stats)
	}
}
