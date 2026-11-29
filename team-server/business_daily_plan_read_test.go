package main

import (
	"encoding/json"
	"fmt"
	"reflect"
	"testing"
)

func TestDailyPlanProjectQueryBatches(t *testing.T) {
	api := mysqlSeededApp(t)
	ctx := t.Context()
	tx, err := api.db.BeginTx(ctx, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback()
	plans := []struct{ id, owner, data string }{
		{"own", "a", `{}`}, {"direct", "b", `{"taskId":"first"}`}, {"suggested", "b", `{"suggestedTaskIds":["last"]}`},
		{"both", "b", `{"suggestedTaskIds":["last"],"committedTaskIds":[" first "]}`}, {"foreign", "b", `{"committedTaskIds":["FIRST"]}`}, {"unrelated", "b", `{}`},
	}
	for _, p := range plans {
		err := businessCreateRow(ctx, tx, businessRow{Entity: "daily_plan", WorkspaceID: "workspace_test", AccountID: p.owner, ID: p.id, UpdatedAt: "2026-01-01", Payload: json.RawMessage(p.data)})
		if err != nil {
			t.Fatal(err)
		}
	}
	ids := []string{"first"}
	for i := 0; i < businessQueryBatch; i++ {
		ids = append(ids, fmt.Sprint(i))
	}
	ids = append(ids, "last", "first")
	got, err := businessLoadDailyPlanRowsForProjects(ctx, tx, "workspace_test", ids, "a")
	if err != nil {
		t.Fatal(err)
	}
	want := map[string]int{"own": 1, "direct": 1, "suggested": 1, "both": 1}
	counts := map[string]int{}
	for _, r := range got {
		counts[r.ID]++
	}
	if !reflect.DeepEqual(counts, want) {
		t.Fatalf("plans=%v", counts)
	}
	got, err = businessLoadDailyPlanRowsForProjects(ctx, tx, "workspace_test", nil, "a")
	if err != nil || len(got) != 1 || got[0].ID != "own" {
		t.Fatalf("own-only plans=%v err=%v", got, err)
	}
}
