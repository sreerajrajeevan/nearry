import { useOnboardingDraft } from "../../hooks/useOnboardingDraft";
import { keepOnboardingPhoto } from "../../services/localOnboardingDrafts";
import { LoadingState } from "../../components/LoadingState";
import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  BackHandler,
  Image,
  Platform,
  Text,
  View,
  StyleSheet,
} from "react-native";
import { useFocusEffect, useNavigation } from "@react-navigation/native";
import { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { RootStackParamList } from "../../navigation/types";
import { useAuth } from "../../store/AuthContext";
import { uploadAvatar } from "../../services/avatars";
import { useAvatarPicker } from "../../hooks/useAvatarPicker";
import { updateProfile } from "../../services/profile";
import { TermsAgreement } from "../../components/TermsAgreement";
import { MotionPressable } from "../../components/Motion";
import { Icon, IconName } from "../../components/Icon";
import { ActivityArt } from "../../components/ActivityArt";
import type { ActivityArtwork } from "../../utils/activityArtwork";
import { OnboardingLocation } from "../../components/onboarding/OnboardingLocation";
import { AREA_SIGNUP_HINT } from "../../utils/notificationSettings";
import { BirthdayField } from "../../components/onboarding/BirthdayField";
import {
  OnboardingLayout,
  OnboardingHeading,
  OnboardingButton,
  OnboardingInput,
  OnboardingLink,
  OnboardingRules,
  ob,
  onboardingColors as c,
} from "../../components/onboarding/OnboardingKit";
import {
  ageFromBirthday,
  onboardingPreferences,
  ONBOARDING_DAYS,
  ONBOARDING_TIMES,
} from "../../utils/onboarding";
import { validatePersonalDetails } from "../../utils/profileReadiness";
import {
  firstIncompleteStep,
  onboardingStepHint,
  onboardingSteps,
} from "../../utils/onboardingSteps";
import { isValidBusinessName } from "../../utils/validation";
import { POLICY_VERSION } from "../../utils/legal";
import { weight } from "../../theme";

// Illustrated miniatures, the same ones used on plan cards.
const INTERESTS: [ActivityArtwork, string][] = [
  ["fitness", "Gym"],
  ["football", "Football"],
  ["badminton", "Badminton"],
  ["coffee", "Cafés"],
  ["kayak", "Outdoors"],
  ["games", "Board games"],
  ["music", "Music"],
  ["food", "Food"],
  ["wellness", "Wellness"],
];
// Retail has no miniature; it uses an outline icon.
const CATEGORIES: [ActivityArtwork | null, string][] = [
  ["coffee", "Café"],
  ["food", "Restaurant"],
  ["football", "Games"],
  ["fitness", "Fitness"],
  ["wellness", "Salon & beauty parlour"],
  ["music", "Culture"],
  [null, "Retail"],
];
const TIME_ICONS: IconName[] = ["sunrise", "sun", "sunset", "moon"],
  TIME_HINT = ["6–10 AM", "12–4 PM", "5–8 PM", "8–11 PM"];

export function OnboardingFlow({
  business = false,
  onFinished,
}: {
  business?: boolean;
  onFinished?: () => void;
}) {
  const { pickAvatar, avatarCropper } = useAvatarPicker();
  const {
    profile,
    completeOnboarding,
    deferOnboarding,
    dismissOnboarding,
    signOut,
    demoMode,
    loading,
  } = useAuth();
  const navigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const draft = useOnboardingDraft(profile, business, demoMode);
  const {
    step,
    name,
    dob,
    gender,
    businessName,
    category,
    interests,
    preferences,
    area,
    photo,
    uploadedPhoto,
  } = draft.value;
  const setStep = (v: React.SetStateAction<number>) => draft.change("step", v);
  const setName = (v: React.SetStateAction<string>) => draft.change("name", v);
  const setDob = (v: React.SetStateAction<string>) => draft.change("dob", v);
  const setGender = (v: React.SetStateAction<typeof gender>) =>
    draft.change("gender", v);
  const setBusinessName = (v: React.SetStateAction<string>) =>
    draft.change("businessName", v);
  const setCategory = (v: React.SetStateAction<string>) =>
    draft.change("category", v);
  const setInterests = (v: React.SetStateAction<string[]>) =>
    draft.change("interests", v);
  const setPreferences = (v: React.SetStateAction<typeof preferences>) =>
    draft.change("preferences", v);
  const setArea = (v: React.SetStateAction<string>) => draft.change("area", v);
  const setPhoto = (v: React.SetStateAction<string | null>) =>
    draft.change("photo", v);
  const setUploadedPhoto = (v: React.SetStateAction<string | null>) =>
    draft.change("uploadedPhoto", v);
  const [done, setDone] = useState(false),
    [saving, setSaving] = useState(false),
    [picking, setPicking] = useState(false),
    [leaving, setLeaving] = useState(false),
    [locationBusy, setLocationBusy] = useState(false),
    [error, setError] = useState("");
  const [agreed, setAgreed] = useState(false);
  const leaveLock = useRef(false);
  const lock = useRef(false);
  const busy =
    saving || loading || picking || locationBusy || leaving || !draft.ready;
  const agreementNeeded = profile?.termsVersion !== POLICY_VERSION;
  const role = business ? "business" : "personal";
  const steps = onboardingSteps(role);
  const total = steps.length,
    last = total - 1;
  const current = Math.min(Math.max(step, 0), last);
  const id = steps[current];
  const age = dob ? ageFromBirthday(dob) : (profile?.age ?? null);
  const invalidProfile = business
    ? !isValidBusinessName(businessName) ||
      name.trim().length < 2 ||
      name.trim().length > 40 ||
      !category
    : !!validatePersonalDetails(name, gender, age?.toString() ?? "");
  const hint = onboardingStepHint(id, draft.value, role, profile?.age);
  const advance = (next: number) => {
    setError("");
    setStep(Math.min(next, last));
  };
  // Single-choice screens move on by themselves after a short beat.
  const autoNext = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (autoNext.current) clearTimeout(autoNext.current);
    },
    [],
  );
  const chooseAndContinue = (apply: () => void) => {
    apply();
    if (autoNext.current) clearTimeout(autoNext.current);
    const from = current;
    autoNext.current = setTimeout(() => advance(from + 1), 280);
  };
  const explore = async () => {
    if (busy || leaveLock.current) return;
    leaveLock.current = true;
    setLeaving(true);
    setError("");
    try {
      await draft.flush();
      if (onFinished) onFinished();
      else deferOnboarding();
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "Could not save your progress. Please try again.",
      );
    } finally {
      leaveLock.current = false;
      setLeaving(false);
    }
  };
  const back = useCallback(() => {
    if (busy || done) return true;
    if (autoNext.current) clearTimeout(autoNext.current);
    if (current > 0) {
      setError("");
      setStep(current - 1);
    } else if (!business) void explore();
    else if (onFinished) onFinished();
    else if (Platform.OS === "android") {
      // Root Android Back exits normally, after durably saving the business draft.
      void draft
        .flush()
        .then(() => BackHandler.exitApp())
        .catch((e) => setError(e.message));
    }
    return true;
  }, [busy, done, current, onFinished, business, explore, signOut]);
  useFocusEffect(
    useCallback(() => {
      if (Platform.OS === "web") return;
      const sub = BackHandler.addEventListener("hardwareBackPress", back);
      return () => sub.remove();
    }, [back]),
  );
  const choosePhoto = async () => {
    if (busy) return;
    setPicking(true);
    setError("");
    try {
      const uri = await pickAvatar();
      if (uri) {
        setPhoto(
          !demoMode && profile
            ? await keepOnboardingPhoto(profile.id, uri)
            : uri,
        );
        setUploadedPhoto(null);
      }
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "Could not open your photos. Please try again.",
      );
    } finally {
      setPicking(false);
    }
  };
  const save = async () => {
    if (lock.current || busy) return;
    if (invalidProfile) {
      setError(
        business
          ? "Enter your name, business name and category."
          : "Add your name, birthday and gender before continuing.",
      );
      setStep(firstIncompleteStep(role, draft.value, profile?.age));
      return;
    }
    if (business && !area.trim()) {
      setError("Choose your business area.");
      setStep(steps.indexOf("area"));
      return;
    }
    if (agreementNeeded && !agreed) {
      setError("Please agree to the current Terms & Community Guidelines.");
      return;
    }
    lock.current = true;
    setSaving(true);
    setError("");
    try {
      if (!business && photo && !demoMode) {
        if (!profile) throw new Error("Please sign in again.");
        const url = uploadedPhoto ?? (await uploadAvatar(profile.id, photo));
        setUploadedPhoto(url);
        await updateProfile(profile.id, { avatarUrl: url });
      }
      draft.pause();
      await completeOnboarding({
        termsAccepted: agreed,
        celebrate: !onFinished,
        preferences,
        ...(business
          ? {
              displayName: name.trim(),
              businessName: businessName.trim(),
              businessDetails: {
                ...profile?.businessDetails,
                category,
                area: area.trim(),
                ...(preferences.area
                  ? {
                      latitude: preferences.area.latitude,
                      longitude: preferences.area.longitude,
                      locationSource: preferences.area.source,
                      locationCachedAt: preferences.area.acquiredAt,
                    }
                  : {}),
              },
            }
          : {
              personalDetails: {
                displayName: name.trim(),
                gender: gender!,
                age: age!,
              },
              interests,
            }),
      });
      if (onFinished) onFinished();
      else setDone(true);
    } catch (e) {
      draft.resume();
      setError(
        e instanceof Error
          ? e.message
          : "Could not save your setup. Please try again.",
      );
    } finally {
      lock.current = false;
      setSaving(false);
    }
  };
  const toggleInterest = (item: string) =>
    setInterests((current) =>
      current.includes(item)
        ? current.filter((x) => x !== item)
        : [...current, item],
    );
  const togglePreference = (key: "days" | "times", item: string) =>
    setPreferences((current) => ({
      ...current,
      [key]: current[key].includes(item)
        ? current[key].filter((x) => x !== item)
        : [...current[key], item],
    }));
  if (!draft.ready)
    return (
      <OnboardingLayout
        step={1}
        total={total}
        busy={false}
        footer={
          draft.error ? (
            <>
              <OnboardingButton
                title="Retry saved setup"
                onPress={draft.retry}
              />
              <OnboardingLink
                title={business ? "Use a different account" : "Explore for now"}
                onPress={() => {
                  if (business)
                    void signOut().catch((e) => setError(e.message));
                  else if (onFinished) onFinished();
                  else deferOnboarding();
                }}
              />
            </>
          ) : undefined
        }
      >
        {draft.error ? (
          <Text accessibilityRole="alert" style={ob.error}>
            {error || draft.error}
          </Text>
        ) : (
          <LoadingState label="Restoring your setup…" layout="compact" />
        )}
      </OnboardingLayout>
    );
  const skippable =
    (id === "photo" && !photo && !profile?.avatarUrl) ||
    (id === "interests" && !interests.length) ||
    (id === "free" && !preferences.days.length && !preferences.times.length);
  const genderLabel =
    gender === "female" ? "Woman" : gender === "male" ? "Man" : "Other";
  const firstName = name.trim().split(" ")[0];
  const footer = done ? (
    <OnboardingButton
      title={business ? "Open dashboard" : "Find my next plan"}
      onPress={dismissOnboarding}
    />
  ) : (
    <>
      <OnboardingButton
        title={
          current === last
            ? "Finish setup"
            : skippable
              ? "Skip for now"
              : "Continue"
        }
        secondary={skippable}
        onPress={() => (current === last ? void save() : advance(current + 1))}
        disabled={
          busy || !!hint || (current === last && agreementNeeded && !agreed)
        }
        loading={saving}
      />
      {!!hint && !busy && (
        <Text accessibilityLiveRegion="polite" style={styles.hint}>
          {hint}
        </Text>
      )}
      {!business && id === "area" && (
        <OnboardingLink
          title="Choose an area later"
          disabled={busy}
          onPress={() => {
            setPreferences((p) => ({ ...p, area: undefined }));
            advance(current + 1);
          }}
        />
      )}
      {business && current === 0 && (
        <OnboardingLink
          title="Use a different account"
          disabled={busy}
          onPress={() => void signOut().catch((e) => setError(e.message))}
        />
      )}
    </>
  );
  const later =
    !business && !done ? (
      <MotionPressable
        accessibilityRole="button"
        accessibilityLabel="Finish my profile later"
        disabled={busy}
        onPress={() => void explore()}
        style={styles.later}
      >
        <Text style={[styles.laterText, busy && { color: c.muted }]}>
          Later
        </Text>
      </MotionPressable>
    ) : undefined;
  return (
    <OnboardingLayout
      onBack={done || (business && current === 0) ? undefined : back}
      step={done ? total : current + 1}
      total={total}
      busy={busy}
      screenKey={done ? "done" : id}
      footer={footer}
      headerAction={later}
    >
      {done ? (
        <View style={styles.done}>
          <View style={styles.party}>
            <Text style={{ fontSize: 66 }}>🎉</Text>
          </View>
          <OnboardingHeading
            kicker="Hello, new possibilities"
            title={
              business
                ? "Your next chapter\nstarts nearby."
                : `You’re all set,\n${firstName}!`
            }
            subtitle={
              business
                ? "Your business profile is ready. Complete business verification from your dashboard to publish offers."
                : "A new game. A coffee. A new friend. Let’s see what’s around the corner."
            }
          />
          <View style={ob.card}>
            <Text style={styles.summaryTitle}>
              {business
                ? businessName
                : (preferences.area?.label ?? "Your next plan is out there")}
            </Text>
            <Text style={ob.help}>
              {business
                ? area
                : `Your nearby · within ${preferences.radiusKm} km`}
            </Text>
          </View>
          {!business && (
            <View style={styles.tags}>
              {interests.map((item) => (
                <Text key={item} style={styles.tag}>
                  {item}
                </Text>
              ))}
            </View>
          )}
        </View>
      ) : (
        <>
          {id === "name" && (
            <>
              <OnboardingHeading
                kicker={business ? "Your business" : "About you"}
                title={
                  business
                    ? "First, what’s\nyour name?"
                    : "What should we\ncall you?"
                }
                subtitle={
                  business
                    ? "The owner or contact person for this place."
                    : "This is how you’ll appear on plans and in chats."
                }
              />
              <OnboardingInput
                label={business ? "Your name" : "First name or nickname"}
                placeholder={business ? "e.g. Anjali" : "e.g. Sree"}
                value={name}
                onChangeText={setName}
                editable={!busy}
                maxLength={40}
                autoFocus
                autoCapitalize="words"
                autoComplete="name"
                returnKeyType="next"
                onSubmitEditing={() => !hint && advance(current + 1)}
                style={styles.bigInput}
              />
            </>
          )}
          {id === "birthday" && (
            <>
              <OnboardingHeading
                kicker="About you"
                title={"When’s your\nbirthday?"}
                subtitle="Only your age shows on your profile. Nearry is for ages 18+."
              />
              <BirthdayField
                bare
                value={dob}
                onChange={setDob}
                disabled={busy}
                savedAge={profile?.age}
              />
              {age !== null && (!dob || !hint) && (
                <View style={styles.ageCard}>
                  <Text style={styles.ageEmoji}>🎂</Text>
                  <Text style={styles.ageText}>
                    {dob ? `You’re ${age}` : `Your saved age is ${age}`}
                  </Text>
                </View>
              )}
            </>
          )}
          {id === "gender" && (
            <>
              <OnboardingHeading
                kicker="About you"
                title={"How do you\nidentify?"}
                subtitle="Used only to check who can join women-only or men-only plans."
              />
              <View
                style={styles.choices}
                accessibilityRole="radiogroup"
                accessibilityLabel="Gender"
              >
                {(
                  [
                    { value: "female", label: "Woman" },
                    { value: "male", label: "Man" },
                    { value: "other", label: "Other" },
                  ] as const
                ).map((item) => {
                  const on = gender === item.value;
                  return (
                    <MotionPressable
                      key={item.value}
                      accessibilityRole="radio"
                      accessibilityLabel={item.label}
                      accessibilityState={{ checked: on }}
                      aria-checked={on}
                      disabled={busy}
                      onPress={() =>
                        chooseAndContinue(() => setGender(item.value))
                      }
                      style={[styles.choice, on && styles.choiceOn]}
                    >
                      <Text style={styles.choiceText}>{item.label}</Text>
                      <View style={[styles.radio, on && styles.radioOn]}>
                        {on && <Icon name="check" size={13} color={c.white} />}
                      </View>
                    </MotionPressable>
                  );
                })}
              </View>
            </>
          )}
          {id === "photo" && (
            <>
              <OnboardingHeading
                kicker="About you"
                title={firstName ? `Add a photo,\n${firstName}` : "Add a photo"}
                subtitle="Optional. A familiar face makes the first hello easier."
              />
              <MotionPressable
                accessibilityRole="button"
                accessibilityLabel={
                  photo || profile?.avatarUrl
                    ? "Change profile photo"
                    : "Add a profile photo"
                }
                disabled={busy}
                onPress={() => void choosePhoto()}
                style={styles.bigPhoto}
              >
                {photo || profile?.avatarUrl ? (
                  <Image
                    source={{ uri: photo ?? profile?.avatarUrl }}
                    style={styles.bigPhotoImage}
                    onError={() => {
                      if (photo) {
                        setPhoto(null);
                        setUploadedPhoto(null);
                        setError(
                          "Your saved photo is no longer available. Choose it again; your other details are saved.",
                        );
                      }
                    }}
                  />
                ) : (
                  <Text style={{ fontSize: 64 }}>😎</Text>
                )}
                <View style={styles.bigCamera}>
                  <Icon name="camera" size={20} color={c.white} />
                </View>
              </MotionPressable>
              <Text style={styles.photoNote}>
                {picking
                  ? "Opening photos…"
                  : photo || profile?.avatarUrl
                    ? "Looking good! Tap to change it."
                    : "Tap to choose a photo"}
              </Text>
            </>
          )}
          {id === "businessName" && (
            <>
              <OnboardingHeading
                kicker="Your business"
                title={"What’s your\nplace called?"}
                subtitle="This is the name people see on your offers."
              />
              <OnboardingInput
                label="Business name"
                placeholder="e.g. Sunday Coffee"
                value={businessName}
                onChangeText={setBusinessName}
                editable={!busy}
                maxLength={80}
                autoFocus
                autoCapitalize="words"
                returnKeyType="next"
                onSubmitEditing={() => !hint && advance(current + 1)}
                style={styles.bigInput}
              />
            </>
          )}
          {id === "category" && (
            <>
              <OnboardingHeading
                kicker="Your business"
                title={"What kind of\nplace is it?"}
                subtitle="Pick the closest match. You can change it later."
              />
              <View
                style={ob.grid}
                accessibilityRole="radiogroup"
                accessibilityLabel="Business category"
              >
                {CATEGORIES.map(([art, label]) => (
                  <MotionPressable
                    key={label}
                    disabled={busy}
                    accessibilityRole="radio"
                    accessibilityLabel={
                      label === "Games" ? "Sports & games" : label
                    }
                    accessibilityState={{ checked: category === label }}
                    aria-checked={category === label}
                    onPress={() => chooseAndContinue(() => setCategory(label))}
                    style={[
                      ob.tile,
                      styles.bigTile,
                      category === label && ob.selected,
                    ]}
                  >
                    {art ? (
                      <ActivityArt artwork={art} size={56} />
                    ) : (
                      <View style={ob.iconArt}>
                        <Icon name="shopping-bag" size={22} color={c.ink} />
                      </View>
                    )}
                    <Text style={ob.tileText}>
                      {label === "Games" ? "Sports & games" : label}
                    </Text>
                  </MotionPressable>
                ))}
              </View>
            </>
          )}
          {id === "interests" && (
            <>
              <OnboardingHeading
                kicker="Your kind of plans"
                title="What brings you out?"
                subtitle="Pick what you love. A game, good food, fresh air — there’s room for all of it."
              />
              <View style={ob.grid}>
                {INTERESTS.map(([art, label]) => (
                  <MotionPressable
                    key={label}
                    accessibilityRole="checkbox"
                    accessibilityLabel={label}
                    accessibilityState={{ checked: interests.includes(label) }}
                    aria-checked={interests.includes(label)}
                    disabled={busy}
                    onPress={() => toggleInterest(label)}
                    style={[ob.tile, interests.includes(label) && ob.selected]}
                  >
                    <ActivityArt artwork={art} size={48} />
                    <Text style={ob.tileText}>{label}</Text>
                    {interests.includes(label) && (
                      <View style={styles.tick}>
                        <Icon name="check" size={11} color={c.white} />
                      </View>
                    )}
                  </MotionPressable>
                ))}
              </View>
              <Text style={ob.help}>
                {interests.length
                  ? `${interests.length} picked. A good place to start.`
                  : "Choose a few, or keep an open mind."}
              </Text>
            </>
          )}
          {id === "free" && (
            <>
              <OnboardingHeading
                kicker="Your week, your way"
                title={"When are you\nusually free?"}
                subtitle="We’ll show plans that fit your week first."
              />
              <Text style={ob.label}>Days</Text>
              <View style={[ob.row, { flexWrap: "wrap", gap: 6 }]}>
                {ONBOARDING_DAYS.map((day) => (
                  <MotionPressable
                    accessibilityRole="checkbox"
                    accessibilityLabel={day}
                    aria-checked={preferences.days.includes(day)}
                    accessibilityState={{
                      checked: preferences.days.includes(day),
                    }}
                    key={day}
                    disabled={busy}
                    onPress={() => togglePreference("days", day)}
                    style={[
                      styles.day,
                      preferences.days.includes(day) && styles.darkSelected,
                    ]}
                  >
                    <Text
                      style={[
                        styles.dayText,
                        preferences.days.includes(day) && styles.lightText,
                      ]}
                    >
                      {day}
                    </Text>
                  </MotionPressable>
                ))}
              </View>
              <Text style={ob.label}>Times</Text>
              <View style={ob.grid}>
                {ONBOARDING_TIMES.map((time, i) => (
                  <MotionPressable
                    key={time}
                    accessibilityRole="checkbox"
                    accessibilityLabel={time}
                    aria-checked={preferences.times.includes(time)}
                    accessibilityState={{
                      checked: preferences.times.includes(time),
                    }}
                    disabled={busy}
                    onPress={() => togglePreference("times", time)}
                    style={[
                      styles.time,
                      preferences.times.includes(time) && styles.darkSelected,
                    ]}
                  >
                    <View style={styles.timeTop}>
                      <Icon
                        name={TIME_ICONS[i]}
                        size={16}
                        color={
                          preferences.times.includes(time)
                            ? "#FBBF24"
                            : "#B45309"
                        }
                      />
                      <Text
                        style={[
                          styles.timeTitle,
                          preferences.times.includes(time) && styles.lightText,
                        ]}
                      >
                        {time}
                      </Text>
                    </View>
                    <Text
                      style={[
                        styles.timeHint,
                        preferences.times.includes(time) && {
                          color: "#D5D8D3",
                        },
                      ]}
                    >
                      {TIME_HINT[i]}
                    </Text>
                  </MotionPressable>
                ))}
              </View>
            </>
          )}
          {id === "area" && (
            <OnboardingLocation
              business={business}
              value={preferences}
              onChange={(next) => {
                setPreferences(next);
                setError("");
              }}
              manualArea={area}
              onManualArea={setArea}
              busy={busy}
              onBusyChange={setLocationBusy}
            />
          )}
          {!business && id === "area" && (
            <Text style={styles.areaHint}>{AREA_SIGNUP_HINT}</Text>
          )}
          {id === "rules" && (
            <>
              <OnboardingHeading
                kicker={business ? "One last look" : "Good company starts here"}
                title={
                  business
                    ? "Ready to say hello?"
                    : "A few things we\nall agree on."
                }
                subtitle={
                  business
                    ? "Your place is nearly ready for its Nearry debut."
                    : "Small things that make plans better for everyone."
                }
              />
              <View style={ob.card}>
                <Text style={styles.summaryTitle}>
                  {business ? businessName : name}
                </Text>
                <Text style={ob.help}>
                  {business
                    ? `${category} · ${area}`
                    : `${age} · ${genderLabel}${preferences.area ? " · " + preferences.area.label : ""}`}
                </Text>
                {business && <Text style={ob.help}>Contact: {name}</Text>}
              </View>
              <OnboardingRules />
              {agreementNeeded ? (
                <TermsAgreement
                  checked={agreed}
                  onChange={setAgreed}
                  disabled={busy}
                  onTerms={() =>
                    navigation.navigate("Legal", { page: "terms" })
                  }
                  onPrivacy={() =>
                    navigation.navigate("Legal", { page: "privacy" })
                  }
                />
              ) : (
                <View style={{ marginTop: 12 }}>
                  <Text style={ob.help}>
                    You’ve accepted the current community terms.
                  </Text>
                  <View style={ob.row}>
                    <OnboardingLink
                      title="Read the guidelines"
                      onPress={() =>
                        navigation.navigate("Legal", { page: "terms" })
                      }
                    />
                    <OnboardingLink
                      title="Privacy Policy"
                      onPress={() =>
                        navigation.navigate("Legal", { page: "privacy" })
                      }
                    />
                  </View>
                </View>
              )}
            </>
          )}
          {!!(error || draft.error) && (
            <Text
              accessibilityRole="alert"
              accessibilityLiveRegion="polite"
              style={ob.error}
            >
              {error || draft.error}
            </Text>
          )}
        </>
      )}
      {avatarCropper}
    </OnboardingLayout>
  );
}
const styles = StyleSheet.create({
  areaHint: { fontSize: 13, lineHeight: 19, color: c.muted, marginTop: 12 },
  hint: {
    fontSize: 12,
    lineHeight: 18,
    color: c.muted,
    textAlign: "center",
    marginTop: 2,
  },
  later: { paddingHorizontal: 6, paddingVertical: 8 },
  laterText: { fontSize: 14, ...weight("600"), color: c.orange },
  bigInput: { fontSize: 20, minHeight: 60 },
  ageCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    alignSelf: "flex-start",
    marginTop: 16,
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 14,
    backgroundColor: c.peach,
  },
  ageEmoji: { fontSize: 20 },
  ageText: { fontSize: 15, ...weight("600"), color: c.ink },
  choices: { gap: 12 },
  choice: {
    minHeight: 64,
    paddingHorizontal: 20,
    borderRadius: 18,
    borderWidth: 1.5,
    borderColor: c.line,
    backgroundColor: c.white,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  choiceOn: { backgroundColor: c.peach, borderColor: c.orange },
  choiceText: { fontSize: 18, ...weight("600"), color: c.ink },
  radio: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: c.line,
    alignItems: "center",
    justifyContent: "center",
  },
  radioOn: { backgroundColor: c.orange, borderColor: c.orange },
  bigPhoto: {
    alignSelf: "center",
    width: 168,
    height: 168,
    borderRadius: 84,
    backgroundColor: c.peach,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 12,
  },
  bigPhotoImage: { width: 168, height: 168, borderRadius: 84 },
  bigCamera: {
    position: "absolute",
    right: 6,
    bottom: 6,
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 4,
    borderColor: c.paper,
    backgroundColor: c.orange,
    alignItems: "center",
    justifyContent: "center",
  },
  photoNote: {
    textAlign: "center",
    fontSize: 14,
    color: c.muted,
    marginTop: 16,
  },
  bigTile: { minHeight: 118 },
  summaryTitle: {
    fontSize: 14,
    lineHeight: 21,
    ...weight("600"),
    color: c.ink,
  },
  tick: {
    position: "absolute",
    right: 5,
    top: 5,
    width: 17,
    height: 17,
    borderRadius: 9,
    backgroundColor: c.orange,
    alignItems: "center",
    justifyContent: "center",
  },
  day: {
    minWidth: 44,
    minHeight: 48,
    padding: 10,
    borderRadius: 12,
    backgroundColor: c.white,
    alignItems: "center",
    justifyContent: "center",
  },
  dayText: { fontSize: 12, color: c.ink, ...weight("600") },
  darkSelected: { backgroundColor: c.ink },
  lightText: { color: c.white },
  time: {
    width: "46%",
    flexGrow: 1,
    minHeight: 83,
    padding: 16,
    borderRadius: 16,
    backgroundColor: c.white,
  },
  timeTop: { flexDirection: "row", alignItems: "center", gap: 6 },
  timeTitle: { fontSize: 13, lineHeight: 21, color: c.ink, ...weight("600") },
  timeHint: { fontSize: 11, lineHeight: 18, color: c.muted, marginTop: 2 },
  done: { paddingTop: 25 },
  party: {
    alignSelf: "center",
    width: 132,
    height: 132,
    borderRadius: 38,
    backgroundColor: c.amber,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 30,
    transform: [{ rotate: "-7deg" }],
  },
  tags: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  tag: {
    backgroundColor: c.peach,
    color: c.orange,
    borderRadius: 10,
    paddingVertical: 7,
    paddingHorizontal: 10,
    fontSize: 12,
  },
});
