export const releaseContract = {
  releaseVersion: "0.2.20",
  apiProtocolVersion: 2,
  databaseSchemaVersion: 23,
  minimumClientRelease: "0.2.20",
} as const;

export type ReleaseContract = typeof releaseContract;
