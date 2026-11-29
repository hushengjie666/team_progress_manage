package main

import (
	"crypto/sha256"
	"net"
	"sync"
	"time"
)

type loginLimiter struct {
	mu       sync.Mutex
	expires  time.Time
	ips      map[string]int
	accounts map[[32]byte]int
}

func (l *loginLimiter) allow(addr, email string, options serverOptions, now time.Time) bool {
	if options.LoginIPLimit == 0 && options.LoginAccountLimit == 0 {
		return true
	}
	ip, _, err := net.SplitHostPort(addr)
	if err != nil {
		ip = addr
	}
	account := sha256.Sum256([]byte(email))
	l.mu.Lock()
	defer l.mu.Unlock()
	if !now.Before(l.expires) {
		l.ips = make(map[string]int)
		l.accounts = make(map[[32]byte]int)
		l.expires = now.Add(time.Duration(options.LoginWindowSeconds) * time.Second)
	}
	if options.LoginIPLimit > 0 {
		if l.ips[ip] >= options.LoginIPLimit {
			return false
		}
		l.ips[ip]++
	}
	if options.LoginAccountLimit > 0 {
		if l.accounts[account] >= options.LoginAccountLimit {
			return false
		}
		l.accounts[account]++
	}
	return true
}
