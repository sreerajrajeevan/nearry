import { haptic } from "../../services/haptics";
import { urgentLabel } from "../../utils/urgentLabel";
import {
  hasPostMeetingPlace,
  requiredMeetingPlaceMessage,
} from "../../utils/postLocation";
import { BackButton } from "../../components/BackButton";
import { Alert } from "../../services/appAlert";
import { ActivityArt } from "../../components/ActivityArt";
import React, { useEffect, useMemo, useReducer, useRef, useState } from "react";
import { urgentAllowed } from "../../utils/urgentPlan";
import { shareHereAllowed } from "../../utils/aroundYou";
import { aroundYouAvailable, startSharingPlan } from "../../services/aroundYou";
import { getVenue } from "../../services/venues";
import {
  PLAN_ACTIVITIES,
  composerDays,
  samePlanDay,
  planCostCents,
  planPreferencesError,
  planAsksLevel,
  planErrorSection,
  planBookingLabel,
  planAgeLabel,
  PlanDetails,
} from "../../utils/planComposer";
import { PlanCover } from "../../components/PlanCover";
import { Icon, IconName } from "../../components/Icon";
import { DateSheet, TimeSheet } from "../../components/DateTimeSheets";
import {
  View,
  Text,
  TextInput,
  ScrollView,
  TouchableOpacity,
  StyleSheet,
  AccessibilityInfo,
  Switch,
} from "react-native";
import { PostPhotosField } from "../../components/PostPhotosField";
import { LoadingState } from "../../components/LoadingState";
import { postState } from "../../utils/flowState";
import { Screen } from "../../components/Screen";
import { Input } from "../../components/Input";
import { Button } from "../../components/Button";
import { EmptyState } from "../../components/EmptyState";
import { colors, weight } from "../../theme";
import { useAuth } from "../../store/AuthContext";
import { createPost, getPost, updatePost } from "../../services/posts";
import {
  PostLocationField,
  PostMeetingSpot,
} from "../../components/PostLocationField";
import { NeedPost } from "../../services/mappers";
import { validatePostDraft } from "../../utils/validation";
import { uploadPhoto } from "../../services/photos";
import { removeUploadedPhoto } from "../../services/photoStorage";
import { createUploadQueue } from "../../services/photoUploads";
import {
  PublishingOverlay,
  type PublishPhase,
} from "../../components/PublishingOverlay";
import { useToast } from "../../store/ToastContext";
import {
  EditablePostPhoto,
  listPostPhotos,
  savePhotoSelection,
} from "../../services/postPhotos";

const NOT_HOST = "Only the host can edit this post.";

const TAG_OPTIONS = [
  "sports",
  "music",
  "food",
  "games",
  "outdoors",
  "social",
  "movies",
  "culture",
];

const pad = (n: number) => String(n).padStart(2, "0");
const fmtDate = (d: Date) =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const fmtTime = (d: Date) => {
  const h = d.getHours();
  const p = h < 12 ? "AM" : "PM";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${pad(d.getMinutes())} ${p}`;
};

function DateTimeField({
  label,
  value,
  placeholder,
  onPress,
}: {
  label: string;
  value: string | null;
  placeholder: string;
  onPress: () => void;
}) {
  return (
    <View style={styles.half}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <TouchableOpacity
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${value ?? placeholder}`}
        style={styles.pickerBox}
        activeOpacity={0.8}
        onPress={onPress}
      >
        <Text style={[styles.pickerText, !value && styles.pickerPlaceholder]}>
          {value ?? placeholder}
        </Text>
      </TouchableOpacity>
    </View>
  );
}

export function PostEditor({
  postId,
  onSaved,
  onCancel,
  initialVenueId,
  initialUrgent = false,
  header,
}: {
  /** Shown under the title of a new plan, e.g. the spare-tickets prompt. */
  header?: React.ReactNode;
  postId?: string;
  onSaved: (id: string) => void;
  onCancel?: () => void;
  /** Opened from a venue's "players short?" link: start the plan there. */
  initialVenueId?: string;
  /** Preselect "Players needed now". */
  initialUrgent?: boolean;
}) {
  const { profile, demoMode } = useAuth();
  const [original, setOriginal] = useState<NeedPost | null>(null);
  const [loading, setLoading] = useState(!!postId);
  const [loadError, setLoadError] = useState("");
  const [retry, setRetry] = useState(0);

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [venue, setVenue] = useState<PostMeetingSpot | null>(null);
  const [unfinishedLocation, setUnfinishedLocation] = useState(false);
  const [startsAtDate, setStartsAtDate] = useState<Date | null>(() => {
    if (postId || !(initialVenueId || initialUrgent)) return null;
    // Short of players: today, at the next full hour.
    const next = new Date();
    next.setHours(next.getHours() + 1, 0, 0, 0);
    return next;
  });
  const [urgent, setUrgent] = useState(!postId && initialUrgent);
  const [autoAccept, setAutoAccept] = useState(false);
  const [shareHere, setShareHere] = useState(false);
  const canShareHere =
    !postId && aroundYouAvailable() && shareHereAllowed(startsAtDate);
  useEffect(() => {
    if (shareHere && !canShareHere) setShareHere(false);
  }, [shareHere, canShareHere]);
  const canUrgent = !postId && urgentAllowed(startsAtDate);
  useEffect(() => {
    if (urgent && !canUrgent) setUrgent(false);
  }, [urgent, canUrgent]);
  useEffect(() => {
    if (postId || !initialVenueId) return;
    let live = true;
    void getVenue(initialVenueId)
      .then((v) => {
        if (live && v) setVenue({ name: v.name, venueId: v.id });
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [postId, initialVenueId]);
  const [expiresAtDate, setExpiresAtDate] = useState<Date | null>(null);
  const [picker, setPicker] = useState<{
    field: "startsAt" | "expiresAt";
    mode: "date" | "time";
  } | null>(null);
  const [vacancies, setVacancies] = useState(2);
  const [cost, setCost] = useState("");
  const [genderPref, setGenderPref] = useState<
    "male" | "female" | "any" | undefined
  >("any");
  const [photos, setPhotos] = useState<EditablePostPhoto[]>([]);
  const [phase, setPhase] = useState<PublishPhase | null>(null);
  const toast = useToast();
  // Photos upload in the background as soon as they're picked.
  const authorIdRef = useRef("demo-user");
  authorIdRef.current = profile?.id ?? "demo-user";
  const uploads = useMemo(
    () =>
      createUploadQueue(
        (uri) => uploadPhoto(authorIdRef.current, uri, "posts"),
        removeUploadedPhoto,
      ),
    [],
  );
  const [, uploadsChanged] = useReducer((n: number) => n + 1, 0);
  useEffect(() => uploads.subscribe(uploadsChanged), [uploads]);
  const savedPhotoUrls = useRef<string[]>([]);
  const photosRef = useRef<EditablePostPhoto[]>([]);
  photosRef.current = photos;
  const published = useRef(false);
  useEffect(
    () => () => {
      // Leaving without publishing: delete photos uploaded in this visit.
      if (!published.current)
        for (const photo of photosRef.current)
          if (!photo.uploadedUrl) uploads.cancel(photo.uri);
    },
    [uploads],
  );
  const changePhotos = (next: EditablePostPhoto[]) => {
    const kept = new Set(next.map((photo) => photo.uri));
    for (const photo of photos)
      if (!photo.uploadedUrl && !kept.has(photo.uri)) uploads.cancel(photo.uri);
    for (const photo of next) if (!photo.uploadedUrl) uploads.start(photo.uri);
    setPhotos(next);
  };
  const publishLock = useRef(false);

  const [tags, setTags] = useState<string[]>([]);
  const [activity, setActivity] = useState<PlanDetails["activity"]>();
  const [duration, setDuration] =
    useState<NonNullable<PlanDetails["durationMinutes"]>>(60);
  const [level, setLevel] = useState<NonNullable<PlanDetails["level"]>>("any");
  const [rideMode, setRideMode] = useState<"any" | "bike" | "car">("any");
  const [venueBooked, setVenueBooked] = useState(false);
  const [costMode, setCostMode] =
    useState<NonNullable<PlanDetails["costMode"]>>("free");
  const [ageMin, setAgeMin] = useState("18"),
    [ageMax, setAgeMax] = useState("100");
  const [ageOpen, setAgeOpen] = useState(false);
  const [advanced, setAdvanced] = useState(false);
  const [durationOpen, setDurationOpen] = useState(false);
  // Set by a tap on Post/Save; from then on the warning follows the form.
  const [attempted, setAttempted] = useState(false);
  const sectionY = useRef<Record<number, number>>({});
  const scrollRef = useRef<ScrollView>(null);
  const [publishing, setPublishing] = useState(false);
  // Only ask what fits the activity: no skill level for a movie, no booking for a walk.
  const asksLevel = planAsksLevel(activity);
  const bookingLabel = planBookingLabel(activity);
  // Editing has no category step, so later steps move up by one.
  const hiddenSections = postId && activity !== "ride" ? 1 : 0;

  useEffect(() => {
    if (!postId) return;
    let active = true;
    setLoading(true);
    setLoadError("");
    void Promise.all([getPost(postId), listPostPhotos(postId)])
      .then(([post, savedPhotos]) => {
        if (!active) return;
        if (!post) throw new Error("Post not found.");
        if (!profile || post.authorId !== profile.id) throw new Error(NOT_HOST);
        if (!postState(post).canEdit)
          throw new Error("Only upcoming, open posts can be edited.");
        setOriginal(post);
        setActivity(post.planDetails?.activity ?? "other");
        setDuration(post.planDetails?.durationMinutes ?? 60);
        setLevel(post.planDetails?.level ?? "any");
        setRideMode(post.planDetails?.rideMode ?? "any");
        setVenueBooked(post.planDetails?.venueBooked ?? false);
        setCostMode(
          post.planDetails?.costMode ?? (post.costCents ? "person" : "free"),
        );
        setAgeMin(String(post.planDetails?.ageMin ?? 18));
        setAgeMax(String(post.planDetails?.ageMax ?? 100));
        setAgeOpen(!!planAgeLabel(post.planDetails ?? {}));
        setTitle(post.title);
        setDescription(post.description);
        setStartsAtDate(new Date(post.startsAt));
        setExpiresAtDate(
          post.expiresAt && new Date(post.expiresAt).getTime() > Date.now()
            ? new Date(post.expiresAt)
            : null,
        );
        setVacancies(post.vacancies);
        setCost(
          post.planDetails?.costMode === "split"
            ? String((post.planDetails.totalCostCents ?? 0) / 100)
            : post.costCents == null
              ? ""
              : String(post.costCents / 100),
        );
        setTags(post.tags);
        setGenderPref(post.genderPreference ?? "any");
        if (post.venueId || post.venueName || post.location)
          setVenue({
            venueId: post.venueId,
            name: post.venueName ?? "",
            location: post.location,
          });
        savedPhotoUrls.current = savedPhotos.map((photo) => photo.photo_url);
        setPhotos(
          savedPhotos.map((photo) => ({
            uri: photo.photo_url,
            uploadedUrl: photo.photo_url,
          })),
        );
      })
      .catch((e) => {
        if (active)
          setLoadError(
            e instanceof Error
              ? e.message
              : "Could not load the post and photos.",
          );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [postId, retry, profile?.id]);

  if (!profile && !demoMode) {
    return (
      <Screen keyboard>
        <EmptyState title="Sign in required" hint="Log in to create a post." />
      </Screen>
    );
  }

  const toggleTag = (tag: string) =>
    setTags((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag],
    );

  const applyPicked = (d: Date) => {
    if (!picker) return;
    if (picker.field === "startsAt") setStartsAtDate(d);
    else setExpiresAtDate(d);
  };

  const openSavedPost = (id: string) => {
    if (!postId) {
      setTitle("");
      setDescription("");
      setVenue(null);
      setUnfinishedLocation(false);
      setStartsAtDate(null);
      setExpiresAtDate(null);
      setVacancies(2);
      setCost("");
      setTags([]);
      setActivity(undefined);
      setDuration(60);
      setLevel("any");
      setVenueBooked(false);
      setCostMode("free");
      setAgeMin("18");
      setAgeMax("100");
      setAdvanced(false);
      setGenderPref("any");
      setPhotos([]);
      setAttempted(false);
    }
    haptic("success");
    onSaved(id);
  };

  const showProblem = (message: string) => {
    const section = planErrorSection(message);
    const y = sectionY.current[section];
    if (y !== undefined)
      scrollRef.current?.scrollTo({ y: Math.max(0, y - 16), animated: true });
    AccessibilityInfo.announceForAccessibility(message);
  };
  /** The first thing on the page still stopping this plan from being saved. */
  const checkDraft = () => {
    // Collect every problem, then report the first one on the page.
    const problems: string[] = [];
    const flag = (message: string) => {
      problems.push(message);
    };
    if (!activity) {
      flag("Choose what you’re planning.");
    }
    const preferences: PlanDetails = {
      activity,
      durationMinutes: duration,
      level: asksLevel ? level : "any",
      ...(activity === "ride" && rideMode !== "any" ? { rideMode } : {}),
      venueBooked: !!bookingLabel && venueBooked,
      costMode,
      ageMin: ageOpen ? Number(ageMin) : 18,
      ageMax: ageOpen ? Number(ageMax) : 100,
      ...(costMode === "split"
        ? { totalCostCents: Math.round(Number(cost) * 100) }
        : {}),
    };
    const preferenceError = planPreferencesError(preferences);
    if (preferenceError) {
      flag(preferenceError);
    }
    if (
      unfinishedLocation ||
      !hasPostMeetingPlace({
        venueId: venue?.venueId,
        venueName: venue?.name,
        location: venue?.location,
      })
    ) {
      flag(requiredMeetingPlaceMessage);
    }
    if (unfinishedLocation || (venue && !venue.name.trim())) {
      flag(
        "Choose a meeting place or add its coordinates, or clear the field to leave it out.",
      );
    }
    if (!startsAtDate) {
      flag("Pick a date and time for your post.");
    }
    const startsAt = startsAtDate;
    const expiresAt = expiresAtDate;
    const costCents = planCostCents(costMode, cost, vacancies);
    if (costMode !== "free" && costCents === undefined) {
      flag("Enter a valid amount for this plan.");
    }
    if (
      cost.trim() &&
      (!Number.isFinite(Number(cost.trim())) || Number(cost.trim()) < 0)
    ) {
      flag("Cost must be a non-negative number, or leave it empty.");
    }
    const err = validatePostDraft({
      title,
      description,
      startsAt,
      expiresAt,
      vacancies,
      costCents,
    });
    if (err) flag(err);
    if (original && vacancies < original.joinedCount) {
      flag(
        `Spots cannot be below the ${original.joinedCount} approved participants.`,
      );
    }
    const problem = [...problems].sort(
      (a, b) => planErrorSection(a) - planErrorSection(b),
    )[0];
    return { problem, preferences, startsAt, expiresAt, costCents };
  };
  const handlePublish = async () => {
    if (publishLock.current) return;
    const { problem, preferences, startsAt, expiresAt, costCents } =
      checkDraft();
    setAttempted(true);
    if (problem) {
      showProblem(problem);
      return;
    }
    if (!startsAt) return;
    publishLock.current = true;
    setPublishing(true);
    setPhase("working");
    const began = Date.now();
    const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
    // Photos keep uploading while the plan saves.
    const uploaded = uploads.settle(
      photos.filter((photo) => !photo.uploadedUrl).map((photo) => photo.uri),
    );
    let id: string;
    const details = {
      planDetails: preferences,
      title: title.trim(),
      description: description.trim(),
      venueId: venue?.venueId || undefined,
      location: venue?.location,
      venueName: venue?.name || undefined,
      startsAt: startsAt.toISOString(),
      expiresAt: expiresAt?.toISOString(),
      vacancies,
      costCents,
      tags,
      genderPreference: genderPref ?? ("any" as const),
    };
    try {
      const authorId = profile?.id ?? "demo-user";
      id = postId
        ? (
            await updatePost(postId, {
              ...details,
              venueId: venue?.venueId || null,
              location: venue?.location ?? null,
              venueName: venue?.name || null,
              expiresAt: details.expiresAt ?? null,
              costCents: costCents ?? null,
            })
          ).id
        : (
            await createPost(authorId, {
              ...details,
              urgent: urgent && urgentAllowed(startsAt),
              autoAccept,
            })
          ).id;
    } catch (e) {
      setPhase(null);
      publishLock.current = false;
      setPublishing(false);
      Alert.alert(
        postId ? "Could not save changes" : "Failed to publish",
        e instanceof Error ? e.message : "Please try again.",
      );
      return;
    }
    published.current = true;
    // The plan is saved: from here nothing stops it opening.
    let photoMissed = false;
    const urls = await uploaded;
    const ready = photos.map((photo) => ({
      ...photo,
      uploadedUrl: photo.uploadedUrl ?? urls.get(photo.uri) ?? undefined,
    }));
    const changed =
      ready.map((photo) => photo.uploadedUrl).join("|") !==
      savedPhotoUrls.current.join("|");
    if (ready.some((photo) => !photo.uploadedUrl)) photoMissed = true;
    else if (changed) {
      for (let attempt = 0; attempt < 3; attempt++) {
        const result = await savePhotoSelection(id, ready, () =>
          Promise.reject(new Error("Photo not uploaded")),
        );
        if (!result.error) break;
        if (attempt === 2) photoMissed = true;
        else await wait(1000 * (attempt + 1));
      }
    }
    let shareProblem = "";
    if (!postId && shareHere && shareHereAllowed(startsAt)) {
      try {
        await startSharingPlan(id, details.title);
      } catch (e) {
        shareProblem = e instanceof Error ? e.message : "Please try again.";
      }
    }
    await wait(Math.max(0, 700 - (Date.now() - began)));
    setPhase("done");
    await wait(1100);
    setPhase(null);
    publishLock.current = false;
    setPublishing(false);
    openSavedPost(id);
    if (photoMissed)
      toast(
        postId
          ? "Changes saved, but the new photo didn't upload. Try it again from Edit."
          : "Your plan is live, but the photo didn't upload. Add it from Edit.",
        "image",
      );
    else if (shareProblem)
      toast(`Not shared right here yet. ${shareProblem}`, "radio");
  };

  if (loading)
    return (
      <Screen>
        <LoadingState label="Getting your post and photos…" layout="detail" />
      </Screen>
    );
  if (loadError)
    return (
      <Screen>
        <EmptyState title="Could not open this editor" hint={loadError} />
        {/* Retrying can't help when this isn't your plan. */}
        {loadError !== NOT_HOST && (
          <Button title="Retry" onPress={() => setRetry((n) => n + 1)} />
        )}
        {onCancel && (
          <Button
            title="Back"
            variant={loadError === NOT_HOST ? "primary" : "ghost"}
            onPress={onCancel}
          />
        )}
      </Screen>
    );
  const days = composerDays();
  const formError = attempted ? (checkDraft().problem ?? "") : "";
  const errorSection = formError ? planErrorSection(formError) : null;
  const missing = [
    !activity && "activity",
    title.trim().length < 4 && "title",
    description.trim().length < 10 && "details",
    !startsAtDate && "date/time",
    (!venue || unfinishedLocation) && "place",
  ].filter(Boolean);
  const preferences: PlanDetails = {
    activity,
    durationMinutes: duration,
    level: asksLevel ? level : "any",
    ...(activity === "ride" && rideMode !== "any" ? { rideMode } : {}),
    venueBooked: !!bookingLabel && venueBooked,
    costMode,
    ageMin: ageOpen ? Number(ageMin) : 18,
    ageMax: ageOpen ? Number(ageMax) : 100,
  };
  const preview: NeedPost = {
    id: "preview",
    authorId: profile?.id ?? "",
    authorName: profile?.displayName ?? "You",
    title: title || "Your plan title",
    description,
    venueName: venue?.name,
    startsAt: startsAtDate?.toISOString() ?? new Date().toISOString(),
    vacancies,
    joinedCount: 0,
    spotsLeft: vacancies,
    tags,
    genderPreference: genderPref,
    status: "open",
    createdAt: new Date().toISOString(),
    coverPhotoUrl: photos[0]?.uri,
    costCents: planCostCents(costMode, cost, vacancies),
    planDetails: preferences,
  };
  const chooseActivity = (item: (typeof PLAN_ACTIVITIES)[number]) => {
    const previous = PLAN_ACTIVITIES.find((x) => x.id === activity);
    setActivity(item.id);
    if (!planAsksLevel(item.id)) setLevel("any");
    if (!planBookingLabel(item.id)) setVenueBooked(false);
    setTags((current) => [
      ...new Set([...current.filter((t) => t !== previous?.tag), item.tag]),
    ]);
  };
  const chooseDay = (date: Date) => {
    const next = new Date(date);
    next.setHours(
      startsAtDate?.getHours() ?? 19,
      startsAtDate?.getMinutes() ?? 0,
      0,
      0,
    );
    if (next.getTime() <= Date.now()) {
      const soon = new Date(
        Math.ceil((Date.now() + 30 * 60_000) / (15 * 60_000)) * 15 * 60_000,
      );
      if (soon.toDateString() === date.toDateString())
        next.setTime(soon.getTime());
    }
    setStartsAtDate(next);
  };
  return (
    <Screen keyboard>
      <PublishingOverlay phase={phase} editing={!!postId} />
      <ScrollView
        ref={scrollRef}
        style={{ flex: 1 }}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.scroll}
        keyboardShouldPersistTaps="handled"
      >
        {postId && (
          <BackButton disabled={publishing} onPress={() => onCancel?.()} />
        )}
        <View style={styles.pageTop}>
          <Text style={styles.eyebrow}>
            {postId ? "A FEW LITTLE CHANGES" : "GOOD COMPANY STARTS HERE"}
          </Text>
          <Text accessibilityRole="header" style={styles.pageTitle}>
            {postId ? "Edit your plan" : "What’s the plan?"}
          </Text>
          <Text style={styles.help}>
            Make it easy for someone nearby to say “I’m in”.
          </Text>
          <View
            accessibilityRole="progressbar"
            accessibilityLabel={`${5 - missing.length} of 5 essentials added`}
            style={styles.progress}
          >
            <View
              style={[
                styles.progressFill,
                { width: `${Math.max(0, (5 - missing.length) / 5) * 100}%` },
              ]}
            />
          </View>
        </View>
        {!postId && header}
        {/* The category is fixed once posted: changing it would change the
            whole plan. Only a ride keeps its bike or car choice. */}
        {(!postId || activity === "ride") && (
          <PlanSection
            number={1}
            error={errorSection === 1 ? formError : ""}
            onY={(y) => (sectionY.current[1] = y)}
            title={postId ? "Your ride" : "What are you planning?"}
          >
            {!postId && (
              <View
                style={styles.activities}
                accessibilityRole="radiogroup"
                accessibilityLabel="Plan activity"
              >
                {PLAN_ACTIVITIES.map((item) => (
                  <TouchableOpacity
                    key={item.id}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: activity === item.id }}
                    aria-checked={activity === item.id}
                    accessibilityLabel={item.label}
                    disabled={publishing}
                    onPress={() => chooseActivity(item)}
                    style={[
                      styles.activity,
                      activity === item.id && styles.activitySelected,
                    ]}
                  >
                    <View style={styles.activityArt}>
                      {item.art ? (
                        <ActivityArt artwork={item.art} size={50} />
                      ) : (
                        <View style={styles.activityIcon}>
                          <Icon
                            name={
                              ("icon" in item ? item.icon : "plus") as IconName
                            }
                            size={22}
                            color={colors.amberDeep}
                          />
                        </View>
                      )}
                    </View>
                    <Text
                      style={[
                        styles.activityText,
                        activity === item.id && styles.activityTextOn,
                      ]}
                      numberOfLines={1}
                    >
                      {item.label}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            )}
            {activity === "ride" && (
              <Choices
                label="Ride type"
                value={rideMode}
                onChange={(v) => setRideMode(v as typeof rideMode)}
                items={[
                  { value: "any", label: "Either" },
                  { value: "bike", label: "Bike" },
                  { value: "car", label: "Car" },
                ]}
                disabled={publishing}
              />
            )}
          </PlanSection>
        )}
        <PlanSection
          number={2 - hiddenSections}
          error={errorSection === 2 ? formError : ""}
          onY={(y) => (sectionY.current[2] = y)}
          title="Give it a title"
        >
          <Input
            label="Title"
            placeholder={
              PLAN_ACTIVITIES.find((item) => item.id === activity)?.title ||
              "Give your plan a title"
            }
            clearable
            value={title}
            maxLength={80}
            onChangeText={setTitle}
            editable={!publishing}
          />
          <Text style={styles.counter}>{title.length}/80</Text>
          <Input
            label="Details"
            placeholder="A little about the plan, what to bring, where to meet…"
            value={description}
            maxLength={1000}
            onChangeText={setDescription}
            editable={!publishing}
            multiline
            numberOfLines={3}
            style={styles.multiline}
          />
          <Text style={styles.help}>
            At least 10 characters, so people know what to expect.
          </Text>
          <PostPhotosField
            photos={photos}
            onChange={changePhotos}
            uploadStatus={
              photos[0] && !photos[0].uploadedUrl
                ? uploads.status(photos[0].uri)
                : undefined
            }
            disabled={publishing}
          />
        </PlanSection>
        <PlanSection
          number={3 - hiddenSections}
          error={errorSection === 3 ? formError : ""}
          onY={(y) => (sectionY.current[3] = y)}
          title="When"
        >
          <View style={styles.row}>
            {days.map((day) => (
              <TouchableOpacity
                key={day.label}
                accessibilityRole="button"
                accessibilityState={{
                  selected: samePlanDay(startsAtDate, day.date),
                }}
                disabled={publishing}
                onPress={() => chooseDay(day.date)}
                style={[
                  styles.day,
                  samePlanDay(startsAtDate, day.date) && styles.daySelected,
                ]}
              >
                <Text
                  style={[
                    styles.dayTitle,
                    samePlanDay(startsAtDate, day.date) && styles.light,
                  ]}
                >
                  {day.label}
                </Text>
                <Text
                  style={[
                    styles.dayDate,
                    samePlanDay(startsAtDate, day.date) && styles.light,
                  ]}
                >
                  {day.date.toLocaleDateString("en-IN", {
                    day: "numeric",
                    month: "short",
                  })}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
          <View style={styles.row}>
            <DateTimeField
              label="Choose date"
              value={startsAtDate ? fmtDate(startsAtDate) : null}
              placeholder="More dates"
              onPress={() => setPicker({ field: "startsAt", mode: "date" })}
            />
            <DateTimeField
              label="Start time"
              value={startsAtDate ? fmtTime(startsAtDate) : null}
              placeholder="Pick a time"
              onPress={() => setPicker({ field: "startsAt", mode: "time" })}
            />
          </View>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel="Plan duration"
            disabled={publishing}
            style={styles.settingRow}
            onPress={() => setDurationOpen(!durationOpen)}
          >
            <View style={styles.flex}>
              <Text style={styles.label}>Duration</Text>
              <Text style={styles.help}>How much time to set aside</Text>
            </View>
            <Text style={styles.label}>
              {duration < 60
                ? `${duration} min`
                : `${duration / 60} ${duration === 60 ? "hour" : "hours"}`}
              ⌄
            </Text>
          </TouchableOpacity>
          {durationOpen && (
            <Choices
              label="Duration"
              value={String(duration)}
              onChange={(value) => {
                setDuration(Number(value) as typeof duration);
                setDurationOpen(false);
              }}
              items={[30, 60, 90, 120, 180, 240].map((n) => ({
                value: String(n),
                label: n < 60 ? `${n} min` : `${n / 60} hr`,
              }))}
              disabled={publishing}
            />
          )}
        </PlanSection>
        <PlanSection
          number={4 - hiddenSections}
          error={errorSection === 4 ? formError : ""}
          onY={(y) => (sectionY.current[4] = y)}
          title="Where"
        >
          <PostLocationField
            required={!postId}
            value={venue}
            onChange={setVenue}
            onDraftChange={setUnfinishedLocation}
            disabled={publishing}
          />
          {bookingLabel && (
            <TouchableOpacity
              accessibilityRole="switch"
              accessibilityLabel={bookingLabel}
              accessibilityState={{ checked: venueBooked }}
              aria-checked={venueBooked}
              onPress={() => setVenueBooked(!venueBooked)}
              disabled={publishing}
              style={styles.settingRow}
            >
              <View style={styles.flex}>
                <Text style={styles.label}>{bookingLabel}</Text>
                <Text style={styles.help}>
                  Let people know if booking is still needed.
                </Text>
              </View>
              <View style={[styles.toggle, venueBooked && styles.toggleOn]}>
                <View
                  style={[
                    styles.toggleThumb,
                    venueBooked && { alignSelf: "flex-end" },
                  ]}
                />
              </View>
            </TouchableOpacity>
          )}
        </PlanSection>
        <PlanSection
          number={5 - hiddenSections}
          error={errorSection === 5 ? formError : ""}
          onY={(y) => (sectionY.current[5] = y)}
          title="Who can join"
        >
          <Text style={styles.label}>People needed</Text>
          <View style={styles.stepper}>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Fewer people"
              disabled={
                publishing ||
                vacancies <= Math.max(1, original?.joinedCount ?? 0)
              }
              style={styles.stepBtn}
              onPress={() =>
                setVacancies((v) =>
                  Math.max(1, original?.joinedCount ?? 0, v - 1),
                )
              }
            >
              <Text style={styles.stepText}>−</Text>
            </TouchableOpacity>
            <View>
              <TextInput
                accessibilityLabel="People needed"
                accessibilityHint="Enter a whole number from 1 to 100"
                value={vacancies === 0 ? "" : String(vacancies)}
                keyboardType="number-pad"
                inputMode="numeric"
                selectTextOnFocus
                editable={!publishing}
                onChangeText={(text) => {
                  if (/^\d*$/.test(text))
                    setVacancies(Math.min(100, Number(text)));
                }}
                onBlur={() =>
                  setVacancies((value) =>
                    Math.min(
                      100,
                      Math.max(1, original?.joinedCount ?? 0, value),
                    ),
                  )
                }
                style={styles.stepValue}
              />
              <Text style={[styles.help, { textAlign: "center" }]}>
                more {vacancies === 1 ? "person" : "people"}
              </Text>
            </View>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="More people"
              disabled={publishing || vacancies >= 100}
              style={styles.stepBtn}
              onPress={() => setVacancies((v) => Math.min(100, v + 1))}
            >
              <Text style={styles.stepText}>+</Text>
            </TouchableOpacity>
          </View>
          <Text style={styles.help}>
            Type a number or use + / −. Maximum 100.
          </Text>
          <Choices
            label="Gender"
            value={genderPref ?? "any"}
            onChange={(v) => setGenderPref(v as typeof genderPref)}
            items={[
              { value: "any", label: "Anyone" },
              { value: "female", label: "Women" },
              { value: "male", label: "Men" },
            ]}
            disabled={publishing}
          />
          {asksLevel && (
            <>
              <Choices
                label="Experience level"
                value={level}
                onChange={(v) => setLevel(v as typeof level)}
                items={[
                  { value: "any", label: "Any" },
                  { value: "beginner", label: "Beginner" },
                  { value: "intermediate", label: "Intermediate" },
                  { value: "advanced", label: "Advanced" },
                ]}
                disabled={publishing}
              />
              <Text style={styles.help}>
                Level is a guide for the group, not a verified skill rating.
              </Text>
            </>
          )}
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel={
              ageOpen ? "Remove age limit" : "Set an age range"
            }
            accessibilityState={{ expanded: ageOpen }}
            disabled={publishing}
            onPress={() => {
              if (ageOpen) {
                setAgeMin("18");
                setAgeMax("100");
              }
              setAgeOpen(!ageOpen);
            }}
            style={styles.settingRow}
          >
            <View style={styles.flex}>
              <Text style={styles.label}>Age</Text>
              <Text style={styles.help}>
                {ageOpen
                  ? "Only people in this range can request to join."
                  : "Any adult (18+)"}
              </Text>
            </View>
            <Text style={styles.ageLink}>
              {ageOpen ? "Remove limit" : "Set an age range"}
            </Text>
          </TouchableOpacity>
          {ageOpen && (
            <View style={styles.row}>
              <View style={styles.half}>
                <Input
                  label="Minimum age"
                  keyboardType="number-pad"
                  value={ageMin}
                  maxLength={3}
                  onChangeText={(v) => setAgeMin(v.replace(/[^0-9]/g, ""))}
                  editable={!publishing}
                />
              </View>
              <View style={styles.half}>
                <Input
                  label="Maximum age"
                  keyboardType="number-pad"
                  value={ageMax}
                  maxLength={3}
                  onChangeText={(v) => setAgeMax(v.replace(/[^0-9]/g, ""))}
                  editable={!publishing}
                />
              </View>
            </View>
          )}
          {postId && (
            <Text style={styles.help}>
              Your preferences must include the people already approved.
            </Text>
          )}
          {!postId && (
            <>
              {canUrgent && (
                <View style={styles.switchRow}>
                  <View style={styles.switchText}>
                    <Text style={styles.label}>
                      {urgentLabel(activity)} now
                    </Text>
                    <Text style={styles.switchHint}>
                      Alert people nearby who turned this on.
                    </Text>
                  </View>
                  <Switch
                    accessibilityLabel={`${urgentLabel(activity)} now — alert people nearby`}
                    value={urgent}
                    onValueChange={setUrgent}
                    disabled={publishing}
                    trackColor={{ true: colors.amber }}
                  />
                </View>
              )}
              {canShareHere && (
                <View style={styles.switchRow}>
                  <View style={styles.switchText}>
                    <Text style={styles.label}>Show to people right here</Text>
                    <Text style={styles.switchHint}>
                      Shares this plan over Bluetooth with people in the same
                      place who tap Look around. Stops on its own.
                    </Text>
                  </View>
                  <Switch
                    accessibilityLabel="Show to people right here over Bluetooth"
                    value={shareHere}
                    onValueChange={setShareHere}
                    disabled={publishing}
                    trackColor={{ true: colors.amber }}
                  />
                </View>
              )}
              <View style={styles.switchRow}>
                <View style={styles.switchText}>
                  <Text style={styles.label}>Accept people automatically</Text>
                  <Text style={styles.switchHint}>
                    Until the plan is full. Age, audience and blocks still
                    apply.
                  </Text>
                </View>
                <Switch
                  accessibilityLabel="Accept people automatically until full"
                  value={autoAccept}
                  onValueChange={setAutoAccept}
                  disabled={publishing}
                  trackColor={{ true: colors.amber }}
                />
              </View>
            </>
          )}
        </PlanSection>
        <PlanSection
          number={6 - hiddenSections}
          error={errorSection === 6 ? formError : ""}
          onY={(y) => (sectionY.current[6] = y)}
          title="Cost"
        >
          <Choices
            label="How costs work"
            value={costMode}
            onChange={(v) => setCostMode(v as typeof costMode)}
            items={[
              { value: "free", label: "Free" },
              { value: "split", label: "Split fee" },
              { value: "person", label: "Per person" },
            ]}
            disabled={publishing}
          />
          {costMode !== "free" && (
            <Input
              label={
                costMode === "split"
                  ? "Total to split (₹)"
                  : "Amount per person (₹)"
              }
              value={cost}
              onChangeText={(v) => setCost(v.replace(/[^0-9.]/g, ""))}
              keyboardType="decimal-pad"
              editable={!publishing}
            />
          )}
          {costMode === "split" && (
            <Text style={styles.help}>
              About ₹
              {(
                (planCostCents(costMode, cost, vacancies) ?? 0) / 100
              ).toLocaleString("en-IN")}{" "}
              each with you + {vacancies} people. Final shares may vary if the
              group is smaller.
            </Text>
          )}
          <Text style={styles.help}>
            Arrange any payments with the group. Nearry doesn’t collect them.
          </Text>
        </PlanSection>
        <PlanSection
          number={7 - hiddenSections}
          error={errorSection === 7 ? formError : ""}
          onY={(y) => (sectionY.current[7] = y)}
          title="A little peace of mind"
        >
          <View style={styles.settingRow}>
            <Icon name="shield" size={22} />
            <View style={styles.flex}>
              <Text style={styles.label}>
                {autoAccept
                  ? "People who fit join straight away"
                  : "You approve each request"}
              </Text>
              <Text style={styles.help}>
                {autoAccept
                  ? "Until the plan is full, then the plan closes to new people."
                  : "Only approved people join your private plan group."}
              </Text>
            </View>
          </View>
          <View style={styles.settingRow}>
            <Icon name="message-circle" size={22} />
            <View style={styles.flex}>
              <Text style={styles.label}>A group for this plan</Text>
              <Text style={styles.help}>
                Already-in members and future approvals are added automatically.
                Leave the group to leave the plan and free your spot.
              </Text>
            </View>
          </View>
          <Text style={styles.help}>
            Your plan is visible to people discovering nearby plans.
          </Text>
          <TouchableOpacity
            accessibilityRole="button"
            disabled={publishing}
            onPress={() => setAdvanced(!advanced)}
            style={styles.settingRow}
          >
            <Text style={styles.label}>Tags & request deadline</Text>
            <Icon name={advanced ? "chevron-up" : "chevron-down"} size={18} />
          </TouchableOpacity>
          {advanced && (
            <>
              <View style={styles.chips}>
                {TAG_OPTIONS.map((tag) => (
                  <TouchableOpacity
                    key={tag}
                    accessibilityRole="button"
                    accessibilityState={{ selected: tags.includes(tag) }}
                    onPress={() => toggleTag(tag)}
                    style={[
                      styles.chip,
                      tags.includes(tag) && styles.chipSelected,
                    ]}
                  >
                    <Text
                      style={[
                        styles.chipText,
                        tags.includes(tag) && styles.light,
                      ]}
                    >
                      #{tag}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
              <View style={styles.row}>
                <DateTimeField
                  label="Requests close — date"
                  value={expiresAtDate ? fmtDate(expiresAtDate) : null}
                  placeholder="Optional"
                  onPress={() =>
                    setPicker({ field: "expiresAt", mode: "date" })
                  }
                />
                <DateTimeField
                  label="Time"
                  value={expiresAtDate ? fmtTime(expiresAtDate) : null}
                  placeholder="Optional"
                  onPress={() =>
                    setPicker({ field: "expiresAt", mode: "time" })
                  }
                />
              </View>
              {expiresAtDate && (
                <Button
                  title="Clear request deadline"
                  variant="ghost"
                  onPress={() => setExpiresAtDate(null)}
                />
              )}
            </>
          )}
        </PlanSection>
        <PlanSection
          number={8 - hiddenSections}
          error={errorSection === 8 ? formError : ""}
          onY={(y) => (sectionY.current[8] = y)}
          title="A quick preview"
        >
          <Text style={styles.previewAuthor}>
            {profile?.displayName ?? "You"} · you’re hosting
          </Text>
          <View style={styles.previewRow}>
            <View style={styles.previewCover}>
              <PlanCover post={preview} fill artworkSize={90} />
            </View>
            <View style={styles.flex}>
              <Text style={styles.previewTitle}>{preview.title}</Text>
              <Text style={styles.help}>
                {startsAtDate
                  ? startsAtDate.toLocaleString("en-IN", {
                      weekday: "short",
                      day: "numeric",
                      month: "short",
                      hour: "numeric",
                      minute: "2-digit",
                    })
                  : "Choose a date & time"}
              </Text>
              <Text style={styles.help}>
                {venue?.name || "Pick a meeting place"}
              </Text>
              <Text style={styles.previewMeta}>
                {genderPref === "female"
                  ? "Women only"
                  : genderPref === "male"
                    ? "Men only"
                    : "Anyone"}{" "}
                · {vacancies} spots
              </Text>
              <Text style={styles.previewMeta}>
                {costMode === "free"
                  ? "Free"
                  : `₹${((preview.costCents ?? 0) / 100).toLocaleString("en-IN")} each`}
              </Text>
            </View>
          </View>
        </PlanSection>
      </ScrollView>
      <View style={styles.footer}>
        {!!formError && (
          <Text accessibilityRole="alert" style={styles.formError}>
            {formError}
          </Text>
        )}
        <Text style={styles.footerHint}>
          {missing.length
            ? "Still needed: " + missing.join(", ")
            : "Looks good. Ready for a new hello?"}
        </Text>
        <Button
          title={postId ? "Save changes" : "Post plan"}
          loading={publishing}
          // Always tappable: with something missing, the tap scrolls to it.
          onPress={() => void handlePublish()}
        />
      </View>
      {!publishing && picker?.mode === "date" && (
        <DateSheet
          visible
          value={picker.field === "startsAt" ? startsAtDate : expiresAtDate}
          onPick={(date) => {
            applyPicked(date);
            setPicker(null);
          }}
          onClose={() => setPicker(null)}
        />
      )}
      {!publishing && picker?.mode === "time" && (
        <TimeSheet
          visible
          value={picker.field === "startsAt" ? startsAtDate : expiresAtDate}
          onPick={applyPicked}
          onClose={() => setPicker(null)}
        />
      )}
    </Screen>
  );
}

function PlanSection({
  number,
  title,
  error,
  onY,
  children,
}: {
  number: number;
  title: string;
  /** Shown at the top of the section, which is outlined in red. */
  error?: string;
  onY?: (y: number) => void;
  children: React.ReactNode;
}) {
  return (
    <View
      onLayout={(e) => onY?.(e.nativeEvent.layout.y)}
      style={[styles.section, !!error && styles.sectionError]}
    >
      <View style={styles.sectionTop}>
        <Text style={styles.sectionNumber}>{number}</Text>
        <Text accessibilityRole="header" style={styles.sectionTitle}>
          {title}
        </Text>
      </View>
      {!!error && (
        <View style={styles.sectionErrorRow}>
          <Icon name="alert-circle" size={15} color={colors.red} />
          <Text accessibilityRole="alert" style={styles.sectionErrorText}>
            {error}
          </Text>
        </View>
      )}
      {children}
    </View>
  );
}
function Choices({
  label,
  value,
  onChange,
  items,
  disabled,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  items: { value: string; label: string }[];
  disabled: boolean;
}) {
  return (
    <View style={{ marginVertical: 8 }}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <View
        style={styles.chips}
        accessibilityRole="radiogroup"
        accessibilityLabel={label}
      >
        {items.map((item) => (
          <TouchableOpacity
            key={item.value}
            accessibilityRole="radio"
            accessibilityLabel={item.label}
            accessibilityState={{ checked: value === item.value }}
            aria-checked={value === item.value}
            disabled={disabled}
            onPress={() => onChange(item.value)}
            style={[styles.chip, value === item.value && styles.chipSelected]}
          >
            <Text
              style={[styles.chipText, value === item.value && styles.light]}
            >
              {item.label}
            </Text>
          </TouchableOpacity>
        ))}
      </View>
    </View>
  );
}
const styles = StyleSheet.create({
  scroll: { paddingBottom: 20 },
  pageTop: { paddingTop: 20, paddingBottom: 22 },
  eyebrow: {
    fontSize: 10,
    letterSpacing: 1.5,
    ...weight("700"),
    color: colors.amberDeep,
  },
  pageTitle: {
    fontSize: 30,
    lineHeight: 37,
    ...weight("700"),
    color: colors.ink,
    marginTop: 7,
  },
  help: {
    fontSize: 12,
    lineHeight: 18,
    color: colors.textDim,
    marginVertical: 3,
  },
  progress: {
    height: 4,
    borderRadius: 4,
    backgroundColor: colors.border,
    marginTop: 18,
    overflow: "hidden",
  },
  progressFill: { height: 4, backgroundColor: colors.amber },
  section: {
    backgroundColor: colors.surface,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 16,
    marginBottom: 12,
  },
  sectionTop: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginBottom: 17,
  },
  sectionNumber: {
    width: 25,
    height: 25,
    borderRadius: 13,
    overflow: "hidden",
    backgroundColor: colors.amberBright,
    color: colors.night,
    fontSize: 12,
    ...weight("700"),
    textAlign: "center",
    lineHeight: 25,
  },
  sectionTitle: { fontSize: 17, ...weight("700"), color: colors.ink, flex: 1 },
  switchRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginTop: 16,
  },
  switchText: { flex: 1 },
  switchHint: { fontSize: 13, lineHeight: 18, color: colors.textDim },
  // Three equal tiles a row; a tile left alone on the last row keeps its size.
  activities: {
    flexDirection: "row",
    flexWrap: "wrap",
    rowGap: 8,
    justifyContent: "space-between",
  },
  activity: {
    width: "31.8%",
    minHeight: 96,
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: colors.border,
    backgroundColor: colors.background,
    paddingVertical: 10,
    paddingHorizontal: 4,
  },
  activitySelected: {
    backgroundColor: colors.amberSoft,
    borderColor: colors.amber,
  },
  activityArt: {
    width: 52,
    height: 52,
    alignItems: "center",
    justifyContent: "center",
  },
  activityIcon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.amberSoft,
  },
  activityText: {
    fontSize: 12,
    ...weight("700"),
    color: colors.gray800,
    textAlign: "center",
  },
  activityTextOn: { color: colors.ink },
  counter: {
    textAlign: "right",
    fontSize: 11,
    color: colors.textDim,
    marginTop: -9,
    marginBottom: 12,
  },
  multiline: { height: 90, textAlignVertical: "top" },
  row: {
    flexDirection: "row",
    gap: 8,
    alignItems: "flex-start",
    marginVertical: 5,
  },
  half: { flex: 1, minWidth: 0 },
  day: {
    flex: 1,
    minHeight: 63,
    borderRadius: 14,
    backgroundColor: colors.background,
    alignItems: "center",
    justifyContent: "center",
    padding: 4,
  },
  daySelected: { backgroundColor: colors.ink },
  dayTitle: { fontSize: 12, ...weight("700"), color: colors.text },
  dayDate: { fontSize: 10, color: colors.textDim, marginTop: 3 },
  light: { color: colors.onAccent },
  fieldLabel: {
    fontSize: 12,
    ...weight("600"),
    color: colors.textDim,
    marginBottom: 8,
  },
  pickerBox: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 13,
    minHeight: 48,
    padding: 10,
    justifyContent: "center",
  },
  pickerText: { fontSize: 13, color: colors.text, ...weight("600") },
  pickerPlaceholder: { color: colors.textDim },
  settingRow: {
    flexDirection: "row",
    gap: 10,
    alignItems: "center",
    paddingVertical: 12,
  },
  flex: { flex: 1, minWidth: 0 },
  label: { fontSize: 13, ...weight("600"), color: colors.text },
  ageLink: { fontSize: 13, ...weight("700"), color: colors.amberDeep },
  toggle: {
    width: 44,
    height: 26,
    borderRadius: 15,
    padding: 3,
    backgroundColor: colors.border,
  },
  toggleOn: { backgroundColor: colors.accent },
  toggleThumb: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: colors.surface,
  },
  stepper: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: colors.background,
    borderRadius: 16,
    padding: 8,
    marginVertical: 10,
  },
  stepBtn: {
    width: 48,
    height: 48,
    borderRadius: 13,
    backgroundColor: colors.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  stepText: { fontSize: 24, color: colors.text },
  // A visible white box so people see they can tap and type a number.
  stepValue: {
    width: 88,
    minHeight: 52,
    paddingVertical: 4,
    fontSize: 26,
    ...weight("700"),
    color: colors.ink,
    textAlign: "center",
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.lineStrong,
    borderRadius: 14,
  },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  chip: {
    minHeight: 44,
    paddingHorizontal: 13,
    paddingVertical: 11,
    borderRadius: 13,
    backgroundColor: colors.background,
  },
  chipSelected: { backgroundColor: colors.accent },
  chipText: { fontSize: 12, ...weight("600"), color: colors.text },
  previewAuthor: { fontSize: 12, color: colors.textDim, marginBottom: 12 },
  previewRow: { flexDirection: "row", gap: 12 },
  previewCover: {
    width: 92,
    minHeight: 120,
    borderRadius: 15,
    overflow: "hidden",
  },
  previewTitle: {
    fontSize: 16,
    ...weight("700"),
    color: colors.text,
    marginBottom: 5,
  },
  previewMeta: {
    fontSize: 12,
    ...weight("600"),
    color: colors.text,
    marginTop: 5,
  },
  footer: {
    paddingTop: 9,
    paddingBottom: 9,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  footerHint: {
    fontSize: 11,
    color: colors.textDim,
    textAlign: "center",
    marginBottom: 8,
  },
  formError: { fontSize: 12, color: colors.red, marginVertical: 5 },
  sectionError: { borderColor: colors.red, borderWidth: 1.5 },
  sectionErrorRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 6,
    marginBottom: 10,
    padding: 10,
    borderRadius: 12,
    backgroundColor: colors.dangerSoft,
  },
  sectionErrorText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 18,
    color: colors.red,
    ...weight("600"),
  },
  photoHint: { fontSize: 12, color: colors.textDim },
  publish: { marginTop: 12 },
  clearBtn: { fontSize: 12, color: colors.accent },
});
