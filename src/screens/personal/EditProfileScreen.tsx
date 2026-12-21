import { Alert } from "../../services/appAlert";
import { BackButton } from "../../components/BackButton";
import { PageHeading } from "../../components/PageHeading";
import React, { useState } from "react";
import { Text, StyleSheet, ScrollView, TouchableOpacity } from "react-native";
import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { Screen } from "../../components/Screen";
import { Button } from "../../components/Button";
import { Input } from "../../components/Input";
import { EmptyState } from "../../components/EmptyState";
import { Avatar } from "../../components/Avatar";
import { colors, typography, spacing } from "../../theme";
import { PersonalStackParamList } from "../../navigation/types";
import { useAuth } from "../../store/AuthContext";
import { updateProfile } from "../../services/profile";
import { uploadAvatar } from "../../services/avatars";
import { useAvatarPicker } from "../../hooks/useAvatarPicker";

type Props = NativeStackScreenProps<PersonalStackParamList, "EditProfile">;

export function EditProfileScreen({ navigation }: Props) {
  const { pickAvatar, avatarCropper } = useAvatarPicker();
  const { profile, refreshProfile } = useAuth();
  const [name, setName] = useState(profile?.displayName ?? "");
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
    setSaving(true);
    try {
      let avatarUrl: string | undefined;
      if (newPhoto) {
        setUploading(true);
        avatarUrl = await uploadAvatar(profile.id, newPhoto);
        setUploading(false);
      }
      await updateProfile(profile.id, {
        displayName: trimmed,
        avatarUrl,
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
  photoRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    marginBottom: spacing.md,
  },
  photoLink: { ...typography.label, color: colors.accent },
  formError: {
    ...typography.body,
    color: colors.red,
    marginVertical: spacing.sm,
  },
  btn: { marginTop: spacing.lg },
});
