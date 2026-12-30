import {
  emailCodeCooldowns,
  normalizeEmail,
  normalizeEmailCode,
} from "../../utils/emailSignIn";
import {
  emailOtpEnabled,
  isReviewerEmail,
  reviewerLoginEnabled,
} from "../../utils/authAvailability";
import { AuthPresentation } from "./AuthPresentation";
import { appleSignInAvailable } from "../../services/appleAuth";
import React, { useEffect, useState, useRef } from "react";
import { useNavigation } from "@react-navigation/native";
import { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { RootStackParamList } from "../../navigation/types";
import { useAuth } from "../../store/AuthContext";
import { isSupabaseConfigured } from "../../services/supabase";
import { isValidEmail, isValidOtp } from "../../utils/validation";
import { AccountType } from "../../navigation/types";

type Props = {
  accountType: AccountType;
  mode: "login" | "signup";
  onBack: () => void;
};

/**
 * Passwordless auth: email OTP + Google via Supabase.
 * No passwords, no phone numbers. The saved profile's account type —
 * not this screen's lane — decides where the user lands after login.
 */
export function AuthScreen({ accountType, mode, onBack }: Props) {
  const isLogin = mode === "login";
  const navigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const {
    sendOtp,
    verifyOtp,
    signInGoogle,
    signInApple,
    signInReviewer,
    loading,
  } = useAuth();
  const [appleReady, setAppleReady] = useState(false);
  useEffect(() => {
    let live = true;
    void appleSignInAvailable().then((ok) => live && setAppleReady(ok));
    return () => {
      live = false;
    };
  }, []);

  const [step, setStep] = useState<"email" | "code">("email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [reviewerMode, setReviewerMode] = useState(false);
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [pendingAction, setPendingAction] = useState<
    "send" | "verify" | "google" | "apple" | "reviewer" | null
  >(null);
  const [errorFor, setErrorFor] = useState<
    "email" | "google" | "apple" | "reviewer"
  >("email");
  const actionLock = useRef(false);
  const version = useRef(0);
  const cooldowns = useRef(emailCodeCooldowns);
  const busy = loading || pendingAction !== null;
  const [resendAt, setResendAt] = useState(0);
  const [resendSeconds, setResendSeconds] = useState(0);
  useEffect(() => {
    const update = () =>
      setResendSeconds(Math.max(0, Math.ceil((resendAt - Date.now()) / 1000)));
    update();
    if (!resendAt) return;
    const timer = setInterval(update, 1000);
    return () => clearInterval(timer);
  }, [resendAt]);
  useEffect(() => {
    version.current++;
    setStep("email");
    setReviewerMode(false);
    setPassword("");
    setCode("");
    setSentTo(null);
    setError(null);
    return () => {
      version.current++;
    };
  }, [mode, accountType]);

  const fail = (e: unknown) =>
    setError(e instanceof Error ? e.message : "Something went wrong.");

  const sendCode = async (submittedEmail = email) => {
    if (!emailOtpEnabled) return;
    if (busy || actionLock.current) return;
    setErrorFor("email");
    setError(null);
    if (Date.now() < cooldowns.current.expiresAt(submittedEmail))
      return setError("Please wait before requesting another code.");
    const clean = normalizeEmail(submittedEmail);
    if (!isValidEmail(clean)) return setError("Enter a valid email address.");
    // Play reviewers use provisioned accounts with a password, not a code.
    if (reviewerLoginEnabled && isReviewerEmail(clean)) {
      setEmail(clean);
      setReviewerMode(true);
      return;
    }
    const run = version.current;
    actionLock.current = true;
    setPendingAction("send");
    // Sending the email takes Supabase a few seconds, so show the code step
    // straight away and go back if the send fails.
    const wasStep = step;
    setSentTo(clean);
    setCode("");
    setStep("code");
    try {
      // The same code signs people in or creates their account.
      await sendOtp(clean, accountType, undefined, true);
      cooldowns.current.record(clean);
      if (run !== version.current) return;
      setResendAt(cooldowns.current.expiresAt(clean));
    } catch (e) {
      if (run === version.current) {
        setStep(wasStep);
        fail(e);
      }
    } finally {
      actionLock.current = false;
      if (run === version.current) setPendingAction(null);
    }
  };

  const confirmCode = async (submittedCode = code) => {
    if (!emailOtpEnabled) return;
    if (busy || actionLock.current) return;
    setErrorFor("email");
    setError(null);
    if (!isValidOtp(submittedCode))
      return setError("Enter the full code from your email (6–10 digits).");
    const run = version.current;
    actionLock.current = true;
    setPendingAction("verify");
    try {
      await verifyOtp(
        sentTo ?? normalizeEmail(email),
        normalizeEmailCode(submittedCode),
      );
      // RootNavigator routes on session+profile automatically.
    } catch (e) {
      if (run === version.current) {
        setCode("");
        fail(e);
      }
    } finally {
      actionLock.current = false;
      if (run === version.current) setPendingAction(null);
    }
  };

  const google = async () => {
    if (busy || actionLock.current) return;
    setErrorFor("google");
    setError(null);
    const run = version.current;
    actionLock.current = true;
    setPendingAction("google");
    try {
      await signInGoogle(accountType);
    } catch (e) {
      if (run === version.current) fail(e);
    } finally {
      actionLock.current = false;
      if (run === version.current) setPendingAction(null);
    }
  };

  const apple = async () => {
    if (busy || actionLock.current) return;
    setErrorFor("apple");
    setError(null);
    const run = version.current;
    actionLock.current = true;
    setPendingAction("apple");
    try {
      await signInApple(accountType);
    } catch (e) {
      // Closing Apple's sheet is a choice, not an error.
      const cancelled =
        e instanceof Error && e.message === "Apple sign-in was cancelled.";
      if (run === version.current && !cancelled) fail(e);
    } finally {
      actionLock.current = false;
      if (run === version.current) setPendingAction(null);
    }
  };

  const reviewer = async (submittedPassword = password) => {
    if (busy || actionLock.current || !reviewerLoginEnabled) return;
    const run = version.current;
    setError(null);
    setErrorFor("reviewer");
    actionLock.current = true;
    setPendingAction("reviewer");
    try {
      await signInReviewer(email, submittedPassword, accountType);
      if (run === version.current) setPassword("");
      // The normal auth subscription restores the real profile and saved role.
    } catch (e) {
      if (run === version.current) fail(e);
    } finally {
      actionLock.current = false;
      if (run === version.current) setPendingAction(null);
    }
  };

  return (
    <AuthPresentation
      reviewerMode={reviewerMode}
      password={password}
      setPassword={setPassword}
      reviewer={reviewer}
      business={accountType === "business"}
      isLogin={isLogin}
      step={step}
      email={email}
      code={code}
      sentTo={sentTo}
      error={error}
      errorFor={errorFor}
      busy={busy}
      pendingAction={pendingAction}
      resendSeconds={resendSeconds}
      configured={isSupabaseConfigured}
      setEmail={(value) => {
        setEmail(value);
        setError(null);
        setResendAt(cooldowns.current.expiresAt(value));
      }}
      setCode={(value) => {
        setCode(value);
        setError(null);
      }}
      sendCode={sendCode}
      confirmCode={confirmCode}
      google={google}
      apple={appleReady ? apple : undefined}
      changeEmail={() => {
        setReviewerMode(false);
        setPassword("");
        setStep("email");
        setCode("");
        setError(null);
        setResendAt(cooldowns.current.expiresAt(email));
      }}
      onBack={onBack}
      onTerms={() => navigation.navigate("Legal", { page: "terms" })}
      onPrivacy={() => navigation.navigate("Legal", { page: "privacy" })}
    />
  );
}
