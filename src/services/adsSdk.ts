/**
 * Google Mobile Ads lives in adsSdk.native.ts; the web build and tests get
 * these no-ops.
 */
export function adsReady(): Promise<boolean> {
  return Promise.resolve(false);
}
export async function adPrivacyChoicesAvailable(): Promise<boolean> {
  return false;
}
export async function showAdPrivacyChoices(): Promise<void> {}
