import React, { createContext, useContext, useEffect, useState } from "react";
import { AppState } from "react-native";
import { fetchAdSettings } from "../services/ads";
import { ADS_OFF, adsFor, type AdSettings } from "../utils/ads";
import { useAuth } from "./AuthContext";

const RECHECK_MS = 60 * 60_000;
const AdsContext = createContext<AdSettings>(ADS_OFF);

/** Reads the admin console's ads switch at launch and hourly when reopened. */
export function AdsProvider({ children }: { children: React.ReactNode }) {
  const { accountType } = useAuth();
  const [settings, setSettings] = useState<AdSettings>(ADS_OFF);
  useEffect(() => {
    let live = true,
      last = 0;
    const check = async () => {
      if (Date.now() - last < RECHECK_MS) return;
      last = Date.now();
      const next = await fetchAdSettings();
      if (live) setSettings(next);
    };
    void check();
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") void check();
    });
    return () => {
      live = false;
      sub.remove();
    };
  }, []);
  return (
    <AdsContext.Provider value={adsFor(settings, accountType)}>
      {children}
    </AdsContext.Provider>
  );
}

export function useAds(): AdSettings {
  return useContext(AdsContext);
}
