package main

import (
	"context"
	"strings"
	"time"
)

// One broadcast shares the task-to-project map across accounts. Permission
// lookups are local to one account's filter pass, then discarded.
type broadcastVisibility struct {
	q              sqlRunner
	taskIDs        map[string][]string
	projectsByTask map[string]map[string]string
}

func newBroadcastVisibility(q sqlRunner, payload mutationDeltaResponse) *broadcastVisibility {
	v := &broadcastVisibility{q: q, taskIDs: map[string][]string{}, projectsByTask: map[string]map[string]string{}}
	collect := func(row businessRow) {
		if row.Entity == "daily_plan" {
			v.taskIDs[row.WorkspaceID] = append(v.taskIDs[row.WorkspaceID], businessReferencedTaskIDs(row)...)
		} else if businessProjectID(row) == "" {
			if id := businessTaskID(row); id != "" {
				v.taskIDs[row.WorkspaceID] = append(v.taskIDs[row.WorkspaceID], id)
			}
		}
	}
	for _, row := range payload.Rows {
		collect(row)
	}
	for _, item := range payload.Deleted {
		collect(item.preimage)
	}
	return v
}

func (v *broadcastVisibility) taskProjects(ctx context.Context, workspace string) map[string]string {
	if projects, ok := v.projectsByTask[workspace]; ok {
		return projects
	}
	projects := map[string]string{}
	v.projectsByTask[workspace] = projects
	ids := teamUniqueStrings(v.taskIDs[workspace])
	for start := 0; start < len(ids); start += businessQueryBatch {
		batch := ids[start:min(start+businessQueryBatch, len(ids))]
		// Return the requested spelling so lookup retains MySQL's identifier collation.
		args := []any{}
		for _, id := range batch {
			args = append(args, id)
		}
		args = append(args, workspace)
		requested := "SELECT ? AS id" + strings.Repeat(" UNION ALL SELECT ?", len(batch)-1)
		rows, err := v.q.QueryContext(ctx, "SELECT refs.id,t.core_project_id FROM ("+requested+") refs JOIN business_tasks t ON t.id=refs.id WHERE t.workspace_id=? AND t.core_project_id IS NOT NULL", args...)
		if err != nil {
			break
		}
		for rows.Next() {
			var task, project string
			if err = rows.Scan(&task, &project); err != nil {
				break
			}
			projects[task] = project
		}
		rows.Close()
		if err != nil || rows.Err() != nil {
			break
		}
	}
	return projects
}

type workspaceGrant struct {
	full     bool
	projects map[string]bool
}

func (v *broadcastVisibility) grant(ctx context.Context, workspace, account string) workspaceGrant {
	_, full, err := mysqlWorkspaceVisibleToAccount(ctx, v.q, account, workspace)
	if err == nil && full {
		return workspaceGrant{full: true}
	}
	ids, err := teamProjectIDsForAccount(ctx, v.q, workspace, account)
	if err != nil {
		return workspaceGrant{}
	}
	projects := map[string]bool{}
	for _, id := range ids {
		projects[id] = true
	}
	return workspaceGrant{projects: projects}
}

func (v *broadcastVisibility) filterDelta(source, account string, payload mutationDeltaResponse) mutationDeltaResponse {
	result := payload
	result.Rows, result.Deleted = nil, nil
	if source != account || account == "" {
		result.Settings = map[string]any{}
	}
	if account == "" {
		return result
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	grants := map[string]workspaceGrant{}
	visible := func(row businessRow) bool {
		if strings.TrimSpace(row.WorkspaceID) == "" || row.Entity == "reward_state" {
			return row.AccountID == account
		}
		g, ok := grants[row.WorkspaceID]
		if !ok {
			g = v.grant(ctx, row.WorkspaceID, account)
			grants[row.WorkspaceID] = g
		}
		if g.full {
			return true
		}
		if g.projects == nil {
			return false
		}
		if id := businessProjectID(row); id != "" {
			return g.projects[id]
		}
		if row.Entity == "daily_plan" {
			if row.AccountID == account {
				return true
			}
			for _, task := range businessReferencedTaskIDs(row) {
				if g.projects[v.taskProjects(ctx, row.WorkspaceID)[strings.TrimSpace(task)]] {
					return true
				}
			}
			return false
		}
		if task := businessTaskID(row); task != "" {
			return g.projects[v.taskProjects(ctx, row.WorkspaceID)[strings.TrimSpace(task)]]
		}
		return row.AccountID == account
	}
	for _, row := range payload.Rows {
		if visible(row) {
			result.Rows = append(result.Rows, row)
		}
	}
	for _, item := range payload.Deleted {
		if visible(item.preimage) {
			result.Deleted = append(result.Deleted, item)
		}
	}
	return result
}
