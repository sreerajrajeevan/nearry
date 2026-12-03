import { PlanListSkeleton } from "../../components/Skeletons";
import { BackButton } from "../../components/BackButton";
import React, { useEffect, useMemo, useState } from "react";
import {
  SectionList,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { PersonalStackParamList } from "../../navigation/types";
import { Screen } from "../../components/Screen";
import { PageHeading } from "../../components/PageHeading";
import { FilterTabs } from "../../components/FilterTabs";
import { Button } from "../../components/Button";
import { EmptyState } from "../../components/EmptyState";
import { Icon } from "../../components/Icon";
import { useAuth } from "../../store/AuthContext";
import { usePagedQuery } from "../../hooks/usePagedQuery";
import { listPostsPage, subscribeToPosts } from "../../services/posts";
import { NeedPost } from "../../services/mappers";
import { formatTime } from "../../utils/format";
import {
  MyPostTone,
  MyPostsFilter,
  dateTile,
  groupMyPosts,
  myPostStatus,
  relativeDay,
} from "../../utils/myPosts";
import { colors, typography, spacing, weight } from "../../theme";

type Props = NativeStackScreenProps<PersonalStackParamList, "MyPosts">;
const filters: { key: MyPostsFilter; label: string }[] = [
  { key: "all", label: "All" },
  { key: "upcoming", label: "Coming up" },
  { key: "past", label: "Past" },
  { key: "cancelled", label: "Cancelled" },
];

const emptyCopy: Record<MyPostsFilter, { title: string; hint: string }> = {
  all: {
    title: "Your first hello starts here",
    hint: "Create a plan. It shows here straight away, even before anyone joins.",
  },
  upcoming: {
    title: "Nothing coming up",
    hint: "Create a plan and it will show here with the people joining.",
  },
  past: {
    title: "No past plans yet",
    hint: "Plans move here once their time has passed.",
  },
  cancelled: {
    title: "No cancelled plans",
    hint: "Plans you cancel are kept here.",
  },
};

/** Tile and pill colours for each state, so live plans stand out at a glance. */
const toneStyle: Record<
  MyPostTone,
  { tileBg: string; tileText: string; pillBg: string; pillText: string }
> = {
  live: {
    tileBg: colors.ink,
    tileText: colors.white,
    pillBg: colors.successSoft,
    pillText: colors.success,
  },
  full: {
    tileBg: colors.ink,
    tileText: colors.white,
    pillBg: colors.amberSoft,
    pillText: colors.amberDeep,
  },
  closed: {
    tileBg: colors.ink,
    tileText: colors.white,
    pillBg: colors.surfaceRaised,
    pillText: colors.textDim,
  },
  ended: {
    tileBg: colors.surfaceRaised,
    tileText: colors.textDim,
    pillBg: colors.surfaceRaised,
    pillText: colors.textDim,
  },
  cancelled: {
    tileBg: colors.dangerSoft,
    tileText: colors.red,
    pillBg: colors.dangerSoft,
    pillText: colors.red,
  },
};

function MyPostCard({
  post,
  now,
  onPress,
}: {
  post: NeedPost;
  now: Date;
  onPress: () => void;
}) {
  const status = myPostStatus(post, now.getTime());
  const tone = toneStyle[status.tone];
  const tile = dateTile(post.startsAt);
  const when = relativeDay(post.startsAt, now);
  const upcoming = status.tone !== "ended" && status.tone !== "cancelled";
  const soon = upcoming && (when === "Today" || when === "Tomorrow");
  const total = Math.max(post.vacancies, post.joinedCount, 1);
  const filled = Math.min(1, post.joinedCount / total);
  return (
    <TouchableOpacity
      accessibilityRole="button"
      accessibilityLabel={`${post.title}. ${status.label}. ${tile.weekday} ${tile.day} ${tile.month}, ${formatTime(post.startsAt)}, ${when}. ${post.joinedCount} of ${post.vacancies} joined. Manage post`}
      activeOpacity={0.7}
      style={[styles.card, !upcoming && styles.cardMuted]}
      onPress={onPress}
    >
      <View style={[styles.tile, { backgroundColor: tone.tileBg }]}>
        <Text style={[styles.tileWeekday, { color: tone.tileText }]}>
          {tile.weekday}
        </Text>
        <Text style={[styles.tileDay, { color: tone.tileText }]}>
          {tile.day}
        </Text>
        <Text style={[styles.tileMonth, { color: tone.tileText }]}>
          {tile.month}
        </Text>
      </View>
      <View style={styles.body}>
        <View style={styles.topLine}>
          <View style={[styles.pill, { backgroundColor: tone.pillBg }]}>
            <View style={[styles.dot, { backgroundColor: tone.pillText }]} />
            <Text style={[styles.pillText, { color: tone.pillText }]}>
              {status.label}
            </Text>
          </View>
          <Text style={[styles.when, soon && styles.whenSoon]}>{when}</Text>
        </View>
        <Text
          numberOfLines={2}
          style={[
            styles.title,
            !upcoming && styles.titleMuted,
            status.tone === "cancelled" && styles.titleCancelled,
          ]}
        >
          {post.title}
        </Text>
        <View style={styles.metaRow}>
          <Icon name="clock" size={13} color={colors.textFaint} />
          <Text style={[styles.meta, styles.time]} numberOfLines={1}>
            {formatTime(post.startsAt)}
          </Text>
          {!!post.venueName && (
            <>
              <Icon name="map-pin" size={13} color={colors.textFaint} />
              <Text style={[styles.meta, styles.place]} numberOfLines={1}>
                {post.venueName}
              </Text>
            </>
          )}
        </View>
        <View style={styles.peopleRow}>
          <Icon name="users" size={13} color={colors.textFaint} />
          <Text style={styles.meta}>
            {post.joinedCount} of {post.vacancies} joined
          </Text>
          <View style={styles.track}>
            <View
              style={[
                styles.fill,
                {
                  width: `${filled * 100}%`,
                  backgroundColor: upcoming ? colors.amber : colors.lineStrong,
                },
              ]}
            />
          </View>
          <Icon name="chevron-right" size={18} color={colors.textFaint} />
        </View>
      </View>
    </TouchableOpacity>
  );
}

/** All of the signed-in host's posts, including posts with no requests. */
export function MyPostsScreen({ navigation }: Props) {
  const { profile } = useAuth();
  const myId = profile?.id;
  const [filter, setFilter] = useState<MyPostsFilter>("all"),
    [now, setNow] = useState(() => new Date());
  const {
    items: posts,
    state,
    refreshing,
    refresh: load,
    cursor,
    loadMore,
    loadingMore,
    moreError,
  } = usePagedQuery(
    `my-posts:${myId}:${filter}`,
    (cursor) =>
      myId
        ? listPostsPage(
            {
              authorId: myId,
              status: filter === "cancelled" ? "cancelled" : "all",
              sort: "newest",
              ...(filter === "upcoming"
                ? { from: new Date().toISOString(), excludeCancelled: true }
                : filter === "past"
                  ? { until: new Date().toISOString(), excludeCancelled: true }
                  : {}),
            },
            cursor,
          )
        : Promise.resolve({ items: [], cursor: null }),
    subscribeToPosts,
  );

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(timer);
  }, []);

  const sections = useMemo(
    () => (state === "ready" ? groupMyPosts(posts, filter, now) : []),
    [posts, filter, now, state],
  );
  // Counts only when every post is loaded, so they are never wrong.
  const summary = useMemo(() => {
    if (state !== "ready" || cursor || filter !== "all" || !posts.length)
      return "Your plans and the people joining them.";
    const all = groupMyPosts(posts, "all", now);
    const count = (kind: string) =>
      all.filter((s) => s.kind === kind).reduce((n, s) => n + s.data.length, 0);
    const upcoming = count("upcoming"),
      past = count("past");
    return upcoming
      ? `${upcoming} coming up · ${past} past`
      : `Nothing coming up · ${past} past`;
  }, [state, cursor, filter, posts, now]);

  return (
    <Screen>
      <SectionList
        sections={sections}
        keyExtractor={(post) => post.id}
        stickySectionHeadersEnabled={false}
        // Section headers count as rows; render a full page of posts up front.
        initialNumToRender={40}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.content}
        refreshing={refreshing}
        onRefresh={() => void load(true)}
        ListHeaderComponent={
          <>
            <BackButton onPress={() => navigation.goBack()} />
            <PageHeading
              greeting="The hellos you started."
              title="My posts"
              subtitle={summary}
            />
            <Button
              title="Create a post"
              onPress={() =>
                navigation.navigate("PersonalTabs", { screen: "CreatePost" })
              }
              style={styles.create}
            />
            <FilterTabs
              options={filters}
              selected={filter}
              onSelect={setFilter}
              label="Filter my posts"
            />
          </>
        }
        renderSectionHeader={({ section }) => (
          <View style={styles.sectionHeader}>
            {section.kind === "upcoming" && <View style={styles.liveDot} />}
            <Text accessibilityRole="header" style={styles.sectionTitle}>
              {section.title}
            </Text>
            <Text style={styles.sectionCount}>{section.data.length}</Text>
          </View>
        )}
        ListEmptyComponent={
          state === "loading" ? (
            <PlanListSkeleton label="Loading your posts" />
          ) : state === "error" ? (
            <>
              <EmptyState
                title="Couldn’t load your posts"
                hint="Check your connection and retry."
              />
              <Button title="Retry" onPress={() => void load()} />
            </>
          ) : (
            <EmptyState
              title={emptyCopy[filter].title}
              hint={emptyCopy[filter].hint}
            />
          )
        }
        ListFooterComponent={
          <>
            {moreError ? <Text style={styles.meta}>{moreError}</Text> : null}
            {cursor && (
              <Button
                title="Show older posts"
                variant="secondary"
                loading={loadingMore}
                onPress={() => void loadMore()}
                style={styles.more}
              />
            )}
          </>
        }
        renderItem={({ item: post }) => (
          <MyPostCard
            post={post}
            now={now}
            onPress={() =>
              navigation.navigate("PostDetails", { postId: post.id })
            }
          />
        )}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { flexGrow: 1, paddingBottom: spacing.xl },
  create: { marginBottom: spacing.md },
  more: { marginTop: spacing.sm },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    marginTop: spacing.lg,
    marginBottom: spacing.sm,
  },
  liveDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.success,
  },
  sectionTitle: { ...typography.heading, color: colors.text },
  sectionCount: {
    ...typography.label,
    color: colors.textFaint,
    backgroundColor: colors.surfaceRaised,
    borderRadius: 10,
    paddingHorizontal: 8,
    overflow: "hidden",
  },
  card: {
    flexDirection: "row",
    gap: 14,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 18,
    padding: 14,
    marginBottom: 10,
  },
  cardMuted: { backgroundColor: colors.background },
  tile: {
    width: 58,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 8,
    alignSelf: "flex-start",
  },
  tileWeekday: { ...typography.caption, ...weight("700"), letterSpacing: 1 },
  tileDay: {
    ...weight("800"),
    fontSize: 24,
    lineHeight: 28,
    letterSpacing: -0.5,
  },
  tileMonth: { ...typography.caption, ...weight("700"), letterSpacing: 1 },
  body: { flex: 1, minWidth: 0, gap: 6 },
  topLine: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.sm,
  },
  pill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 3,
  },
  dot: { width: 6, height: 6, borderRadius: 3 },
  pillText: { ...typography.label },
  when: { ...typography.label, color: colors.textFaint },
  whenSoon: { color: colors.amberDeep },
  title: { ...typography.heading, color: colors.text },
  titleMuted: { color: colors.textDim },
  titleCancelled: { textDecorationLine: "line-through" },
  metaRow: { flexDirection: "row", alignItems: "center", gap: 5 },
  meta: { ...typography.bodySmall, color: colors.textDim },
  time: { flexShrink: 0 },
  place: { flexShrink: 1 },
  peopleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: 2,
  },
  track: {
    flex: 1,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.surfaceRaised,
    overflow: "hidden",
    marginLeft: 4,
  },
  fill: { height: 4, borderRadius: 2 },
});
