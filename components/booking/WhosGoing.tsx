"use client";

import { Avatar, Badge, Button, Card, Sheet, Skeleton } from "@/components/ui";
import type { AttendeesResponse } from "@/lib/api/attendees";
import { formatGoingLine } from "@/lib/attendees/format";
import { cn } from "@/lib/cn";
import { ChevronRight, Users } from "lucide-react";
import Link from "next/link";
import { useCallback, useState } from "react";

export interface WhosGoingProps {
    data: AttendeesResponse | null;
    status: "loading" | "ready" | "error";
    onRetry: () => void;
    className?: string;
}

const MAX_AVATARS = 5;
const STACKED = "-ml-2 ring-2 ring-neutral-card";

function others(n: number): string {
    return `${n} ${n === 1 ? "other" : "others"}`;
}

/** "Who's going" card on the class page (Layout A: avatar stack + bottom sheet). */
export function WhosGoing({ data, status, onRetry, className }: WhosGoingProps) {
    const [open, setOpen] = useState(false);
    const close = useCallback(() => setOpen(false), []);

    const header = (
        <div className="flex items-baseline justify-between gap-3">
            <h2 className="font-display text-h3 font-medium text-neutral-ink">Who&apos;s going</h2>
            {data && (
                <span className="font-sans text-caption text-neutral-text-3">
                    {data.count} / {data.capacity}
                </span>
            )}
        </div>
    );

    if (!data) {
        if (status === "error") {
            return (
                <Card className={cn("flex flex-col gap-2", className)}>
                    {header}
                    <div className="flex items-center justify-between gap-3">
                        <p className="font-sans text-caption text-neutral-text-3">
                            Couldn&apos;t load who&apos;s going
                        </p>
                        <Button variant="ghost" size="sm" onClick={onRetry}>
                            Try again
                        </Button>
                    </div>
                </Card>
            );
        }
        return (
            <Card className={cn("flex flex-col gap-3", className)} aria-busy="true">
                {header}
                <div className="flex items-center pl-2">
                    {[0, 1, 2].map((i) => (
                        <Skeleton key={i} className="h-8 w-8 rounded-full -ml-2" />
                    ))}
                </div>
                <Skeleton className="h-3 w-32" />
            </Card>
        );
    }

    const { count } = data;
    const refreshFailed = status === "error" && (
        <button
            type="button"
            onClick={onRetry}
            className="self-start rounded-sm font-sans text-caption text-neutral-text-3 underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500"
        >
            Couldn&apos;t refresh · Try again
        </button>
    );

    let body;
    if (count === 0) {
        body = <p className="font-sans text-body-sm text-neutral-text-2">Be the first to book</p>;
    } else if (data.audience === "guest" || data.attendees.length === 0) {
        body = <p className="font-sans text-body-sm text-neutral-text-2">{count} going</p>;
    } else {
        const { attendees, othersCount, viewer } = data;
        const shown = attendees.slice(0, MAX_AVATARS);
        const extra = count - shown.length;
        body = (
            <>
                <button
                    type="button"
                    aria-haspopup="dialog"
                    aria-expanded={open}
                    aria-label={`See who's going, ${count} people`}
                    onClick={() => setOpen(true)}
                    className="w-full text-left rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500"
                >
                    <div className="flex items-center">
                        {shown.map((a, i) => (
                            <Avatar
                                key={i}
                                size="sm"
                                decorative
                                src={a.pictureUrl}
                                alt={a.name}
                                fallback={Array.from(a.name)[0]}
                                className={cn(i > 0 && STACKED)}
                            />
                        ))}
                        {extra > 0 && (
                            <span
                                aria-hidden
                                className={cn(
                                    "inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full",
                                    "bg-primary-100 text-primary-800 font-display text-caption",
                                    STACKED,
                                )}
                            >
                                +{extra}
                            </span>
                        )}
                        <ChevronRight className="ml-auto h-4 w-4 text-neutral-text-3" aria-hidden />
                    </div>
                    <p className="mt-2 font-sans text-body-sm text-neutral-text-2">
                        {formatGoingLine(attendees, count)}
                    </p>
                </button>
                <Sheet open={open} onClose={close} title={`${count} going`} ariaLabel={`${count} going`}>
                    <ul>
                        {attendees.map((a, i) => (
                            <li
                                key={i}
                                className={cn(
                                    "flex items-center gap-3 py-2",
                                    i > 0 && "border-t border-neutral-line/40",
                                )}
                            >
                                <Avatar size="sm" decorative src={a.pictureUrl} alt={a.name} fallback={a.name} />
                                <div className="min-w-0">
                                    <div className="font-sans text-body text-neutral-ink">{a.name}</div>
                                    {a.isYou && viewer.hiddenFromOthers && (
                                        <div className="font-sans text-caption text-neutral-text-3">
                                            Hidden from others ·{" "}
                                            <Link
                                                href="/profile#privacy"
                                                className="font-medium text-primary-700 underline-offset-2 hover:underline"
                                            >
                                                Change
                                            </Link>
                                        </div>
                                    )}
                                </div>
                                {a.isYou && (
                                    <Badge tone="primary" className="ml-auto">
                                        You
                                    </Badge>
                                )}
                            </li>
                        ))}
                        {othersCount > 0 && (
                            <li
                                className={cn(
                                    "flex items-center gap-3 py-2 text-neutral-text-3",
                                    attendees.length > 0 && "border-t border-neutral-line/40",
                                )}
                            >
                                <span
                                    aria-hidden
                                    className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-neutral-line/40"
                                >
                                    <Users className="h-4 w-4" />
                                </span>
                                <span className="font-sans text-body">{others(othersCount)}</span>
                            </li>
                        )}
                    </ul>
                </Sheet>
            </>
        );
    }

    return (
        <Card className={cn("flex flex-col gap-3", className)}>
            {header}
            {body}
            {refreshFailed}
        </Card>
    );
}
