"use client";

import { TopBar } from "@/components/layout";
import { BookButton, PaidSpecialClassContactModal, SlotsRemaining, WhosGoing } from "@/components/booking";
import { Avatar, Badge, Button, Card, EmptyState } from "@/components/ui";
import { formatDateLong, formatTime } from "@/lib/dates";
import { fetchOccurrence, OccurrenceView } from "@/lib/api/classes";
import { classLevelLabel } from "@/lib/intensity";
import { useStudioSettings } from "@/lib/settings/use-studio-settings";
import { useBookings } from "@/lib/api/bookings";
import { useOccurrenceAttendees } from "@/lib/api/attendees";
import { useSpecialAdmission } from "@/lib/api/special-purchases";
import { usePurchases } from "@/lib/api/purchases";
import { useMember } from "@/lib/profile/use-member";
import { clearScheduleSnapshot } from "@/lib/cache/client-schedule";
import { CalendarX, Clock, MessageCircle, Sparkles } from "lucide-react";
import Link from "next/link";
import { use, useEffect, useState } from "react";

interface ClassDetailPageProps {
  params: Promise<{ occurrenceId: string }>;
}

export default function ClassDetailPage({ params }: ClassDetailPageProps) {
  const { occurrenceId } = use(params);
  const [occurrence, setOccurrence] = useState<OccurrenceView | null>(null);
  const [loading, setLoading] = useState(true);
  const [contactModalOpen, setContactModalOpen] = useState(false);
  const {
    isBooked,
    isPaidSpecialBooking,
    book,
    cancel,
    loading: bookingsLoading,
  } = useBookings();
  const { admission } = useSpecialAdmission(occurrence?.isSpecial ? occurrenceId : null);
  const {
    remainingClasses,
    loading: balanceLoading,
  } = usePurchases();
  const { account, member } = useMember();
  const { classLevels } = useStudioSettings().settings;
  // Wait for the session so a member never gets the guest shape. The key
  // includes the visibility toggle so the card refetches when it changes.
  const {
    data: attendees,
    status: attendeesStatus,
    refresh: refreshAttendees,
  } = useOccurrenceAttendees(
    occurrenceId,
    account.kind !== "loading",
    `${member?.id ?? "guest"}:${member?.showInAttendeeList}`,
  );

  useEffect(() => {
    let cancelled = false;
    fetchOccurrence(occurrenceId)
      .then((occ) => {
        if (!cancelled) setOccurrence(occ);
      })
      .catch((err) => {
        console.error("Failed to load class occurrence:", err);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [occurrenceId]);

  const refreshOccurrence = async () => {
    clearScheduleSnapshot();
    void refreshAttendees();
    try {
      setOccurrence(await fetchOccurrence(occurrenceId));
    } catch (error) {
      console.error("Failed to refresh class availability:", error);
    }
  };

  if (loading) {
    return (
      <>
        <TopBar title="Class detail" back="/book" />
        <div className="py-12 text-center font-sans text-body-sm text-neutral-text-3">
          Loading class…
        </div>
      </>
    );
  }

  if (!occurrence) {
    return (
      <>
        <TopBar title="Class detail" back="/book" />
        <EmptyState
          icon={<CalendarX strokeWidth={1.75} className="h-6 w-6" />}
          title="Class not found"
          description="This class may have been removed or rescheduled. Head back to the schedule."
        />
      </>
    );
  }

  const { name, description, tagline, intensity, instructor, startsAt, durationMin, isSpecial, specialPriceTHB } = occurrence;
  const booked = isBooked(occurrence.id);
  const isFull = occurrence.slotsLeft <= 0;

  return (
    <>
      <TopBar title="Class detail" back="/book" />

      <div className="flex flex-col gap-4">
        {/* Hero */}
        <Card elevation="sm" className="bg-breath flex flex-col gap-3">
          <span className="font-display text-overline uppercase tracking-[0.08em] text-primary-700">
            {formatDateLong(startsAt)}
          </span>
          <div className="flex items-start justify-between gap-3">
            <h1 className="font-display text-display font-semibold text-neutral-ink">
              {name}
            </h1>
            <Badge tone="primary">{classLevelLabel(intensity, classLevels)}</Badge>
          </div>
          <p className="font-sans text-body text-neutral-text-2">
            {tagline}
          </p>
          <div className="flex items-center gap-2 font-sans text-caption text-neutral-text-2">
            <Clock strokeWidth={1.75} className="h-4 w-4" aria-hidden />
            {formatTime(startsAt)} · {durationMin} min
          </div>
          {isSpecial && (
            <div className="flex items-center gap-2 font-sans text-body-sm font-medium text-primary-700">
              <Sparkles className="h-4 w-4" aria-hidden />
              Special class · {specialPriceTHB ? `฿${specialPriceTHB.toLocaleString()}` : "Contact admin to book"}
            </div>
          )}
        </Card>

        {/* Description */}
        <Card>
          <h2 className="font-display text-h2 font-medium text-neutral-ink">
            About this class
          </h2>
          <p className="mt-2 font-sans text-body text-neutral-text-2">
            {description}
          </p>
        </Card>

        {/* Instructor */}
        <Card>
          <h2 className="font-display text-h2 font-medium text-neutral-ink">
            Your instructor
          </h2>
          <Link
            href={`/instructors/${instructor.slug}`}
            className="mt-3 -m-2 flex items-center gap-3 rounded-md p-2 hover:bg-neutral-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500"
          >
            <Avatar size="lg" alt={instructor.name} fallback={instructor.name} />
            <div className="flex-1 min-w-0">
              <div className="font-display text-h3 font-medium text-neutral-ink">
                {instructor.name}
              </div>
              <div className="font-sans text-caption text-neutral-text-3">
                {instructor.title}
              </div>
            </div>
            <span className="font-sans text-caption font-medium text-primary-700">
              View bio →
            </span>
          </Link>
        </Card>

        {!occurrence.isCancelled && (
          <WhosGoing
            data={attendees}
            status={attendeesStatus}
            onRetry={() => void refreshAttendees()}
          />
        )}

        {/* Slots + book CTA */}
        <Card className="flex flex-col gap-3">
          {isSpecial && !booked && (
            <div className="rounded-sm bg-primary-50 border border-primary-200 p-3 font-sans text-body-sm text-neutral-text-2">
              {admission.status === "PENDING" &&
                "Your payment is awaiting studio approval. Once approved, your spot will be booked automatically."}
              {admission.status === "REJECTED" &&
                (admission.rejectionReason
                  ? `Your last payment was rejected: ${admission.rejectionReason}`
                  : "Your last payment was rejected. Please submit a new slip.")}
              {admission.status === "APPROVED" &&
                "Your payment was approved and your spot is reserved."}
              {admission.status === "NONE" &&
                (specialPriceTHB
                  ? "This special class is purchased separately and cannot use your class pack."
                  : "To join this special class, contact the studio admin. It cannot be booked with your class pack.")}
            </div>
          )}
          <div className="flex items-center justify-between gap-3">
            <SlotsRemaining
              slotsLeft={occurrence.slotsLeft}
              capacity={occurrence.capacity}
            />
            {isSpecial && !booked && !isFull && admission.status !== "APPROVED" ? (
              !specialPriceTHB ? (
                <Link href="/contact">
                  <Button size="md" variant="primary" leftIcon={<MessageCircle className="h-4 w-4" />}>
                    Contact admin
                  </Button>
                </Link>
              ) : admission.status === "PENDING" ? (
                <Button size="md" variant="primary" disabled>
                  Awaiting slip approval
                </Button>
              ) : (
                <Link href={`/book/${occurrence.id}/pay`}>
                  <Button size="md" variant="primary">
                    {admission.status === "REJECTED"
                      ? "Submit a new slip"
                      : `Pay to reserve · ฿${specialPriceTHB?.toLocaleString()}`}
                  </Button>
                </Link>
              )
            ) : !isSpecial && !booked && balanceLoading ? (
              <Button size="md" variant="primary" disabled>
                Checking balance…
              </Button>
            ) : !isSpecial && !booked && member && remainingClasses === 0 ? (
              <Link href="/promotion">
                <Button size="md" variant="primary">
                  Buy classes to book
                </Button>
              </Link>
            ) : (
              <BookButton
                isBooked={booked}
                isFull={isFull}
                loading={bookingsLoading}
                onBook={async () => {
                  await book(occurrence.id);
                  await refreshOccurrence();
                }}
                onCancel={async () => {
                  if (isPaidSpecialBooking(occurrence.id)) {
                    setContactModalOpen(true);
                    return;
                  }
                  await cancel(occurrence.id);
                  await refreshOccurrence();
                }}
                size="md"
              />
            )}
          </div>
        </Card>
      </div>
      <PaidSpecialClassContactModal
        open={contactModalOpen}
        onClose={() => setContactModalOpen(false)}
        className={occurrence.name}
      />
    </>
  );
}
