package main

import (
	"context"
	"sync"
	"time"
)

type healthCache struct {
	mu      sync.Mutex
	value   map[string]any
	expires time.Time
	loading chan struct{}
}

func (a *app) healthStorageSummary(ctx context.Context) map[string]any {
	if a.db == nil {
		return nil
	}
	cache := &a.health
	cache.mu.Lock()
	if time.Now().Before(cache.expires) {
		value := cache.value
		cache.mu.Unlock()
		return value
	}
	if loading := cache.loading; loading != nil {
		cache.mu.Unlock()
		select {
		case <-loading:
			cache.mu.Lock()
			defer cache.mu.Unlock()
			return cache.value
		case <-ctx.Done():
			return nil
		}
	}
	cache.loading = make(chan struct{})
	cache.mu.Unlock()
	// A caller disconnecting must not cancel the shared, time-bounded count.
	value := a.loadStorageSummary(context.WithoutCancel(ctx))
	cache.mu.Lock()
	cache.value = value
	cache.expires = time.Now().Add(15 * time.Second)
	close(cache.loading)
	cache.loading = nil
	cache.mu.Unlock()
	return value
}
