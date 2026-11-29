package main

import (
	"fmt"
	"os"
	"strconv"
	"strings"
)

// Values are seconds where indicated. Zero disables each login budget independently.
type serverOptions struct {
	MySQLMaxOpen       int      `json:"mysql_max_open_conns"`
	MySQLMaxIdle       int      `json:"mysql_max_idle_conns"`
	MySQLIdleSeconds   int      `json:"mysql_conn_max_idle_seconds"`
	LoginWindowSeconds int      `json:"login_window_seconds"`
	LoginIPLimit       int      `json:"login_ip_limit"`
	LoginAccountLimit  int      `json:"login_account_limit"`
	AllowedOrigins     []string `json:"allowed_origins"`
}

func defaultServerOptions() serverOptions {
	return serverOptions{MySQLMaxOpen: 25, MySQLMaxIdle: 10, MySQLIdleSeconds: 300,
		LoginWindowSeconds: 60, LoginIPLimit: 120, LoginAccountLimit: 30}
}

func (o *serverOptions) applyEnvironment() error {
	for key, field := range map[string]*int{
		"MYSQL_MAX_OPEN_CONNS": &o.MySQLMaxOpen, "MYSQL_MAX_IDLE_CONNS": &o.MySQLMaxIdle,
		"MYSQL_CONN_MAX_IDLE_SECONDS": &o.MySQLIdleSeconds, "LOGIN_WINDOW_SECONDS": &o.LoginWindowSeconds,
		"LOGIN_IP_LIMIT": &o.LoginIPLimit, "LOGIN_ACCOUNT_LIMIT": &o.LoginAccountLimit,
	} {
		if value := env("TM_BACKEND_"+key, ""); value != "" {
			n, err := strconv.Atoi(value)
			if err != nil {
				return fmt.Errorf("invalid integer for TM_BACKEND_%s", key)
			}
			*field = n
		}
		if *field < 0 {
			return fmt.Errorf("%s must be nonnegative", key)
		}
	}
	// Migrations hold an advisory lock on one connection while executing on another.
	if o.MySQLMaxOpen < 2 {
		return fmt.Errorf("mysql_max_open_conns must be at least 2 for migrations")
	}
	const maxDurationSeconds = (1<<63 - 1) / 1_000_000_000
	if o.LoginWindowSeconds == 0 || int64(o.LoginWindowSeconds) > maxDurationSeconds || int64(o.MySQLIdleSeconds) > maxDurationSeconds {
		return fmt.Errorf("invalid login window or MySQL idle duration")
	}
	if value, ok := os.LookupEnv("TM_BACKEND_ALLOWED_ORIGINS"); ok {
		o.AllowedOrigins = nil
		if strings.TrimSpace(value) != "" {
			o.AllowedOrigins = strings.Split(value, ",")
		}
	}
	for i, origin := range o.AllowedOrigins {
		o.AllowedOrigins[i] = strings.TrimSpace(origin)
		if o.AllowedOrigins[i] == "" {
			return fmt.Errorf("allowed_origins contains an empty origin")
		}
	}
	return nil
}
