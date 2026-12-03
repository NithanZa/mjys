"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { AttendeesResponse } from "@/lib/attendees/shape";

export type { AttendeesResponse, PublicAttendee } from "@/lib/attendees/shape";

/** Who's going to one class. Never cached or written to storage. */
export async function fetchAttendees(
    occurrenceId: string,
    signal?: AbortSignal,
): Promise<AttendeesResponse> {
    const res = await fetch(`/api/classes/${encodeURIComponent(occurrenceId)}/attendees`, {
        cache: "no-store",
        signal,
    });
    if (!res.ok) throw new Error(`Failed to load attendees (${res.status})`);
    return (await res.json()) as AttendeesResponse;
}

export type AttendeesStatus = "loading" | "ready" | "error";

export interface UseOccurrenceAttendeesResult {
    data: AttendeesResponse | null;
    status: AttendeesStatus;
    refresh: () => Promise<void>;
}

interface AttendeesState {
    /** The fetch key the data and status belong to. */
    key: string;
    data: AttendeesResponse | null;
    status: AttendeesStatus;
}

/**
 * Loads the "Who's going" list for a class, in memory only. `viewerKey`
 * changes when the viewer or their visibility setting changes, which refetches.
 * Nothing is fetched until `enabled`, so a member never gets the guest shape
 * from a request sent before the session was ready.
 */
export function useOccurrenceAttendees(
    occurrenceId: string,
    enabled: boolean,
    viewerKey: string,
): UseOccurrenceAttendeesResult {
    const key = `${occurrenceId}|${viewerKey}`;
    const [state, setState] = useState<AttendeesState>({ key: "", data: null, status: "loading" });
    const requestId = useRef(0);
    const controller = useRef<AbortController | null>(null);

    // Starts a request, aborting the previous one. Out-of-order responses are
    // ignored with a request counter, as BookingsProvider does.
    const start = useCallback(
        (forKey: string) => {
            const activeRequestId = ++requestId.current;
            controller.current?.abort();
            const ac = new AbortController();
            controller.current = ac;
            return fetchAttendees(occurrenceId, ac.signal).then(
                (data) => {
                    if (activeRequestId !== requestId.current) return;
                    setState({ key: forKey, data, status: "ready" });
                },
                (err: unknown) => {
                    if (activeRequestId !== requestId.current || ac.signal.aborted) return;
                    console.error("Failed to load attendees:", err);
                    // Keep the last good data for this key.
                    setState((prev) => ({
                        key: forKey,
                        data: prev.key === forKey ? prev.data : null,
                        status: "error",
                    }));
                },
            );
        },
        [occurrenceId],
    );

    useEffect(() => {
        if (!enabled) return;
        void start(key);
        return () => {
            controller.current?.abort();
        };
    }, [enabled, key, start]);

    const refresh = useCallback(async () => {
        if (!enabled) return;
        await start(key);
    }, [enabled, key, start]);

    const current = state.key === key;
    return {
        data: current ? state.data : null,
        status: current ? state.status : "loading",
        refresh,
    };
}
