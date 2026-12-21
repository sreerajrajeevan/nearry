import { getSupabase, isDemoMode } from "./supabase";

export const phoneVerificationEnabled =
  process.env.EXPO_PUBLIC_PROFILE_PHONE_OTP_ENABLED === "true";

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

export async function isOwnPhoneConfirmed(userId: string) {
  const { data, error } = await getSupabase()!.auth.getUser();
  if (error) throw error;
  return (
    data.user?.id === userId &&
    Boolean(data.user.phone && data.user.phone_confirmed_at)
  );
}

export async function sendProfilePhoneCode(phone: string) {
  if (!phoneVerificationEnabled)
    throw new Error("SMS verification is unavailable.");
  const { error } = await getSupabase()!.auth.updateUser({ phone });
  if (error) throw error;
}

export async function confirmProfilePhoneCode(
  userId: string,
  phone: string,
  token: string,
) {
  if (!phoneVerificationEnabled)
    throw new Error("SMS verification is unavailable.");
  const { data, error } = await getSupabase()!.auth.verifyOtp({
    phone,
    token,
    type: "phone_change",
  });
  if (error) throw error;
  if (data.user?.id !== userId || !(await isOwnPhoneConfirmed(userId))) {
    throw new Error("We couldn’t confirm the number. Please try again.");
  }
}
