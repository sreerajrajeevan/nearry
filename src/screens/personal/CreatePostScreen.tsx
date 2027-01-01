import React, { useCallback, useState } from "react";
import {
  useFocusEffect,
  useNavigation,
  useRoute,
  type RouteProp,
} from "@react-navigation/native";
import { PostEditor } from "./PostEditor";
import { PostTicketsPrompt } from "../../components/SpareTickets";
import { ProfileRequired } from "../../components/ProfileRequired";
import { Screen } from "../../components/Screen";
import { Button } from "../../components/Button";
import { PageHeading } from "../../components/PageHeading";
import { useAuth } from "../../store/AuthContext";
import { personalProfileReady } from "../../utils/profileReadiness";
import { PersonalTabNav, PersonalTabParamList } from "../../navigation/types";
export function CreatePostScreen() {
  const { profile } = useAuth();
  const navigation = useNavigation<PersonalTabNav>();
  const params =
    useRoute<RouteProp<PersonalTabParamList, "CreatePost">>().params;
  const [prompt, setPrompt] = useState(false);
  // The tab stays mounted, so a published plan's answers would still be there.
  const [published, setPublished] = useState(0);
  const ready = personalProfileReady(profile);
  useFocusEffect(
    useCallback(() => {
      if (!ready) setPrompt(true);
    }, [ready]),
  );
  const complete = () => {
    setPrompt(false);
    navigation.navigate("CompleteProfile");
  };
  const showMyPosts = () => {
    setPublished((count) => count + 1);
    navigation.setParams({ venueId: undefined, urgent: undefined });
    // Back from My posts goes to Discover, not to an empty form.
    navigation.navigate("Nearby");
    navigation.navigate("MyPosts");
  };
  if (!ready)
    return (
      <Screen>
        <PageHeading title="Start with a little hello" />
        <Button title="Complete my profile" onPress={complete} />
        <Button
          title="Keep browsing"
          variant="ghost"
          onPress={() => navigation.navigate("Nearby")}
        />
        <ProfileRequired
          visible={prompt}
          onComplete={complete}
          onBrowse={() => {
            setPrompt(false);
            navigation.navigate("Nearby");
          }}
        />
      </Screen>
    );
  return (
    <PostEditor
      // A new link opens a fresh editor with that venue.
      key={`${params?.venueId ?? "new"}-${published}`}
      initialVenueId={params?.venueId}
      initialUrgent={!!params?.urgent}
      header={
        <PostTicketsPrompt onPress={() => navigation.navigate("PostTickets")} />
      }
      onSaved={showMyPosts}
    />
  );
}
