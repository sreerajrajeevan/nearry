import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { BackButton } from "../../components/BackButton";
import { Icon } from "../../components/Icon";
import { PageHeading } from "../../components/PageHeading";
import { QrCode } from "../../components/QrCode";
import { Screen } from "../../components/Screen";
import { PersonalStackParamList } from "../../navigation/types";
import { colors, weight } from "../../theme";
import { passQrValue } from "../../utils/bookingPass";
import { formatTime, formatWhen } from "../../utils/format";

type Props = NativeStackScreenProps<PersonalStackParamList, "BookingPass">;

/** The pass a customer shows at the venue for a confirmed booking. */
export function BookingPassScreen({ route, navigation }: Props) {
  const { code, offerTitle, businessName, slot, partySize, checkedInAt } =
    route.params;
  return (
    <Screen scroll style={styles.page}>
      <BackButton onPress={() => navigation.goBack()} />
      <PageHeading greeting="Show this at the venue" title="Your pass" />
      <View style={styles.card}>
        {!!businessName && <Text style={styles.venue}>{businessName}</Text>}
        <Text style={styles.offer}>{offerTitle}</Text>
        <Text style={styles.meta}>
          {formatWhen(slot)} · {partySize}{" "}
          {partySize === 1 ? "person" : "people"}
        </Text>
        <View style={styles.qr}>
          <QrCode value={passQrValue(code)} size={230} />
        </View>
        <Text style={styles.code} accessibilityLabel={`Pass code ${code}`}>
          {code}
        </Text>
        {checkedInAt ? (
          <View style={styles.done}>
            <Icon name="check-circle" size={16} color={colors.success} />
            <Text style={styles.doneText}>
              Checked in at {formatTime(checkedInAt)}
            </Text>
          </View>
        ) : (
          <Text style={styles.hint}>
            The business scans this code, or types the code above.
          </Text>
        )}
      </View>
      <Text style={styles.note}>
        This pass works once, for this booking only. Don't share it.
      </Text>
    </Screen>
  );
}

const styles = StyleSheet.create({
  page: { gap: 14, paddingBottom: 32 },
  card: {
    backgroundColor: colors.night,
    borderRadius: 28,
    padding: 24,
    alignItems: "center",
    gap: 6,
  },
  venue: { fontSize: 14, color: colors.amberBright, ...weight("700") },
  offer: {
    fontSize: 24,
    lineHeight: 30,
    color: "#FFFFFF",
    textAlign: "center",
    ...weight("800"),
  },
  meta: { fontSize: 14, color: "#D1D5DB", textAlign: "center" },
  qr: { marginTop: 14, borderRadius: 16, overflow: "hidden" },
  code: {
    marginTop: 12,
    fontSize: 26,
    letterSpacing: 3,
    color: colors.amber,
    ...weight("800"),
  },
  hint: { fontSize: 13, color: "#9CA3AF", textAlign: "center" },
  done: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: colors.successSoft,
    borderRadius: 20,
    paddingHorizontal: 12,
    paddingVertical: 6,
    marginTop: 4,
  },
  doneText: { fontSize: 13, color: colors.success, ...weight("700") },
  note: { fontSize: 13, lineHeight: 19, color: colors.textDim },
});
