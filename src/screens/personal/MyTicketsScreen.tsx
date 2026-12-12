import React, { useCallback, useState } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { useFocusEffect } from "@react-navigation/native";
import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { PersonalStackParamList } from "../../navigation/types";
import { Screen } from "../../components/Screen";
import { BackButton } from "../../components/BackButton";
import { PageHeading } from "../../components/PageHeading";
import { Button } from "../../components/Button";
import { EmptyState } from "../../components/EmptyState";
import { LoadingState } from "../../components/LoadingState";
import { PostTicketsPrompt, TicketCard } from "../../components/SpareTickets";
import { myTicketActivity } from "../../services/tickets";
import { TicketListing } from "../../utils/tickets";
import { colors, typography, weight } from "../../theme";

type Props = NativeStackScreenProps<PersonalStackParamList, "MyTickets">;

/** Tickets you're passing on, and tickets you asked for. */
export function MyTicketsScreen({ navigation }: Props) {
  const [data, setData] = useState<{
    listings: TicketListing[];
    requests: TicketListing[];
  } | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    try {
      setData(await myTicketActivity());
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't load your tickets.");
    }
  }, []);
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );
  const open = (t: TicketListing) =>
    navigation.navigate("TicketDetails", { ticketId: t.id });
  return (
    <Screen>
      <ScrollView contentContainerStyle={styles.scroll}>
        <BackButton onPress={() => navigation.goBack()} />
        <PageHeading compact title="Spare tickets" greeting="Yours" />
        <PostTicketsPrompt onPress={() => navigation.navigate("PostTickets")} />
        {!data && !error && <LoadingState label="Loading your tickets" />}
        {!!error && (
          <>
            <EmptyState title="Couldn't load your tickets" hint={error} />
            <Button title="Try again" onPress={() => void load()} />
          </>
        )}
        {data && (
          <>
            <Text accessibilityRole="header" style={styles.heading}>
              Tickets you're passing on
            </Text>
            {data.listings.length === 0 ? (
              <Text style={styles.empty}>Nothing posted yet.</Text>
            ) : (
              data.listings.map((t) => (
                <View key={t.id} style={styles.item}>
                  {!!t.pendingCount && (
                    <Text style={styles.waiting}>
                      {t.pendingCount}{" "}
                      {t.pendingCount === 1 ? "request" : "requests"} waiting
                      for you
                    </Text>
                  )}
                  <TicketCard wide ticket={t} onPress={() => open(t)} />
                </View>
              ))
            )}
            <Text accessibilityRole="header" style={styles.heading}>
              Tickets you asked for
            </Text>
            {data.requests.length === 0 ? (
              <Text style={styles.empty}>
                Spare tickets from people nearby show on Home.
              </Text>
            ) : (
              data.requests.map((t) => (
                <View key={t.id} style={styles.item}>
                  <TicketCard wide ticket={t} onPress={() => open(t)} />
                </View>
              ))
            )}
          </>
        )}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  scroll: { paddingBottom: 40 },
  heading: {
    fontSize: 18,
    color: colors.text,
    ...weight("800"),
    marginTop: 18,
    marginBottom: 10,
  },
  empty: { ...typography.body, color: colors.textDim },
  item: { marginBottom: 12, gap: 6 },
  waiting: { ...typography.bodySmall, color: colors.warning, ...weight("700") },
});
