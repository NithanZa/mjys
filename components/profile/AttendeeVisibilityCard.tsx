"use client";

import { Card } from "@/components/ui/Card";
import { isStandaloneMode } from "@/lib/auth/mode";
import { cn } from "@/lib/cn";
import { useLiff } from "@/lib/liff";
import { startServerSession } from "@/lib/liff/auth";
import { useMember } from "@/lib/profile/use-member";
import Link from "next/link";
import { useId, useState } from "react";

/** Profile setting for the class "Who's going" list (PDPA opt-out). */
export function AttendeeVisibilityCard() {
    const { member, updateAttendeePrivacy } = useMember();
    const { liff } = useLiff();
    const labelId = useId();
    const descriptionId = useId();
    // Optimistic value while the request is in flight.
    const [pending, setPending] = useState<boolean | null>(null);
    const [error, setError] = useState<string | null>(null);

    if (!member) return null;
    const value = pending ?? member.showInAttendeeList;

    const toggle = async () => {
        if (pending !== null) return;
        const next = !value;
        setPending(next);
        setError(null);
        try {
            await updateAttendeePrivacy({ showInAttendeeList: next });
            // Store the LINE picture again right away instead of on the next app open.
            if (next && !isStandaloneMode && liff) void startServerSession(liff);
        } catch {
            setError("Couldn't save your choice. Please try again.");
        } finally {
            setPending(null);
        }
    };

    return (
        <Card className="flex flex-col gap-3">
            <h2 className="font-display text-h3 font-medium text-neutral-ink">Privacy</h2>
            <div className="flex items-start gap-3">
                <div className="min-w-0 flex-1">
                    <p id={labelId} className="font-sans text-body font-medium text-neutral-ink">
                        Show me in &ldquo;Who&apos;s going&rdquo;
                    </p>
                    <p id={descriptionId} className="mt-1 font-sans text-caption text-neutral-text-2">
                        Other signed-in members who open a class you&apos;re booked into see your{" "}
                        {isStandaloneMode ? "first name" : "first name and LINE profile picture"}.
                        Guests only see how many people are going.{" "}
                        <Link
                            href="/privacy#whos-going"
                            className="font-medium text-primary-700 underline-offset-2 hover:underline"
                        >
                            Learn more
                        </Link>
                    </p>
                </div>
                <button
                    type="button"
                    role="switch"
                    aria-checked={value}
                    aria-labelledby={labelId}
                    aria-describedby={descriptionId}
                    onClick={() => void toggle()}
                    className="-my-1 flex h-11 shrink-0 items-center rounded-full px-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500"
                >
                    <span
                        aria-hidden
                        className={cn(
                            "relative inline-flex h-6 w-11 items-center rounded-full transition-colors",
                            value ? "bg-primary-500" : "bg-neutral-line",
                        )}
                    >
                        <span
                            className={cn(
                                "inline-block h-5 w-5 rounded-full bg-white shadow-sm transition-transform",
                                value ? "translate-x-[22px]" : "translate-x-0.5",
                            )}
                        />
                    </span>
                </button>
            </div>
            {error && (
                <p role="alert" className="font-sans text-caption text-error-fg">
                    {error}
                </p>
            )}
        </Card>
    );
}
