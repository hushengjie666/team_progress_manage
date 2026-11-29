package main

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/gorilla/websocket"
)

func TestDisconnectStopsWriterDuringBroadcast(t *testing.T) {
	hub := testApp(t).realtime
	const clients = 16
	attached := make(chan struct{}, clients)
	exited := make(chan struct{}, clients)
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		socket, err := realtimeUpgrader.Upgrade(w, r, nil)
		if err != nil {
			t.Error(err)
			return
		}
		c := &realtimeConnection{auth: authContext{AccountID: "a"}, socket: socket, done: make(chan struct{}), send: make(chan realtimeEvent, 64)}
		hub.add(c)
		go func() { hub.writeLoop(c); exited <- struct{}{} }()
		attached <- struct{}{}
		hub.readLoop(c)
		hub.remove(c)
	}))
	defer server.Close()
	connect := func() *websocket.Conn {
		ws, _, err := websocket.DefaultDialer.Dial("ws"+strings.TrimPrefix(server.URL, "http"), nil)
		if err != nil {
			t.Fatal(err)
		}
		<-attached
		return ws
	}
	waitForExit := func() {
		t.Helper()
		select {
		case <-exited:
		case <-time.After(500 * time.Millisecond):
			t.Fatal("writer remained after disconnect")
		}
	}
	// No writes or pings can wake an idle writer within this deadline.
	connect().Close()
	waitForExit()
	sockets := make([]*websocket.Conn, clients)
	for i := range sockets {
		sockets[i] = connect()
	}
	var workers sync.WaitGroup
	for i := 0; i < 8; i++ {
		workers.Add(1)
		go func() {
			defer workers.Done()
			for j := 0; j < 128; j++ {
				hub.broadcast(authContext{AccountID: "a"}, mutationDeltaResponse{Settings: map[string]any{"a": 1}})
			}
		}()
	}
	for _, ws := range sockets {
		ws.Close()
	}
	for range sockets {
		waitForExit()
	}
	workers.Wait()
}
