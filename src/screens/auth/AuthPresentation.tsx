import * as AppleAuthentication from "expo-apple-authentication";
import React from "react";
import { emailOtpEnabled } from "../../utils/authAvailability";
import { StyleSheet, Text, View } from "react-native";
import {
  OnboardingLayout,
  OnboardingHeading,
  OnboardingButton,
  OnboardingInput,
  OnboardingLink,
  ob,
  onboardingColors as c,
} from "../../components/onboarding/OnboardingKit";
import { MotionPressable } from "../../components/Motion";
import { BrandMark } from "../../components/BrandLogo";
import { normalizeEmailCode } from "../../utils/emailSignIn";
import { isValidEmail, isValidOtp } from "../../utils/validation";
import { weight } from "../../theme";

type Props = {
  /** Set after one of the two Play review emails is entered. */
  reviewerMode: boolean;
  password: string;
  setPassword: (value: string) => void;
  reviewer: (password?: string) => Promise<void>;
  business: boolean;
  isLogin: boolean;
  step: "email" | "code";
  email: string;
  code: string;
  sentTo: string | null;
  error: string | null;
  errorFor: "email" | "google" | "apple" | "reviewer";
  busy: boolean;
  pendingAction: "send" | "verify" | "google" | "apple" | "reviewer" | null;
  resendSeconds: number;
  configured: boolean;
  setEmail: (value: string) => void;
  setCode: (value: string) => void;
  sendCode: (email?: string) => Promise<void>;
  confirmCode: (code?: string) => Promise<void>;
  google: () => Promise<void>;
  /** Sign in with Apple; set only on iPhones that support it. */
  apple?: () => Promise<void>;
  changeEmail: () => void;
  onBack: () => void;
  onTerms: () => void;
  onPrivacy: () => void;
};

/**
 * One simple screen for signing in and signing up: Apple (iPhone), Google,
 * or an email code.
 * The same steps work for new and returning people.
 */
export function AuthPresentation(p: Props) {
  const code = emailOtpEnabled && p.step === "code" && !p.reviewerMode;
  const emailStep = emailOtpEnabled && !code && !p.reviewerMode;
  const off = p.busy || !p.configured;
  return (
    <OnboardingLayout
      onBack={p.onBack}
      busy={p.busy}
      screenKey={p.step + p.reviewerMode + p.business + p.isLogin}
      footer={
        <Text style={styles.legal}>
          By continuing, you agree to our{" "}
          <Text
            accessibilityRole="link"
            onPress={p.onTerms}
            style={styles.legalLink}
          >
            Terms
          </Text>{" "}
          and{" "}
          <Text
            accessibilityRole="link"
            onPress={p.onPrivacy}
            style={styles.legalLink}
          >
            Privacy Policy
          </Text>
          .
        </Text>
      }
    >
      <View style={styles.mark} accessible={false}>
        <BrandMark size={34} color={c.amber} dotColor={c.white} />
      </View>
      <OnboardingHeading
        title={
          code
            ? "Check your email"
            : p.reviewerMode
              ? "Enter your password"
              : p.business
                ? "Nearry for business"
                : p.isLogin
                  ? "Welcome back"
                  : "Welcome to Nearry"
        }
        subtitle={
          code
            ? p.pendingAction === "send"
              ? `Sending a 6-digit code to ${p.sentTo}…`
              : `We sent a 6-digit code to ${p.sentTo}.`
            : p.reviewerMode
              ? p.email
              : p.business
                ? "Sign in or create your business account."
                : "Sign in or create an account."
        }
      />
      {!p.configured && (
        <View style={ob.card}>
          <Text style={ob.help}>
            Sign-in is not configured in this build. Go back and use Preview to
            explore with sample data.
          </Text>
        </View>
      )}

      {!code && !p.reviewerMode && (
        <>
          {p.apple && (
            <View
              style={[styles.apple, off && { opacity: 0.6 }]}
              pointerEvents={off ? "none" : "auto"}
              accessibilityState={{
                disabled: off,
                busy: p.pendingAction === "apple",
              }}
            >
              <AppleAuthentication.AppleAuthenticationButton
                buttonType={
                  AppleAuthentication.AppleAuthenticationButtonType.CONTINUE
                }
                buttonStyle={
                  AppleAuthentication.AppleAuthenticationButtonStyle.BLACK
                }
                cornerRadius={16}
                style={styles.appleButton}
                onPress={() => void p.apple?.()}
              />
            </View>
          )}
          {p.error && p.errorFor === "apple" && (
            <Text accessibilityRole="alert" style={ob.error}>
              {p.error}
            </Text>
          )}
          <MotionPressable
            accessibilityRole="button"
            accessibilityLabel="Continue with Google"
            accessibilityState={{
              disabled: off,
              busy: p.pendingAction === "google",
            }}
            disabled={off}
            onPress={() => void p.google()}
            style={[styles.google, off && { opacity: 0.6 }]}
          >
            <Text style={styles.g}>G</Text>
            <Text style={styles.googleText}>
              {p.pendingAction === "google"
                ? "Opening Google…"
                : "Continue with Google"}
            </Text>
          </MotionPressable>
          {p.error && p.errorFor === "google" && (
            <Text accessibilityRole="alert" style={ob.error}>
              {p.error}
            </Text>
          )}
        </>
      )}

      {emailStep && (
        <>
          <View style={styles.divider}>
            <View style={styles.line} />
            <Text style={styles.or}>or</Text>
            <View style={styles.line} />
          </View>
          <OnboardingInput
            label="Email"
            placeholder="you@example.com"
            value={p.email}
            onChangeText={p.setEmail}
            editable={!p.busy}
            keyboardType="email-address"
            autoComplete="email"
            autoCapitalize="none"
            autoCorrect={false}
            clearable
            returnKeyType="send"
            onSubmitEditing={(event) => void p.sendCode(event.nativeEvent.text)}
          />
          <View style={styles.action}>
            <OnboardingButton
              title={
                p.resendSeconds > 0
                  ? `Continue in ${p.resendSeconds}s`
                  : "Continue with email"
              }
              secondary
              onPress={() => void p.sendCode()}
              loading={p.pendingAction === "send"}
              disabled={off || !isValidEmail(p.email) || p.resendSeconds > 0}
            />
          </View>
        </>
      )}

      {code && (
        <>
          <OnboardingInput
            label="Code"
            placeholder="6-digit code"
            value={p.code}
            onChangeText={(v) => p.setCode(normalizeEmailCode(v))}
            // Typing is fine while the email is still on its way.
            editable={!p.busy || p.pendingAction === "send"}
            maxLength={16}
            keyboardType="number-pad"
            autoComplete="one-time-code"
            textContentType="oneTimeCode"
            autoFocus
            onSubmitEditing={(event) =>
              void p.confirmCode(event.nativeEvent.text)
            }
            returnKeyType="send"
          />
          <View style={styles.action}>
            <OnboardingButton
              title="Continue"
              onPress={() => void p.confirmCode()}
              loading={p.pendingAction === "verify"}
              disabled={off || !isValidOtp(p.code)}
            />
          </View>
          <View style={styles.row}>
            <OnboardingLink
              title={
                p.resendSeconds > 0
                  ? `Resend in ${p.resendSeconds}s`
                  : "Resend code"
              }
              disabled={p.busy || p.resendSeconds > 0}
              onPress={() => void p.sendCode()}
            />
            <OnboardingLink
              title="Change email"
              disabled={p.busy}
              onPress={p.changeEmail}
            />
          </View>
        </>
      )}

      {p.reviewerMode && (
        <>
          <OnboardingInput
            label="Password"
            value={p.password}
            onChangeText={p.setPassword}
            editable={!p.busy}
            secureTextEntry
            autoFocus
            autoComplete="current-password"
            returnKeyType="go"
            onSubmitEditing={(event) => void p.reviewer(event.nativeEvent.text)}
          />
          <View style={styles.action}>
            <OnboardingButton
              title="Sign in"
              onPress={() => void p.reviewer()}
              loading={p.pendingAction === "reviewer"}
              disabled={off || !p.password}
            />
          </View>
          {p.error && p.errorFor === "reviewer" && (
            <Text accessibilityRole="alert" style={ob.error}>
              {p.error}
            </Text>
          )}
          <OnboardingLink
            title="Change email"
            disabled={p.busy}
            onPress={p.changeEmail}
          />
        </>
      )}

      {p.error && p.errorFor === "email" && (
        <Text
          accessibilityRole="alert"
          accessibilityLiveRegion="polite"
          style={ob.error}
        >
          {p.error}
        </Text>
      )}
    </OnboardingLayout>
  );
}

const styles = StyleSheet.create({
  mark: {
    width: 60,
    height: 60,
    borderRadius: 19,
    backgroundColor: c.night,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 24,
  },
  apple: { marginBottom: 12 },
  appleButton: { width: "100%", height: 56 },
  google: {
    minHeight: 56,
    borderWidth: 1,
    borderColor: c.line,
    borderRadius: 16,
    padding: 12,
    backgroundColor: c.white,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 11,
  },
  g: { fontSize: 22, color: "#4285F4", ...weight("700") },
  googleText: { fontSize: 15, ...weight("600"), color: c.ink },
  divider: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginVertical: 22,
  },
  line: { height: 1, flex: 1, backgroundColor: c.line },
  or: { fontSize: 13, color: c.muted },
  action: { marginTop: 14 },
  row: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginTop: 4,
  },
  legal: {
    fontSize: 12,
    lineHeight: 18,
    color: c.muted,
    textAlign: "center",
  },
  legalLink: {
    color: c.ink,
    ...weight("600"),
    textDecorationLine: "underline",
  },
});
