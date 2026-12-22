export const releaseContract = {
  releaseVersion: "0.2.24",
  apiProtocolVersion: 2,
  databaseSchemaVersion: 27,
  minimumClientRelease: "0.2.24",
} as const;

export type ReleaseContract = typeof releaseContract;
