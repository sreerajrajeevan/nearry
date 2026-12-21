import { getSupabase, isDemoMode } from "./supabase";

const businessNumber =
  process.env.EXPO_PUBLIC_VERIFICATION_WHATSAPP_NUMBER ?? "";
export const whatsappVerificationEnabled = /^[1-9]\d{7,14}$/.test(
  businessNumber,
);

export async function isPersonalProfileVerified(userId: string) {
  if (isDemoMode()) return false;
  const db = getSupabase();
  if (!db) return false;
  const { data, error } = await db.rpc("is_personal_profile_verified", {
    p_user: userId,
  });
  if (error) throw error;
  return data === true;
}

export async function isOwnWhatsAppVerified() {
  const { data, error } = await getSupabase()!.rpc("is_own_whatsapp_verified");
  if (error) throw error;
  return data === true;
}

export async function startWhatsAppVerification() {
  if (!whatsappVerificationEnabled)
    throw new Error("WhatsApp verification is unavailable.");
  const { data, error } = await getSupabase()!.rpc(
    "start_profile_whatsapp_check",
  );
  if (error) throw error;
  if (typeof data !== "string") return null;
  return `https://wa.me/${businessNumber}?text=${encodeURIComponent(`NEARRY VERIFY ${data}`)}`;
}
