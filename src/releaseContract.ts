export const releaseContract = {
  releaseVersion: "0.2.23",
  apiProtocolVersion: 2,
  databaseSchemaVersion: 26,
  minimumClientRelease: "0.2.23",
} as const;

export type ReleaseContract = typeof releaseContract;
