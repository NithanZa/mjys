"use client";

import { BookButton } from "@/components/booking/BookButton";
import { SlotsRemaining } from "@/components/booking/SlotsRemaining";
import { Avatar } from "@/components/ui/Avatar";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { cn } from "@/lib/cn";
import { formatTime } from "@/lib/dates";
import type { OccurrenceView } from "@/lib/api/classes";
import type { AttendeesPreview } from "@/lib/api/attendees";
import { formatGoingCaption } from "@/lib/attendees/format";
import { classLevelLabel } from "@/lib/intensity";
import { useStudioSettings } from "@/lib/settings/use-studio-settings";
import Link from "next/link";

export interface ClassCardProps {
  occurrence: OccurrenceView;
  isBooked: boolean;
  bookingLoading?: boolean;
  onBook: () => void;
  onCancel: () => void;
  /** "Who's going" preview; members only. Nothing is shown without it. */
  going?: AttendeesPreview;
  className?: string;
}

/** Added levels use the neutral tone. */
const intensityTone: Record<string, "neutral" | "accent" | "primary"> = {
  B: "accent",
  A: "primary",
  I: "neutral",
};

export function ClassCard({
  occurrence,
  isBooked,
  bookingLoading = false,
  onBook,
  onCancel,
  going,
  className,
}: ClassCardProps) {
  const { classLevels } = useStudioSettings().settings;
  const isFull = occurrence.slotsLeft <= 0;
  const { name, intensity, tagline, instructor, startsAt, durationMin, isSpecial, specialPriceTHB } = occurrence;

  return (
    <Card elevation="sm" className={cn("flex flex-col gap-3", className)}>
      {/* Whole upper region links to detail. The action area below is its own click target. */}
      <Link
        href={`/book/${occurrence.id}`}
        className="flex flex-col gap-3 -m-4 p-4 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex flex-col">
            <span className="font-display text-overline uppercase tracking-[0.08em] text-primary-700">
              {formatTime(startsAt)} · {durationMin} min
            </span>
            <h3 className="mt-0.5 font-display text-h2 font-medium text-neutral-ink">
              {name}
            </h3>
            {isSpecial && (
              <span className="mt-0.5 font-sans text-caption font-medium text-primary-700">
                ✨ Special · {specialPriceTHB ? `฿${specialPriceTHB.toLocaleString()}` : "Contact admin"}
              </span>
            )}
          </div>
          <Badge tone={intensityTone[intensity] ?? "neutral"}>{classLevelLabel(intensity, classLevels)}</Badge>
        </div>

        <div className="flex items-center gap-2">
          <Avatar size="sm" alt={instructor.name} fallback={instructor.name} />
          <div className="flex flex-col">
            <span className="font-sans text-body-sm font-medium text-neutral-ink">
              {instructor.name}
            </span>
            <span className="font-sans text-caption text-neutral-text-3">
              {instructor.title}
            </span>
          </div>
        </div>

        <p className="font-sans text-body-sm text-neutral-text-2 line-clamp-2">
          {tagline}
        </p>

        {going && going.count > 0 && (
          <div className="flex items-center gap-2">
            {going.attendees.length > 0 && (
              <div className="flex items-center" aria-hidden>
                {going.attendees.map((a, i) => (
                  <Avatar
                    key={i}
                    size="sm"
                    decorative
                    src={a.pictureUrl}
                    alt={a.name}
                    fallback={Array.from(a.name)[0]}
                    className={cn("h-6 w-6 text-[10px]", i > 0 && "-ml-1.5 ring-2 ring-neutral-card")}
                  />
                ))}
              </div>
            )}
            <span className="font-sans text-caption text-neutral-text-2 truncate">
              {formatGoingCaption(going.attendees, going.count)}
            </span>
          </div>
        )}
      </Link>

      <div className="flex items-center justify-between gap-3 pt-1">
        <SlotsRemaining
          slotsLeft={occurrence.slotsLeft}
          capacity={occurrence.capacity}
        />
        {bookingLoading ? (
          <Button size="sm" variant="secondary" disabled>
            Checking…
          </Button>
        ) : isSpecial && !isBooked && !isFull && !specialPriceTHB ? (
          <Link href="/contact">
            <Button size="sm" variant="primary">
              Contact admin
            </Button>
          </Link>
        ) : isSpecial && !isBooked && !isFull ? (
          <Link href={`/book/${occurrence.id}/pay`}>
            <Button size="sm" variant="primary">
              Pay to reserve
            </Button>
          </Link>
        ) : (
          <BookButton
            isBooked={isBooked}
            isFull={isFull}
            onBook={onBook}
            onCancel={onCancel}
            loading={bookingLoading}
            size="sm"
          />
        )}
      </div>
    </Card>
  );
}
