package main

import (
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"strings"
)

const (
	baselineSchemaVersion int64 = 1
	latestSchemaVersion   int64 = databaseSchemaVersion
)

type migrationDefinition struct {
	SchemaVersion  int64
	ReleaseVersion string
	FileName       string
	RequiresBackup bool
	RestoreOnly    bool
}

var migrationCatalog = []migrationDefinition{
	{SchemaVersion: 1, ReleaseVersion: "v0.1.2", FileName: "00001_v0_1_2_baseline.sql"},
	{SchemaVersion: 2, ReleaseVersion: "v0.1.3", FileName: "00002_v0_1_3_noop.sql"},
	{SchemaVersion: 3, ReleaseVersion: "v0.2.0", FileName: "00003_v0_2_0_noop.sql"},
	{SchemaVersion: 4, ReleaseVersion: "v0.2.1", FileName: "00004_v0_2_1_noop.sql"},
	{SchemaVersion: 5, ReleaseVersion: "v0.2.2", FileName: "00005_v0_2_2_migration_framework.sql"},
	{SchemaVersion: 6, ReleaseVersion: "v0.2.3", FileName: "00006_v0_2_3_concurrency_guards.sql"},
	{SchemaVersion: 7, ReleaseVersion: "v0.2.4", FileName: "00007_v0_2_4_server_authoritative_domain_api.sql"},
	{SchemaVersion: 8, ReleaseVersion: "v0.2.5", FileName: "00008_v0_2_5_noop.sql"},
	{SchemaVersion: 9, ReleaseVersion: "v0.2.6", FileName: "00009_v0_2_6_noop.sql"},
	{SchemaVersion: 10, ReleaseVersion: "v0.2.7", FileName: "00010_v0_2_7_noop.sql"},
	{SchemaVersion: 11, ReleaseVersion: "v0.2.8", FileName: "00011_v0_2_8_noop.sql"},
	{SchemaVersion: 12, ReleaseVersion: "v0.2.9", FileName: "00012_v0_2_9_noop.sql"},
	{SchemaVersion: 13, ReleaseVersion: "v0.2.10", FileName: "00013_v0_2_10_noop.sql"},
	{SchemaVersion: 14, ReleaseVersion: "v0.2.11", FileName: "00014_v0_2_11_relational_business.sql", RequiresBackup: true},
	{SchemaVersion: 15, ReleaseVersion: "v0.2.12", FileName: "00015_v0_2_12_noop.sql"},
	{SchemaVersion: 16, ReleaseVersion: "v0.2.13", FileName: "00016_v0_2_13_noop.sql"},
	{SchemaVersion: 17, ReleaseVersion: "v0.2.14", FileName: "00017_v0_2_14_noop.sql"},
	{SchemaVersion: 18, ReleaseVersion: "v0.2.15", FileName: "00018_v0_2_15_project_auto_accept.sql"},
	{SchemaVersion: 19, ReleaseVersion: "v0.2.16", FileName: "00019_v0_2_16_noop.sql"},
	{SchemaVersion: 20, ReleaseVersion: "v0.2.17", FileName: "00020_v0_2_17_noop.sql"},
	{SchemaVersion: 21, ReleaseVersion: "v0.2.18", FileName: "00021_v0_2_18_noop.sql"},
	{SchemaVersion: 22, ReleaseVersion: "v0.2.19", FileName: "00022_v0_2_19_noop.sql"},
	{SchemaVersion: 23, ReleaseVersion: "v0.2.20", FileName: "00023_v0_2_20_noop.sql"},
	{SchemaVersion: 24, ReleaseVersion: "v0.2.21", FileName: "00024_v0_2_21_noop.sql"},
	{SchemaVersion: 25, ReleaseVersion: "v0.2.22", FileName: "00025_v0_2_22_noop.sql"},
	{SchemaVersion: 26, ReleaseVersion: "v0.2.23", FileName: "00026_v0_2_23_noop.sql"},
	{SchemaVersion: 27, ReleaseVersion: serverReleaseVersion, FileName: "00027_v0_2_24_noop.sql"},
}

func migrationForRelease(release string) (migrationDefinition, error) {
	normalized := strings.TrimSpace(strings.ToLower(release))
	if normalized != "" && !strings.HasPrefix(normalized, "v") {
		normalized = "v" + normalized
	}
	for _, migration := range migrationCatalog {
		if strings.ToLower(migration.ReleaseVersion) == normalized {
			return migration, nil
		}
	}
	return migrationDefinition{}, fmt.Errorf("unknown release %q; supported range is v0.1.2 through %s", release, serverReleaseVersion)
}

func migrationForSchemaVersion(version int64) (migrationDefinition, error) {
	for _, migration := range migrationCatalog {
		if migration.SchemaVersion == version {
			return migration, nil
		}
	}
	return migrationDefinition{}, fmt.Errorf("unknown schema version %d", version)
}

func migrationChecksum(migration migrationDefinition) (string, error) {
	content, err := embeddedMigrations.ReadFile("migrations/" + migration.FileName)
	if err != nil {
		return "", err
	}
	digest := sha256.Sum256(content)
	return hex.EncodeToString(digest[:]), nil
}

func pendingMigrationNeedsBackup(currentVersion int64, targetVersion int64) bool {
	for _, migration := range migrationCatalog {
		if migration.SchemaVersion > currentVersion && migration.SchemaVersion <= targetVersion && migration.RequiresBackup {
			return true
		}
	}
	return false
}

func migrationsBetween(currentVersion int64, targetVersion int64) []migrationDefinition {
	pending := []migrationDefinition{}
	for _, migration := range migrationCatalog {
		if migration.SchemaVersion > currentVersion && migration.SchemaVersion <= targetVersion {
			pending = append(pending, migration)
		}
	}
	return pending
}

func rollbackRequiresRestore(currentVersion int64, targetVersion int64) bool {
	for _, migration := range migrationCatalog {
		if migration.SchemaVersion > targetVersion && migration.SchemaVersion <= currentVersion && migration.RestoreOnly {
			return true
		}
	}
	return false
}
