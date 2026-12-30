// Read by lib/transactions/milestone-service.ts: which zone a deadline takes when the county is not known.
/** States with more than one time zone in force (AZ: the Navajo Nation observes daylight time). */
export const SPLIT_STATE_ZONES: Record<string, readonly string[]> = {
  AK: ["America/Anchorage", "America/Adak"],
  AZ: ["America/Phoenix", "America/Denver"],
  FL: ["America/New_York", "America/Chicago"],
  ID: ["America/Boise", "America/Los_Angeles"],
  IN: ["America/Indiana/Indianapolis", "America/Chicago"],
  KS: ["America/Chicago", "America/Denver"],
  KY: ["America/New_York", "America/Chicago"],
  MI: ["America/Detroit", "America/Menominee"],
  NE: ["America/Chicago", "America/Denver"],
  NV: ["America/Los_Angeles", "America/Denver"],
  ND: ["America/Chicago", "America/Denver"],
  OR: ["America/Los_Angeles", "America/Boise"],
  SD: ["America/Chicago", "America/Denver"],
  TN: ["America/Chicago", "America/New_York"],
  TX: ["America/Chicago", "America/Denver"],
}
