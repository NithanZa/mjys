"use client";

import {
    createContext,
    useCallback,
    useContext,
    useEffect,
    useMemo,
    useState,
    type ReactNode,
} from "react";
import { DEFAULT_STUDIO_SETTINGS, type StudioSettings } from "@/lib/settings/schema";

interface StudioSettingsValue {
    settings: StudioSettings;
    /** False until the first load settles. Defaults are used if it fails. */
    ready: boolean;
    /** Replace the settings after the admin saves a change. */
    update: (settings: StudioSettings) => void;
}

const StudioSettingsContext = createContext<StudioSettingsValue | null>(null);

export function StudioSettingsProvider({ children }: { children: ReactNode }) {
    const [settings, setSettings] = useState(DEFAULT_STUDIO_SETTINGS);
    const [ready, setReady] = useState(false);

    useEffect(() => {
        let cancelled = false;
        fetch("/api/studio-settings", { cache: "no-store", signal: AbortSignal.timeout(5000) })
            .then(async (res) => {
                if (!res.ok) throw new Error(`Failed to load studio settings: ${res.status}`);
                const data = (await res.json()) as { settings: StudioSettings };
                if (!cancelled) setSettings(data.settings);
            })
            .catch((error) => console.error("Using default studio settings:", error))
            .finally(() => {
                if (!cancelled) setReady(true);
            });
        return () => {
            cancelled = true;
        };
    }, []);

    const update = useCallback((next: StudioSettings) => setSettings(next), []);
    const value = useMemo(() => ({ settings, ready, update }), [settings, ready, update]);

    return <StudioSettingsContext.Provider value={value}>{children}</StudioSettingsContext.Provider>;
}

export function useStudioSettings(): StudioSettingsValue {
    const value = useContext(StudioSettingsContext);
    if (!value) throw new Error("useStudioSettings must be used within StudioSettingsProvider");
    return value;
}
