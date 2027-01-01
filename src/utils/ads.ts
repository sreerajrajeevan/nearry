/** Google ads between cards. Off unless the admin console switched them on. */
export type AdSettings = {
  enabled: boolean;
  unitId: string;
  nearby: boolean;
  offers: boolean;
  everyN: number;
};
export type AdPlacement = "nearby" | "offers";

export const ADS_OFF: AdSettings = {
  enabled: false,
  unitId: "",
  nearby: false,
  offers: false,
  everyN: 7,
};
const UNIT = /^ca-app-pub-\d{16}\/\d{10}$/;

/** Anything unexpected means "no ads". */
export function parseAdSettings(raw: unknown): AdSettings {
  if (!raw || typeof raw !== "object") return ADS_OFF;
  const r = raw as Record<string, unknown>;
  const everyN = Number(r.everyN);
  const unitId = typeof r.unitId === "string" ? r.unitId.trim() : "";
  if (r.enabled !== true || !UNIT.test(unitId)) return ADS_OFF;
  return {
    enabled: true,
    unitId,
    nearby: r.nearby === true,
    offers: r.offers === true,
    everyN:
      Number.isInteger(everyN) && everyN >= 4 && everyN <= 20 ? everyN : 7,
  };
}

/** Business accounts never see ads. */
export function adsFor(
  settings: AdSettings,
  accountType: string | null | undefined,
): AdSettings {
  return accountType === "business" ? ADS_OFF : settings;
}

/** Fewer cards than this and a list shows no ad at all. */
export const MIN_CARDS_FOR_AD = 3;

/**
 * An ad card goes after every Nth card (never before the first N). A list
 * that is complete (`total` given: nothing more to load) but shorter than
 * N still gets one ad, after its last card, once it has a few cards.
 */
export function adAfter(
  settings: AdSettings,
  placement: AdPlacement,
  index: number,
  total?: number,
): boolean {
  if (!settings.enabled || !settings[placement] || index < 0) return false;
  if ((index + 1) % settings.everyN === 0) return true;
  return (
    total !== undefined &&
    total >= MIN_CARDS_FOR_AD &&
    total < settings.everyN &&
    index === total - 1
  );
}
