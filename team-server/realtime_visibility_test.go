package main

import (
	"database/sql"
	"encoding/json"
	"reflect"
	"strconv"
	"testing"

	"github.com/DATA-DOG/go-sqlmock"
)

func mockApp(t *testing.T) (*app, sqlmock.Sqlmock) {
	t.Helper()
	db, m, err := sqlmock.New(sqlmock.MonitorPingsOption(true))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if err := m.ExpectationsWereMet(); err != nil {
			t.Error(err)
		}
		db.Close()
	})
	return newApp(defaultConfig(), db), m
}

func TestRealtimeBroadcastQueryBudgetAndPermissions(t *testing.T) {
	a, m := mockApp(t)
	m.MatchExpectationsInOrder(false)
	workspace := "w"
	for _, account := range []string{"member", "project", "outsider"} {
		m.ExpectQuery("FROM workspaces WHERE id").WithArgs(workspace).WillReturnRows(sqlmock.NewRows([]string{"id", "name", "type", "owner", "created", "updated"}).AddRow(workspace, "w", "shared", "member", "", ""))
		member := m.ExpectQuery("FROM workspace_memberships WHERE account_id").WithArgs(account, workspace)
		if account == "member" {
			member.WillReturnRows(sqlmock.NewRows([]string{"id", "w", "a", "role", "status", "created", "updated"}).AddRow("m", workspace, account, "member", "active", "", ""))
			continue
		}
		member.WillReturnError(sql.ErrNoRows)
		ids := sqlmock.NewRows([]string{"project_id"})
		if account == "project" {
			ids.AddRow("p")
		}
		m.ExpectQuery("SELECT DISTINCT project_id").WithArgs(workspace, account).WillReturnRows(ids)
	}
	m.ExpectQuery("SELECT refs.id,t.core_project_id").WithArgs("t", workspace).WillReturnRows(sqlmock.NewRows([]string{"task", "project"}).AddRow("t", "p"))
	row := func(entity, id, owner, payload string) businessRow {
		return businessRow{WorkspaceID: workspace, Entity: entity, ID: id, AccountID: owner, Payload: json.RawMessage(payload)}
	}
	payload := mutationDeltaResponse{Settings: map[string]any{"private": true}, Rows: []businessRow{
		row("project", "p", "member", "{}"), row("task", "t", "member", `{"projectId":"p"}`), row("project", "hidden", "member", "{}"),
		row("daily_plan", "plan", "member", `{"suggestedTaskIds":["t"]}`), row("daily_plan", "own", "project", "{}"),
		row("reward_state", "reward", "project", "{}"), row("work_session", "session", "member", `{"taskId":"t"}`),
	}}
	for _, r := range payload.Rows {
		payload.Deleted = append(payload.Deleted, businessDeletedRow{ID: r.ID, preimage: r})
	}
	wants := map[string][]string{"member": {"p", "t", "hidden", "plan", "own", "session"}, "project": {"p", "t", "plan", "own", "reward", "session"}, "outsider": nil}
	for i := 0; i < 12; i++ {
		for account := range wants {
			a.realtime.add(&realtimeConnection{auth: authContext{AccountID: account}, send: make(chan realtimeEvent, 1)})
		}
	}
	a.realtime.broadcast(authContext{AccountID: "project"}, payload)
	for c := range a.realtime.connections {
		want := wants[c.auth.AccountID]
		if len(want) == 0 {
			if len(c.send) != 0 {
				t.Fatal("outsider received delta")
			}
			continue
		}
		select {
		case e := <-c.send:
			var rows, deleted []string
			for _, r := range e.Payload.Rows {
				rows = append(rows, r.ID)
			}
			for _, d := range e.Payload.Deleted {
				deleted = append(deleted, d.ID)
			}
			if !reflect.DeepEqual(rows, want) || !reflect.DeepEqual(deleted, want) || (len(e.Payload.Settings) > 0) != (c.auth.AccountID == "project") {
				t.Fatalf("%s: rows=%v deleted=%v settings=%v", c.auth.AccountID, rows, deleted, e.Payload.Settings)
			}
		default:
			t.Fatalf("missing event for %s", c.auth.AccountID)
		}
	}
	// A second broadcast must query again after membership revocation.
	for c := range a.realtime.connections {
		if c.auth.AccountID != "member" {
			delete(a.realtime.connections, c)
		}
	}
	m.ExpectQuery("FROM workspaces WHERE id").WillReturnError(sql.ErrNoRows)
	m.ExpectQuery("SELECT DISTINCT project_id").WillReturnRows(sqlmock.NewRows([]string{"project_id"}))
	a.realtime.broadcast(authContext{}, mutationDeltaResponse{Rows: payload.Rows[:1]})
	for c := range a.realtime.connections {
		if len(c.send) != 0 {
			t.Fatal("revoked member received project")
		}
	}
}

func TestBroadcastLoadsTaskProjectsInBatches(t *testing.T) {
	a := mysqlSeededApp(t)
	ctx := t.Context()
	tx, err := a.db.BeginTx(ctx, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback()
	for _, id := range []string{"first", "last"} {
		err := businessCreateRow(ctx, tx, businessRow{Entity: "task", ID: id, WorkspaceID: "workspace_test", UpdatedAt: "2026-11-29", Payload: json.RawMessage(`{"projectId":"visible"}`)})
		if err != nil {
			t.Fatal(err)
		}
	}
	ids := []string{"FIRST"}
	for i := 0; i < businessQueryBatch; i++ {
		ids = append(ids, strconv.Itoa(i))
	}
	ids = append(ids, "last")
	raw, err := json.Marshal(map[string]any{"committedTaskIds": ids})
	if err != nil {
		t.Fatal(err)
	}
	v := newBroadcastVisibility(tx, mutationDeltaResponse{Rows: []businessRow{{Entity: "daily_plan", WorkspaceID: "workspace_test", Payload: raw}}})
	got := v.taskProjects(ctx, "workspace_test")
	if got["FIRST"] != "visible" || got["last"] != "visible" || len(got) != 2 {
		t.Fatalf("task projects=%v", got)
	}
}
