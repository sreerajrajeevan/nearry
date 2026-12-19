import * as AppleAuthentication from "expo-apple-authentication";
import * as Crypto from "expo-crypto";
import { Platform } from "react-native";
import type { AccountType } from "../navigation/types";
import { appleDisplayName, isAppleCancel } from "../utils/appleSignIn";
import { friendlyAuthError } from "../utils/authError";
import { rememberPendingRole } from "./pendingRole";
import { getSupabase, requireSupabase } from "./supabase";

/** Sign in with Apple is offered on iPhone only. */
export async function appleSignInAvailable(): Promise<boolean> {
  if (Platform.OS !== "ios") return false;
  try {
    return await AppleAuthentication.isAvailableAsync();
  } catch {
    return false;
  }
}

async function nonce() {
  const bytes = await Crypto.getRandomBytesAsync(32);
  const raw = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join(
    "",
  );
  const hashed = await Crypto.digestStringAsync(
    Crypto.CryptoDigestAlgorithm.SHA256,
    raw,
  );
  return { raw, hashed };
}

/** Apple's native sheet, then a Supabase session from Apple's ID token.
 * Returns the user id and the name Apple shared (first sign-in only). */
export async function signInWithApple(
  accountType: AccountType,
): Promise<{ userId: string; name: string | null }> {
  const supabase = requireSupabase();
  const { raw, hashed } = await nonce();
  let credential: AppleAuthentication.AppleAuthenticationCredential;
  try {
    credential = await AppleAuthentication.signInAsync({
      requestedScopes: [
        AppleAuthentication.AppleAuthenticationScope.FULL_NAME,
        AppleAuthentication.AppleAuthenticationScope.EMAIL,
      ],
      nonce: hashed,
    });
  } catch (e) {
    if (isAppleCancel(e)) throw new Error("Apple sign-in was cancelled.");
    throw new Error("Could not start Apple sign-in. Please try again.");
  }
  if (!credential.identityToken)
    throw new Error("Apple sign-in completed without an identity token.");
  await rememberPendingRole(accountType);
  const { data, error } = await supabase.auth.signInWithIdToken({
    provider: "apple",
    token: credential.identityToken,
    nonce: raw,
  });
  if (error) throw new Error(friendlyAuthError(error.message));
  if (!data.user) throw new Error("No authenticated user was returned.");
  const name = appleDisplayName(credential.fullName);
  if (name)
    void supabase.auth
      .updateUser({ data: { full_name: name } })
      .catch(() => undefined);
  return { userId: data.user.id, name };
}

/** True when the signed-in account was created or linked with Apple. */
export async function usesAppleSignIn(): Promise<boolean> {
  if (Platform.OS !== "ios") return false;
  const supabase = getSupabase();
  if (!supabase) return false;
  const { data } = await supabase.auth.getUser();
  return !!data.user?.identities?.some((i) => i.provider === "apple");
}

/** Asks Apple to confirm again and returns a fresh authorization code, used
 * to revoke Nearry's Apple access when the account is deleted. */
export async function appleRevokeCode(): Promise<string> {
  try {
    const credential = await AppleAuthentication.signInAsync({
      requestedScopes: [],
    });
    if (!credential.authorizationCode) throw new Error("no code");
    return credential.authorizationCode;
  } catch (e) {
    if (isAppleCancel(e))
      throw new Error("Confirm with Apple to delete your account.");
    throw new Error("Could not confirm with Apple. Please try again.");
  }
}

/** Best effort: deletion continues even if Apple cannot be reached. */
export async function revokeApple(code: string): Promise<void> {
  try {
    await requireSupabase().functions.invoke("revoke-apple", {
      body: { code },
    });
  } catch {
    // The server logs failures; the account is still deleted.
  }
}
