import { Alert } from "../../services/appAlert";
import { personalProfileReady } from "../../utils/profileReadiness";
import { PageHeading } from "../../components/PageHeading";

import React, { useEffect, useRef, useState } from "react";
import { View, Text, ScrollView, StyleSheet } from "react-native";
import { Screen } from "../../components/Screen";
import { PersonalHeader } from "../../components/PersonalHeader";
import { VerifiedAvatar } from "../../components/VerifiedAvatar";
import { EnterView } from "../../components/Motion";
import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  shouldCelebrateVerified,
  verifiedSeenKey,
} from "../../utils/verifiedCelebration";
import { Button } from "../../components/Button";
import { EmptyState } from "../../components/EmptyState";
import { AccountMenuRow } from "../../components/AccountMenuRow";
import { MotionPressable } from "../../components/Motion";
import { Icon } from "../../components/Icon";
import { colors, typography, spacing, surfaces, weight } from "../../theme";
import { useAuth } from "../../store/AuthContext";
import {
  getMySelfieReview,
  isPersonalSelfieChecked,
  SelfieReview,
} from "../../services/selfieVerification";
import { ProfileVerificationCard } from "../../components/ProfileVerificationCard";
import { isOwnPhoneConfirmed } from "../../services/profileVerification";
import { RouteProp, useFocusEffect, useRoute } from "@react-navigation/native";
import { useCallback } from "react";
import { useUnreadCounts } from "../../hooks/useUnreadCounts";
import { PersonalTabNav, PersonalTabParamList } from "../../navigation/types";

type Props = { navigation: PersonalTabNav };
export function ProfileScreen({ navigation }: Props) {
  const { profile, session, demoMode, signOut, enterDemoMode } = useAuth();
  const { notifications, messages } = useUnreadCounts();
  const [selfieChecked, setSelfieChecked] = useState(false);
  const [phoneChecked, setPhoneChecked] = useState(false);
  const [verificationOpen, setVerificationOpen] = useState(false);
  const [profileVisit, setProfileVisit] = useState(0);
  const profileScroll = useRef<ScrollView>(null);
  const verifiedProfile = selfieChecked && phoneChecked;
  const openVerification = () => {
    setVerificationOpen(true);
    profileScroll.current?.scrollTo({ y: 0, animated: true });
  };
  const [review, setReview] = useState<SelfieReview>({ status: "unverified" });
  const [reviewLoaded, setReviewLoaded] = useState(false);
  const route = useRoute<RouteProp<PersonalTabParamList, "Profile">>();
  const celebrateParam = route.params?.celebrate;
  const [celebrate, setCelebrate] = useState(false);
  const [justVerified, setJustVerified] = useState(false);
  const celebratedFor = useRef<string | undefined>(undefined);
  useFocusEffect(
    useCallback(() => {
      let alive = true;
      setProfileVisit((visit) => visit + 1);
      if (profile && !demoMode) {
        void isPersonalSelfieChecked(profile.id)
          .then((checked) => {
            if (alive) setSelfieChecked(checked);
          })
          .catch(() => {
            if (alive) setSelfieChecked(false);
          });
        void isOwnPhoneConfirmed(profile.id)
          .then((checked) => {
            if (alive) setPhoneChecked(checked);
          })
          .catch(() => {
            if (alive) setPhoneChecked(false);
          });
        void getMySelfieReview(profile.id)
          .then((next) => {
            if (alive) setReview(next);
          })
          .catch(() => {})
          .finally(() => {
            if (alive) setReviewLoaded(true);
          });
      } else {
        setSelfieChecked(false);
        setPhoneChecked(false);
        setReview({ status: "unverified" });
        setReviewLoaded(true);
      }
      return () => {
        alive = false;
      };
    }, [profile?.id, demoMode]),
  );
  useEffect(() => {
    if (!profile || !reviewLoaded) return;
    let alive = true;
    const key = verifiedSeenKey(profile.id);
    const verified = verifiedProfile && review.status === "verified";
    void AsyncStorage.getItem(key)
      .catch(() => null)
      .then((seen) => {
        if (!alive) return;
        if (!verified) {
          // A removed check can be celebrated again after a new approval.
          if (seen && review.status !== "verified")
            void AsyncStorage.removeItem(key).catch(() => {});
          return;
        }
        const fromNotification =
          !!celebrateParam && celebratedFor.current !== celebrateParam;
        if (
          !shouldCelebrateVerified({
            verified,
            reviewedAt: review.reviewedAt,
            seen,
            fromNotification,
          })
        )
          return;
        celebratedFor.current = celebrateParam;
        if (celebrateParam) navigation.setParams({ celebrate: undefined });
        setJustVerified(false);
        setCelebrate(true);
        if (review.reviewedAt)
          void AsyncStorage.setItem(key, review.reviewedAt).catch(() => {});
      });
    return () => {
      alive = false;
    };
  }, [
    profile?.id,
    reviewLoaded,
    verifiedProfile,
    review.status,
    review.reviewedAt,
    celebrateParam,
  ]);
  useFocusEffect(
    useCallback(
      () => () => {
        // Leaving the profile ends the moment; the green tick stays.
        setCelebrate(false);
        setJustVerified(false);
      },
      [],
    ),
  );
  const [signingOut, setSigningOut] = useState(false);
  const signOutLock = useRef(false);
  const leave = async () => {
    if (signOutLock.current) return;
    signOutLock.current = true;
    setSigningOut(true);
    try {
      await signOut();
    } catch (error) {
      Alert.alert(
        "Couldn’t sign out",
        error instanceof Error ? error.message : "Please try again.",
      );
    } finally {
      signOutLock.current = false;
      setSigningOut(false);
    }
  };
  if (!profile)
    return (
      <Screen>
        <EmptyState title="Not signed in" hint="Log in to view your profile." />
      </Screen>
    );
  return (
    <Screen>
      <ScrollView
        ref={profileScroll}
        keyboardShouldPersistTaps="handled"
        testID="profile-screen"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.scroll}
      >
        <PersonalHeader />
        <PageHeading
          compact
          title="Profile"
          subtitle="Your space. Everything in one place."
        />
        {demoMode && (
          <View style={styles.demo}>
            <Icon name="info" size={16} color={colors.amberDeep} />
            <Text style={styles.demoCopy}>
              Demo profile · sample data, nothing you do here is saved
            </Text>
          </View>
        )}
        <View style={styles.identity}>
          <VerifiedAvatar
            name={profile.displayName || "Neighbour"}
            uri={profile.avatarUrl}
            verified={verifiedProfile}
            celebrate={celebrate}
            onCelebrated={() => setJustVerified(true)}
          />
          <Text style={styles.name} numberOfLines={1}>
            {profile.displayName || "Your profile"}
          </Text>
          {verifiedProfile && (!celebrate || justVerified) ? (
            <View style={styles.verifiedRow}>
              <View style={styles.verifiedPill}>
                <Icon name="check-circle" size={13} color={colors.success} />
                <Text style={styles.verifiedPillText}>Verified</Text>
              </View>
              <Text style={styles.member}>Personal account</Text>
            </View>
          ) : (
            <Text style={styles.member}>Personal account</Text>
          )}
          {justVerified && (
            <EnterView style={styles.cheer}>
              <Text style={styles.cheerTitle} accessibilityRole="alert">
                You’re verified! 🎉
              </Text>
              <Text style={styles.cheerBody}>
                Your green tick now shows on your profile and the plans you
                host.
              </Text>
            </EnterView>
          )}
          {!!profile.bio && <Text style={styles.bio}>{profile.bio}</Text>}
          {profile.interests.length > 0 && (
            <View style={styles.interests}>
              {profile.interests.map((interest) => (
                <View key={interest} style={styles.interest}>
                  <Text style={styles.interestText}>{interest}</Text>
                </View>
              ))}
            </View>
          )}
          <MotionPressable
            style={styles.edit}
            accessibilityRole="button"
            accessibilityLabel={
              personalProfileReady(profile)
                ? "Edit profile"
                : "Complete profile"
            }
            onPress={() =>
              navigation.navigate(
                personalProfileReady(profile)
                  ? "EditProfile"
                  : "CompleteProfile",
              )
            }
          >
            <Icon name="edit-2" size={15} color={colors.ink} />
            <Text style={styles.editText}>
              {personalProfileReady(profile)
                ? "Edit profile"
                : "Complete profile to host or join"}
            </Text>
          </MotionPressable>
        </View>
        {!demoMode && reviewLoaded && (
          <ProfileVerificationCard
            key={`${profile.id}:${profileVisit}`}
            userId={profile.id}
            selfieChecked={selfieChecked}
            selfiePending={review.status === "pending"}
            phoneChecked={phoneChecked}
            expanded={verificationOpen}
            onProceed={openVerification}
            onSelfie={() => navigation.navigate("SelfieVerification")}
            onPhoneConfirmed={() => setPhoneChecked(true)}
          />
        )}
        <View style={styles.quick}>
          {(
            [
              {
                icon: "bookmark",
                title: "Saved",
                count: 0,
                go: () => navigation.navigate("SavedPlans"),
              },
              {
                icon: "calendar",
                title: "My activity",
                count: 0,
                go: () => navigation.navigate("Activity"),
              },
              {
                icon: "message-circle",
                title: "Messages",
                count: messages,
                go: () => navigation.navigate("Messages"),
              },
              {
                icon: "bell",
                title: "Notifications",
                count: notifications,
                go: () => navigation.navigate("Notifications"),
              },
            ] as const
          ).map((item) => (
            <MotionPressable
              key={item.title}
              accessibilityRole="button"
              accessibilityLabel={
                item.count ? `${item.title}, ${item.count} unread` : item.title
              }
              onPress={item.go}
              style={styles.quickTile}
            >
              <View style={styles.quickIcon}>
                <Icon name={item.icon} size={20} color={colors.ink} />
                {item.count > 0 && (
                  <View style={styles.quickBadge}>
                    <Text style={styles.quickBadgeText}>
                      {item.count > 99 ? "99+" : item.count}
                    </Text>
                  </View>
                )}
              </View>
              <Text style={styles.quickTitle}>{item.title}</Text>
            </MotionPressable>
          ))}
        </View>
        <Text style={styles.section} accessibilityRole="header">
          Settings & privacy
        </Text>
        <View style={styles.group}>
          <AccountMenuRow
            icon="shield"
            title="Verify profile"
            hint="Selfie and phone number"
            onPress={openVerification}
          />
          <View style={styles.divider} />
          <AccountMenuRow
            icon="shield"
            title="Safety & privacy"
            hint="Blocked people, reports and account deletion"
            onPress={() => navigation.navigate("SafetyPrivacy")}
          />
          <View style={styles.divider} />
          <AccountMenuRow
            icon="sliders"
            title="Notification preferences"
            hint="Choose which updates you receive"
            onPress={() => navigation.navigate("NotificationSettings")}
          />
          <View style={styles.divider} />
          <AccountMenuRow
            icon="book-open"
            title="Privacy policy"
            hint="How Nearry handles your information"
            onPress={() => navigation.navigate("Legal", { page: "privacy" })}
          />
        </View>
        {!!session?.user.email && (
          <View style={styles.email}>
            <Icon name="lock" size={14} />
            <View style={styles.personCopy}>
              <Text style={styles.emailLabel}>Signed in with</Text>
              <Text style={styles.emailValue} selectable>
                {session.user.email}
              </Text>
            </View>
          </View>
        )}
        {demoMode && (
          <Button
            title="Explore the business demo"
            variant="secondary"
            onPress={() => enterDemoMode("business")}
            style={styles.demoSwitch}
          />
        )}
        <Button
          title={demoMode ? "Leave demo" : "Log out"}
          variant="ghost"
          loading={signingOut}
          onPress={() =>
            Alert.alert(
              demoMode ? "Leave the demo?" : "Log out?",
              demoMode
                ? "You’ll go back to the welcome screen."
                : "You’ll need to sign in again to use Nearry.",
              [
                { text: "Stay", style: "cancel" },
                {
                  text: demoMode ? "Leave demo" : "Log out",
                  style: "destructive",
                  onPress: () => void leave(),
                },
              ],
            )
          }
          style={styles.logout}
        />
      </ScrollView>
    </Screen>
  );
}
const styles = StyleSheet.create({
  scroll: { paddingBottom: spacing.xl },
  title: {
    ...typography.title,
    fontSize: 28,
    lineHeight: 35,
    color: colors.text,
    marginTop: spacing.md,
  },
  intro: {
    ...typography.bodySmall,
    color: colors.textDim,
    marginTop: 5,
    marginBottom: spacing.lg,
  },
  demo: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    padding: 12,
    borderRadius: 14,
    backgroundColor: colors.amberSoft,
    marginBottom: spacing.md,
  },
  demoCopy: { ...typography.caption, color: colors.amberDeep, flex: 1 },
  identity: {
    ...surfaces.card,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 24,
    padding: 20,
    alignItems: "center",
  },
  verifiedRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    marginTop: 6,
  },
  verifiedPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 999,
    backgroundColor: colors.successSoft,
  },
  verifiedPillText: {
    fontSize: 12,
    lineHeight: 16,
    color: colors.success,
    ...weight("800"),
  },
  cheer: {
    marginTop: 14,
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: 16,
    backgroundColor: colors.successSoft,
    alignSelf: "stretch",
    alignItems: "center",
  },
  cheerTitle: {
    ...typography.title,
    fontSize: 18,
    lineHeight: 24,
    color: colors.success,
    ...weight("800"),
    textAlign: "center",
  },
  cheerBody: {
    ...typography.bodySmall,
    color: colors.success,
    marginTop: 2,
    textAlign: "center",
  },
  quick: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
    marginTop: spacing.md,
  },
  quickTile: {
    flexBasis: "47%",
    flexGrow: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    minHeight: 64,
    padding: 12,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
  },
  quickIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.amberSoft,
  },
  quickBadge: {
    position: "absolute",
    top: -4,
    right: -6,
    minWidth: 20,
    height: 20,
    paddingHorizontal: 4,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.amber,
  },
  quickBadgeText: { fontSize: 11, ...weight("800"), color: colors.night },
  quickTitle: {
    ...typography.bodySmall,
    color: colors.ink,
    ...weight("700"),
    flexShrink: 1,
  },
  nameRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  verified: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    backgroundColor: colors.success,
  },
  verifiedText: { fontSize: 11, color: "#FFFFFF", ...weight("800") },
  personCopy: { flex: 1, minWidth: 0 },
  name: {
    ...typography.title,
    color: colors.ink,
    fontSize: 24,
    lineHeight: 30,
    marginTop: 12,
    ...weight("800"),
    textAlign: "center",
  },
  member: {
    ...typography.bodySmall,
    color: colors.textDim,
    marginTop: 2,
    textAlign: "center",
  },
  bio: {
    ...typography.body,
    color: colors.text,
    marginTop: 12,
    textAlign: "center",
  },
  interests: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "center",
    gap: 6,
    marginTop: 12,
  },
  interest: {
    backgroundColor: colors.amberSoft,
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 14,
  },
  interestText: { ...typography.caption, color: colors.ink, ...weight("700") },
  edit: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    alignSelf: "stretch",
    marginTop: 16,
    minHeight: 44,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  editText: { ...typography.label, color: colors.ink },
  section: {
    ...typography.heading,
    color: colors.text,
    marginTop: 28,
    marginBottom: 12,
  },
  group: {
    ...surfaces.card,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 20,
    overflow: "hidden",
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.border,
    marginLeft: 66,
  },
  email: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginTop: spacing.lg,
    paddingHorizontal: 4,
  },
  emailLabel: { ...typography.caption, color: colors.textDim },
  emailValue: { ...typography.bodySmall, color: colors.text, flexShrink: 1 },
  demoSwitch: { marginTop: spacing.lg },
  logout: { marginTop: spacing.md },
});
