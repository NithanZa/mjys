"use client";

import { TopBar } from "@/components/layout";
import { Badge, Button, Card, EmptyState, Skeleton } from "@/components/ui";
import type { AttendanceOutcome } from "@/lib/attendance/plan";
import { cn } from "@/lib/cn";
import { formatDayMonth, formatTime, formatWeekday } from "@/lib/dates";
import { useMember } from "@/lib/profile/use-member";
import { ClipboardCheck, Lock } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

interface Person {
  attendanceId: string;
  name: string;
  outcome: AttendanceOutcome | null;
  auto: boolean;
  canExcuse: boolean;
}

interface StaffClass {
  id: string;
  name: string;
  startsAt: string;
  instructorName: string;
  people: Person[];
}

type Mark = (
  attendanceIds: string[],
  outcome: AttendanceOutcome,
  onlyIfUnmarked?: boolean,
) => Promise<void>;

async function fetchClasses(): Promise<StaffClass[]> {
  const res = await fetch("/api/staff/attendance", { cache: "no-store" });
  if (!res.ok) throw new Error("Couldn't load classes.");
  return ((await res.json()) as { classes: StaffClass[] }).classes;
}

export default function StaffAttendancePage() {
  const { member } = useMember();
  const isAdmin = member?.isAdmin ?? false;
  const [classes, setClasses] = useState<StaffClass[] | null>(null);
  const [saving, setSaving] = useState<ReadonlySet<string>>(new Set());
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setClasses(await fetchClasses());
      setError(null);
    } catch {
      setError("Couldn't load classes. Check your connection and try again.");
    }
  }, []);

  useEffect(() => {
    if (!isAdmin) return;
    let cancelled = false;
    fetchClasses()
      .then((loaded) => {
        if (!cancelled) setClasses(loaded);
      })
      .catch(() => {
        if (!cancelled) setError("Couldn't load classes. Check your connection and try again.");
      });
    return () => {
      cancelled = true;
    };
  }, [isAdmin]);

  const mark: Mark = async (attendanceIds, outcome, onlyIfUnmarked) => {
    setSaving((prev) => new Set([...prev, ...attendanceIds]));
    setError(null);
    let message: string | null = null;
    try {
      const res = await fetch("/api/staff/attendance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ attendanceIds, outcome, onlyIfUnmarked }),
      });
      if (!res.ok) throw new Error();
      const { errors } = (await res.json()) as { errors: { error: string }[] };
      message = errors[0]?.error ?? null;
    } catch {
      message = "Couldn't save. Check your connection and try again.";
    }
    // Reload rather than guess: another admin may be filling in the same class.
    await load();
    if (message) setError(message);
    setSaving((prev) => new Set([...prev].filter((id) => !attendanceIds.includes(id))));
  };

  if (!isAdmin) {
    return (
      <EmptyState
        icon={<Lock strokeWidth={1.75} className="h-6 w-6" />}
        title="For studio admins"
        description="Ask the studio to turn on admin access for your profile."
      />
    );
  }

  const unfinished = classes?.filter((c) => c.people.some((p) => !p.outcome)) ?? [];
  const finished = classes?.filter((c) => c.people.every((p) => p.outcome)) ?? [];

  return (
    <>
      <TopBar title="Attendance" />
      <div className="flex flex-col gap-4">
        {error && (
          <div role="alert" className="flex items-center justify-between gap-3 rounded-md bg-error-bg p-3">
            <p className="font-sans text-body-sm text-error-fg">{error}</p>
            {!classes && (
              <Button size="sm" variant="secondary" onClick={() => void load()}>
                Retry
              </Button>
            )}
          </div>
        )}

        {!classes && !error && (
          <>
            <Skeleton className="h-48 w-full" />
            <Skeleton className="h-48 w-full" />
          </>
        )}

        {classes && unfinished.length === 0 && (
          <EmptyState
            icon={<ClipboardCheck strokeWidth={1.75} className="h-6 w-6" />}
            title="All done"
            description="Every class from the past week is filled in."
          />
        )}

        {unfinished.map((c) => (
          <ClassCard key={c.id} item={c} saving={saving} mark={mark} />
        ))}

        {finished.length > 0 && (
          <section className="flex flex-col gap-2">
            <h2 className="font-display text-h3 font-medium text-neutral-ink">Filled in this past week</h2>
            {finished.map((c) => (
              <details key={c.id} className="rounded-md bg-neutral-card p-4 shadow-sm">
                <summary className="cursor-pointer font-sans text-body text-neutral-ink">
                  {c.name}
                  <span className="block text-body-sm text-neutral-text-2">
                    {classTime(c)} · {c.people.filter((p) => p.outcome === "ATTENDED").length} of {c.people.length} came
                  </span>
                </summary>
                <PeopleList people={c.people} saving={saving} mark={mark} />
              </details>
            ))}
          </section>
        )}
      </div>
    </>
  );
}

function classTime(c: StaffClass): string {
  const startsAt = new Date(c.startsAt);
  return `${formatWeekday(startsAt)} ${formatDayMonth(startsAt)}, ${formatTime(startsAt)}`;
}

function ClassCard({ item, saving, mark }: { item: StaffClass; saving: ReadonlySet<string>; mark: Mark }) {
  const unmarked = item.people.filter((p) => !p.outcome).map((p) => p.attendanceId);
  const allUnmarked = unmarked.length === item.people.length;

  return (
    <Card>
      <h2 className="font-display text-h3 font-medium text-neutral-ink">{item.name}</h2>
      <p className="font-sans text-body-sm text-neutral-text-2">
        {classTime(item)} · {item.instructorName}
      </p>
      <PeopleList people={item.people} saving={saving} mark={mark} />
      <Button
        fullWidth
        className="mt-3"
        disabled={unmarked.some((id) => saving.has(id))}
        onClick={() => void mark(unmarked, "ATTENDED", true)}
      >
        {allUnmarked ? "Everyone came" : `Everyone else came (${unmarked.length})`}
      </Button>
    </Card>
  );
}

function PeopleList({ people, saving, mark }: { people: Person[]; saving: ReadonlySet<string>; mark: Mark }) {
  return (
    <ul className="mt-3 divide-y divide-neutral-line border-t border-neutral-line">
      {people.map((p) => {
        const busy = saving.has(p.attendanceId);
        const missed = p.outcome === "NO_SHOW" || p.outcome === "EXCUSED";
        return (
          <li key={p.attendanceId} className={cn("py-3", busy && "opacity-60")}>
            <div className="flex items-center justify-between gap-3">
              <span className="min-w-0 flex-1 truncate font-sans text-body text-neutral-ink">
                {p.name}
                {p.auto && <Badge className="ml-2">Auto</Badge>}
              </span>
              <div role="group" aria-label={`Did ${p.name} come?`} className="flex shrink-0 gap-2">
                <Choice
                  label="Came"
                  selected={p.outcome === "ATTENDED"}
                  disabled={busy}
                  onClick={() => void mark([p.attendanceId], "ATTENDED")}
                />
                <Choice
                  label="Didn't"
                  selected={missed}
                  disabled={busy}
                  onClick={() => void mark([p.attendanceId], "NO_SHOW")}
                />
              </div>
            </div>
            {missed && (p.canExcuse || p.outcome === "EXCUSED") && (
              <label className="mt-2 flex min-h-11 items-center gap-2 font-sans text-body-sm text-neutral-text-2">
                <input
                  type="checkbox"
                  className="h-5 w-5 accent-primary-600"
                  checked={p.outcome === "EXCUSED"}
                  disabled={busy}
                  onChange={(e) => void mark([p.attendanceId], e.target.checked ? "EXCUSED" : "NO_SHOW")}
                />
                Excused, give the class back
              </label>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function Choice(props: { label: string; selected: boolean; disabled: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={props.selected}
      disabled={props.disabled || props.selected}
      onClick={props.onClick}
      className={cn(
        "h-11 min-w-18 rounded-sm border px-3 font-sans text-body-sm font-medium transition-colors",
        props.selected
          ? "border-primary-500 bg-primary-500 text-neutral-ink"
          : "border-neutral-line bg-neutral-card text-neutral-text-2 hover:bg-primary-50",
      )}
    >
      {props.label}
    </button>
  );
}
