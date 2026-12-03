import { Alert } from "../../services/appAlert";
import { BackButton } from "../../components/BackButton";
import { PageHeading } from "../../components/PageHeading";
import React, { useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
} from "react-native";
import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { Screen } from "../../components/Screen";
import { Button } from "../../components/Button";
import { Input } from "../../components/Input";
import { EmptyState } from "../../components/EmptyState";
import { Avatar } from "../../components/Avatar";
import { colors, typography, spacing, surfaces } from "../../theme";
import { PersonalStackParamList } from "../../navigation/types";
import { useAuth } from "../../store/AuthContext";
import { updateProfile } from "../../services/profile";
import { uploadAvatar } from "../../services/avatars";
import { useAvatarPicker } from "../../hooks/useAvatarPicker";

type Props = NativeStackScreenProps<PersonalStackParamList, "EditProfile">;

const INTERESTS = [
  "Sports",
  "Food",
  "Music",
  "Outdoors",
  "Games",
  "Culture",
  "Nightlife",
];

// Same words and order as sign-up.
const GENDERS = [
  { value: "female", label: "Woman" },
  { value: "male", label: "Man" },
  { value: "other", label: "Other" },
] as const;

/** Edit photo, name, bio, gender and interests. */
export function EditProfileScreen({ navigation }: Props) {
  const { pickAvatar, avatarCropper } = useAvatarPicker();
  const { profile, refreshProfile } = useAuth();
  const [name, setName] = useState(profile?.displayName ?? "");
  const [age, setAge] = useState(profile?.age?.toString() ?? "");
  const [bio, setBio] = useState(profile?.bio ?? "");
  const [interests, setInterests] = useState<string[]>(
    profile?.interests ?? [],
  );
  const [gender, setGender] = useState<"male" | "female" | "other" | undefined>(
    profile?.gender,
  );
  const [avatarUri, setAvatarUri] = useState<string | undefined>(
    profile?.avatarUrl,
  );
  const [newPhoto, setNewPhoto] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [formError, setFormError] = useState("");

  if (!profile) {
    return (
      <Screen>
        <EmptyState title="Not signed in" hint="Log in to edit your profile." />
      </Screen>
    );
  }

  const toggle = (tag: string) =>
    setInterests((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag],
    );

  const onPickPhoto = async () => {
    try {
      const uri = await pickAvatar();
      if (uri) {
        setNewPhoto(uri);
        setAvatarUri(uri);
      }
    } catch (e) {
      Alert.alert(
        "Could not pick photo",
        e instanceof Error ? e.message : "Please try again.",
      );
    }
  };

  const onSave = async () => {
    setFormError("");
    const trimmed = name.trim();
    if (trimmed.length < 2) {
      setFormError("Give yourself a name (min 2 characters).");
      return;
    }
    if (trimmed.length > 40) {
      setFormError("Keep the name under 40 characters.");
      return;
    }
    if (
      age &&
      (!/^\d{2,3}$/.test(age) || Number(age) < 18 || Number(age) > 100)
    ) {
      setFormError("Enter an age between 18 and 100.");
      return;
    }
    setSaving(true);
    try {
      let avatarUrl = profile.avatarUrl;
      if (newPhoto) {
        setUploading(true);
        avatarUrl = await uploadAvatar(profile.id, newPhoto);
        setUploading(false);
      }
      await updateProfile(profile.id, {
        displayName: trimmed,
        avatarUrl,
        bio: bio.trim(),
        interests,
        gender: gender ?? null,
        age: age ? Number(age) : null,
      });
      await refreshProfile();
      navigation.goBack();
    } catch (e) {
      Alert.alert(
        "Could not save",
        e instanceof Error ? e.message : "Please try again.",
      );
    } finally {
      setSaving(false);
      setUploading(false);
    }
  };

  return (
    <Screen keyboard>
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.scroll}
        keyboardShouldPersistTaps="handled"
      >
        <BackButton onPress={() => navigation.goBack()} />
        <PageHeading compact title="Edit profile." />

        <TouchableOpacity
          onPress={() => void onPickPhoto()}
          activeOpacity={0.7}
          style={styles.photoRow}
          accessibilityRole="button"
          accessibilityLabel="Change profile photo"
        >
          <Avatar name={name || "You"} size={72} uri={avatarUri} />
          <Text style={styles.photoLink}>
            {uploading ? "Uploading…" : "Change photo"}
          </Text>
        </TouchableOpacity>

        <Input
          label="Your name"
          value={name}
          onChangeText={setName}
          maxLength={40}
        />
        <Input
          label="Bio"
          value={bio}
          onChangeText={setBio}
          maxLength={500}
          multiline
          numberOfLines={3}
          style={styles.multiline}
          placeholder="A line about you"
        />

        <Text style={styles.fieldLabel}>Gender</Text>
        <View style={styles.chips}>
          {GENDERS.map((g) => {
            const sel = gender === g.value;
            return (
              <TouchableOpacity
                key={g.value}
                activeOpacity={0.7}
                onPress={() => setGender(sel ? undefined : g.value)}
                style={[styles.chip, sel && styles.chipSel]}
                accessibilityRole="button"
                accessibilityState={{ selected: sel }}
              >
                <Text style={[styles.chipText, sel && styles.chipTextSel]}>
                  {g.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        <Input
          label="Age (private)"
          value={age}
          onChangeText={(text) => setAge(text.replace(/\D/g, ""))}
          keyboardType="number-pad"
          maxLength={3}
        />
        <Text style={styles.fieldLabel}>Interests</Text>
        <View style={styles.chips}>
          {INTERESTS.map((tag) => {
            const sel = interests.includes(tag);
            return (
              <TouchableOpacity
                key={tag}
                activeOpacity={0.7}
                onPress={() => toggle(tag)}
                style={[styles.chip, sel && styles.chipSel]}
                accessibilityRole="button"
                accessibilityState={{ selected: sel }}
              >
                <Text style={[styles.chipText, sel && styles.chipTextSel]}>
                  {tag}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {formError ? <Text style={styles.formError}>{formError}</Text> : null}
        <Button
          title="Save changes"
          onPress={() => void onSave()}
          loading={saving}
          style={styles.btn}
        />
      </ScrollView>
      {avatarCropper}
    </Screen>
  );
}

const styles = StyleSheet.create({
  scroll: { paddingBottom: spacing.xl },
  header: {
    ...typography.display,
    fontSize: 32,
    color: colors.text,
    marginTop: spacing.sm,
    marginBottom: spacing.md,
  },
  photoRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    marginBottom: spacing.md,
  },
  photoLink: { ...typography.label, color: colors.accent },
  multiline: { height: 88, textAlignVertical: "top", paddingTop: spacing.md },
  fieldLabel: {
    ...typography.body,
    color: colors.textDim,
    marginBottom: spacing.sm,
    marginTop: spacing.lg,
  },
  chips: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.sm,
    marginBottom: spacing.lg,
  },
  chip: {
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 999,
    backgroundColor: colors.surface,
  },
  chipSel: { ...surfaces.selected },
  chipText: { ...typography.bodySmall, color: colors.text },
  chipTextSel: { color: colors.onGold },
  formError: {
    ...typography.body,
    color: colors.red,
    marginVertical: spacing.sm,
  },
  btn: { marginTop: spacing.lg },
});
