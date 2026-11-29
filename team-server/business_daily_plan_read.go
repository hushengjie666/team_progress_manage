package main

import "context"

// Select only IDs first. Hydrate each matching plan and its relations once, even
// when it matches several task batches or both committed and suggested tasks.
func businessLoadDailyPlanRowsForProjects(ctx context.Context, q sqlRunner, workspaceID string, taskIDs []string, accountID string) ([]businessRow, error) {
	ids := []string{}
	collect := func(query string, args ...any) error {
		rows, err := q.QueryContext(ctx, query, args...)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var id string
			if err := rows.Scan(&id); err != nil {
				return err
			}
			ids = append(ids, id)
		}
		return rows.Err()
	}
	if err := collect("SELECT id FROM business_daily_plans WHERE workspace_id=? AND (account_id=? OR (account_id IS NULL AND ?=''))", workspaceID, accountID, accountID); err != nil {
		return nil, err
	}
	taskIDs = teamUniqueStrings(taskIDs)
	references := make(map[string]bool, len(taskIDs))
	for _, id := range taskIDs {
		references[id] = true
	}
	for start := 0; start < len(taskIDs); start += businessQueryBatch {
		batch := taskIDs[start:min(start+businessQueryBatch, len(taskIDs))]
		in := " IN (" + teamPlaceholders(len(batch)) + ")"
		// The taskId extension and relation strings follow the same whitespace
		// normalization as businessReferencedTaskIDs.
		queries := []string{
			"SELECT id FROM business_daily_plans WHERE workspace_id=? AND REGEXP_REPLACE(task_id,'^[[:space:]]+|[[:space:]]+$','')" + in,
			"SELECT DISTINCT parent_id FROM daily_plan_committed_tasks WHERE workspace_id=? AND REGEXP_REPLACE(core_value,'^[[:space:]]+|[[:space:]]+$','')" + in,
			"SELECT DISTINCT parent_id FROM daily_plan_suggested_tasks WHERE workspace_id=? AND REGEXP_REPLACE(core_value,'^[[:space:]]+|[[:space:]]+$','')" + in,
		}
		args := workspaceQueryArgs(workspaceID, batch)
		for _, query := range queries {
			if err := collect(query, args...); err != nil {
				return nil, err
			}
		}
	}
	spec, _ := businessTableForEntity("daily_plan")
	rows, err := businessLoadRowsByColumn(ctx, q, spec, workspaceID, "id", ids)
	if err != nil {
		return nil, err
	}
	result := []businessRow{}
	for _, row := range rows {
		if row.AccountID == accountID {
			result = append(result, row)
			continue
		}
		// MySQL collations can match more broadly than Go identifier equality.
		for _, id := range businessReferencedTaskIDs(row) {
			if references[id] {
				result = append(result, row)
				break
			}
		}
	}
	return result, nil
}
