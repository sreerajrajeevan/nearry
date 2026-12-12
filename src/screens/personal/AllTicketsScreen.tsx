import React, { useCallback, useState } from "react";
import { FlatList, StyleSheet, Text, View } from "react-native";
import { useFocusEffect } from "@react-navigation/native";
import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { PersonalStackParamList } from "../../navigation/types";
import { Screen } from "../../components/Screen";
import { BackButton } from "../../components/BackButton";
import { PageHeading } from "../../components/PageHeading";
import { Button } from "../../components/Button";
import { EmptyState } from "../../components/EmptyState";
import { EnterView } from "../../components/Motion";
import { RowListSkeleton } from "../../components/Skeletons";
import { PostTicketsPrompt, TicketCard } from "../../components/SpareTickets";
import { listNearbyTickets } from "../../services/tickets";
import { TicketListing } from "../../utils/tickets";
import { colors, typography } from "../../theme";

type Props = NativeStackScreenProps<PersonalStackParamList, "AllTickets">;

export function AllTicketsScreen({ route, navigation }: Props) {
  const { latitude, longitude, label } = route.params;
  const [tickets, setTickets] = useState<TicketListing[]>([]);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    try {
      setTickets(await listNearbyTickets({ latitude, longitude }));
      setState("ready");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't load tickets.");
      setState("error");
    }
  }, [latitude, longitude]);
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );
  return (
    <Screen>
      <FlatList
        data={tickets}
        keyExtractor={(t) => t.id}
        contentContainerStyle={styles.list}
        ListHeaderComponent={
          <>
            <BackButton onPress={() => navigation.goBack()} />
            <PageHeading
              compact
              title="Spare tickets"
              greeting={label ? `Near ${label}` : "Near you"}
            />
            <PostTicketsPrompt
              onPress={() => navigation.navigate("PostTickets")}
            />
          </>
        }
        ListEmptyComponent={
          state === "loading" ? (
            <RowListSkeleton label="Finding spare tickets" square />
          ) : state === "error" ? (
            <>
              <EmptyState title="Tickets could not load" hint={error} />
              <Button title="Try again" onPress={() => void load()} />
            </>
          ) : (
            <EmptyState
              title="No spare tickets nearby right now"
              hint="When someone nearby can't use their movie or event tickets, they'll show up here."
            />
          )
        }
        ItemSeparatorComponent={() => <View style={{ height: 12 }} />}
        renderItem={({ item, index }) => (
          <EnterView index={Math.min(index, 6)}>
            <TicketCard
              wide
              ticket={item}
              onPress={() =>
                navigation.navigate("TicketDetails", { ticketId: item.id })
              }
            />
          </EnterView>
        )}
        ListFooterComponent={
          tickets.length ? (
            <Text style={styles.footer}>
              Tickets disappear when the show starts.
            </Text>
          ) : null
        }
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  list: { paddingBottom: 40 },
  footer: {
    ...typography.bodySmall,
    color: colors.textFaint,
    textAlign: "center",
    marginTop: 16,
  },
});
