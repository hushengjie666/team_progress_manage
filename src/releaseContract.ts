export const releaseContract = {
  releaseVersion: "0.2.21",
  apiProtocolVersion: 2,
  databaseSchemaVersion: 24,
  minimumClientRelease: "0.2.21",
} as const;

export type ReleaseContract = typeof releaseContract;
