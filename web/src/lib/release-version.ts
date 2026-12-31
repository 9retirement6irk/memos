// Only calendar releases (including candidates) can carry a fork revision.
const calendarRelease = /^[1-9]\d\.(?:0[1-9]|1[0-2])\.(?:0|[1-9]\d*)(?:-rc\.[1-9]\d*)?(?:-[1-9]\d*)?$/;
const legacyRelease = /^0\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-rc\.[1-9]\d*)?$/;

export const getReleaseTag = (version: string): string | undefined => {
  if (calendarRelease.test(version)) return version;
  if (legacyRelease.test(version)) return `v${version}`;
  return undefined;
};
