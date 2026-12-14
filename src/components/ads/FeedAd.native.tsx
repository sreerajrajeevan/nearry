import React, { useEffect, useState } from "react";
import { Image, StyleSheet, Text, View } from "react-native";
import {
  NativeAd,
  NativeAdChoicesPlacement,
  NativeAdView,
  NativeAsset,
  NativeAssetType,
  NativeMediaAspectRatio,
  NativeMediaView,
  TestIds,
} from "react-native-google-mobile-ads";
import { adsReady } from "../../services/adsSdk";
import { colors, typography, weight } from "../../theme";

/**
 * A Google native ad dressed as a plan card: picture on top with an "Ad"
 * label, then the advertiser's headline, text and button. If no ad loads,
 * nothing is shown and the feed closes up.
 */
export function FeedAd({ unitId }: { unitId: string }) {
  const [ad, setAd] = useState<NativeAd | null>(null);
  useEffect(() => {
    let live = true,
      loaded: NativeAd | null = null;
    void (async () => {
      try {
        if (!(await adsReady()) || !live) return;
        const next = await NativeAd.createForAdRequest(
          // Development builds only ever ask for Google's test ads.
          __DEV__ ? TestIds.NATIVE : unitId,
          {
            aspectRatio: NativeMediaAspectRatio.LANDSCAPE,
            adChoicesPlacement: NativeAdChoicesPlacement.TOP_RIGHT,
            startVideoMuted: true,
          },
        );
        if (!live) return next.destroy();
        loaded = next;
        setAd(next);
      } catch {
        // No fill or offline: show nothing.
      }
    })();
    return () => {
      live = false;
      loaded?.destroy();
    };
  }, [unitId]);
  if (!ad) return null;
  return (
    <NativeAdView nativeAd={ad} style={styles.card}>
      <View style={styles.media}>
        <NativeMediaView resizeMode="cover" style={styles.mediaView} />
        <View style={styles.badge} accessibilityLabel="Advertisement">
          <Text style={styles.badgeText}>Ad</Text>
        </View>
      </View>
      <View style={styles.body}>
        <View style={styles.titleRow}>
          {ad.icon?.url ? (
            <NativeAsset assetType={NativeAssetType.ICON}>
              <Image source={{ uri: ad.icon.url }} style={styles.icon} />
            </NativeAsset>
          ) : null}
          <View style={styles.titles}>
            <NativeAsset assetType={NativeAssetType.HEADLINE}>
              <Text style={styles.headline} numberOfLines={2}>
                {ad.headline}
              </Text>
            </NativeAsset>
            {ad.advertiser ? (
              <NativeAsset assetType={NativeAssetType.ADVERTISER}>
                <Text style={styles.advertiser} numberOfLines={1}>
                  {ad.advertiser}
                </Text>
              </NativeAsset>
            ) : null}
          </View>
        </View>
        {ad.body ? (
          <NativeAsset assetType={NativeAssetType.BODY}>
            <Text style={styles.text} numberOfLines={2}>
              {ad.body}
            </Text>
          </NativeAsset>
        ) : null}
        {ad.callToAction ? (
          <NativeAsset assetType={NativeAssetType.CALL_TO_ACTION}>
            <Text style={styles.cta} numberOfLines={1}>
              {ad.callToAction}
            </Text>
          </NativeAsset>
        ) : null}
      </View>
    </NativeAdView>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: "hidden",
    marginBottom: 14,
    shadowColor: colors.ink,
    shadowOpacity: 0.06,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 4 },
    elevation: 2,
  },
  media: {
    width: "100%",
    aspectRatio: 1.9,
    backgroundColor: colors.surfaceRaised,
  },
  mediaView: { width: "100%", height: "100%" },
  badge: {
    position: "absolute",
    top: 12,
    left: 12,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: colors.amber,
  },
  badgeText: { fontSize: 12, color: colors.onAmber, ...weight("800") },
  body: { padding: 14, gap: 10 },
  titleRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  icon: { width: 40, height: 40, borderRadius: 10 },
  titles: { flex: 1, minWidth: 0 },
  headline: { ...typography.body, color: colors.text, ...weight("800") },
  advertiser: { ...typography.caption, color: colors.textFaint },
  text: { ...typography.caption, color: colors.textDim },
  cta: {
    ...typography.body,
    textAlign: "center",
    color: colors.onAccent,
    backgroundColor: colors.accent,
    borderRadius: 999,
    overflow: "hidden",
    paddingVertical: 12,
    ...weight("800"),
  },
});
