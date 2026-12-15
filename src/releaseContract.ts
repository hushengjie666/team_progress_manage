export const releaseContract = {
  releaseVersion: "0.2.22",
  apiProtocolVersion: 2,
  databaseSchemaVersion: 25,
  minimumClientRelease: "0.2.22",
} as const;

export type ReleaseContract = typeof releaseContract;
