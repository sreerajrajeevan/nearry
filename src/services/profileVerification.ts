import { getSupabase, isDemoMode } from "./supabase";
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
