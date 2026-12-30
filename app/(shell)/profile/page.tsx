"use client";

import { TopBar } from "@/components/layout";
import {
    AttendeeVisibilityCard,
    CelebrationToast,
    LevelProgress,
    MemberQRCard,
    NextClassStrip,
    PackageAlertBanner,
    ProfileHeroCard,
    StatsRow,
} from "@/components/profile";
import { RecentActivityList } from "@/components/rewards";
import { Button, Card, Modal, Input } from "@/components/ui";
import {
    celebratedTierCodes,
    getLevel,
    isCelebratedTier,
    type MemberTier,
} from "@/lib/levels";
import { useStudioSettings } from "@/lib/settings/use-studio-settings";
import { useMember } from "@/lib/profile/use-member";
import { useClassHistory } from "@/lib/profile/use-class-history";
import { usePurchases } from "@/lib/api/purchases";
import { LockIcon, LogOut, Trash2 } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";

function celebrationMessage(tier: MemberTier): string {
    switch (tier.code) {
        case "tiger":
            return `Welcome to the ${tier.label} pack. You earned it.`;
        case "leopard":
            return `${tier.label} unlocked. Your practice shines.`;
        default:
            return `${tier.label}. You are the heart of MiTR.`;
    }
}

export default function ProfilePage() {
    const { member, markCelebrated, reset, deleteAccount } =
        useMember();
    const { memberLevels } = useStudioSettings().settings;

    const handleLogout = async () => {
        await reset();
        window.location.replace("/");
    };
    const { nextExpiry } = usePurchases();
    const { history: classHistory } = useClassHistory();

    const [deleteModalOpen, setDeleteModalOpen] = useState(false);
    const [confirmText, setConfirmText] = useState("");
    const [isDeleting, setIsDeleting] = useState(false);
    const [deleteError, setDeleteError] = useState<string | null>(null);

    const handleDeleteConfirm = async () => {
        if (confirmText.trim().toUpperCase() !== "DELETE") return;
        setIsDeleting(true);
        setDeleteError(null);
        try {
            await deleteAccount();
        } catch (err: any) {
            setDeleteError(err.message || "Failed to delete account");
            setIsDeleting(false);
        }
    };

    // Derive the active celebration from member state — no useEffect needed.
    const pendingCelebration = useMemo<MemberTier | null>(() => {
        if (!member) return null;
        const celebrated: string[] = celebratedTierCodes(member.celebratedLevels);
        return (
            memberLevels.find(
                (tier) =>
                    isCelebratedTier(tier.code) &&
                    member.classesAttended >= tier.at &&
                    !celebrated.includes(tier.code),
            ) ?? null
        );
    }, [member, memberLevels]);

    function dismissCelebration() {
        if (pendingCelebration && isCelebratedTier(pendingCelebration.code)) {
            markCelebrated(pendingCelebration.code);
        }
    }

    const nextBooking = useMemo(() => {
        const upcoming = classHistory
            .filter((item) => item.status === "BOOKED" && new Date(item.occurredAt).getTime() > Date.now())
            .sort((a, b) => new Date(a.occurredAt).getTime() - new Date(b.occurredAt).getTime());
        const raw = upcoming[0] ?? null;
        if (!raw) return null;
        return {
            ...raw,
            startsAt: raw.occurredAt,
            durationMin: raw.durationMin,
        };
    }, [classHistory]);

    const recentActivity = useMemo(() => {
        if (!member) return [];
        // Past activity: either not "BOOKED", or "BOOKED" but occurredAt is in the past.
        return classHistory
            .filter((item) => item.status !== "BOOKED" || new Date(item.occurredAt).getTime() <= Date.now())
            .slice(0, 4);
    }, [classHistory, member]);

    if (!member) {
        return null;
    }

    const level = getLevel(member.classesAttended, memberLevels);

    return (
        <>
            <TopBar
                title="Profile"
                right={
                    <button
                        type="button"
                        onClick={handleLogout}
                        aria-label="Log out"
                        className="text-neutral-text-3 hover:text-neutral-text-2"
                    >
                        <LogOut strokeWidth={1.75} className="h-5 w-5" />
                    </button>
                }
            />

            <div className="flex flex-col gap-4">
                {/* 1. Hero header */}
                <ProfileHeroCard
                    displayName={member.displayName}
                    email={member.email}
                    classesAttended={member.classesAttended}
                />

                {/* 2. Remaining-classes expiry alert (shows from the lot's first LINE expiry warning) */}
                {nextExpiry && (
                    <PackageAlertBanner
                        expiresAt={nextExpiry.expiresAt.toISOString()}
                        classesRemaining={nextExpiry.classesRemaining}
                        warnFromDays={nextExpiry.warnFromDays}
                    />
                )}

                {/* 3. Next class strip */}
                {nextBooking && (
                    <NextClassStrip
                        className_={nextBooking.name}
                        instructorName={nextBooking.instructor.name}
                        startsAt={nextBooking.startsAt}
                        durationMin={nextBooking.durationMin}
                    />
                )}

                {/* 4. Stats row */}
                <StatsRow classesAttended={member.classesAttended} history={classHistory} />

                {/* 5. Level progress */}
                <Card>
                    <LevelProgress
                        info={level}
                        classesAttended={member.classesAttended}
                    />
                </Card>

                {/* 7. Recent classes (latest 4 inline) */}
                <Card>
                    <div className="mb-3 flex items-baseline justify-between">
                        <h2 className="font-display text-h3 font-medium text-neutral-ink">
                            Recent classes
                        </h2>
                        <Link
                            href="/profile/my-classes"
                            className="font-sans text-caption font-medium text-primary-700 hover:text-primary-800"
                        >
                            View all
                        </Link>
                    </div>
                    <RecentActivityList items={recentActivity} />
                </Card>

                {/* 8. Member QR */}
                <MemberQRCard />

                {/* 8b. Who's going visibility */}
                <section id="privacy" className="scroll-mt-20">
                    <AttendeeVisibilityCard />
                </section>

                {/* 9. Privacy note */}
                <p className="text-center font-sans text-caption text-neutral-text-3">
                    <LockIcon
                        strokeWidth={1.75}
                        className="mr-1 inline h-3 w-3"
                        aria-hidden
                    />
                    Your profile and class history are private. Other members can
                    see your first name and picture on classes you&apos;ve booked
                    unless you turn that off above.
                </p>

                {/* 11. Danger Zone */}
                <Card className="border border-error-border bg-error-bg/10 p-5 mt-4">
                    <h3 className="font-display text-body font-bold text-error-fg flex items-center gap-2">
                        <Trash2 className="h-4 w-4" /> Danger Zone
                    </h3>
                    <p className="font-sans text-caption text-neutral-text-2 mt-1.5 leading-relaxed">
                        Permanently delete your studio account, bookings, remaining class packages, rewards, and all personal data. This action is irreversible.
                    </p>
                    <div className="mt-4">
                        <Button
                            type="button"
                            variant="destructive"
                            onClick={() => {
                                setDeleteModalOpen(true);
                                setConfirmText("");
                                setDeleteError(null);
                            }}
                            className="w-full text-caption h-10 rounded-sm font-semibold"
                        >
                            Delete Account & Personal Data
                        </Button>
                    </div>
                </Card>

            </div>

            <CelebrationToast
                open={pendingCelebration !== null}
                threshold={pendingCelebration?.at ?? null}
                message={pendingCelebration ? celebrationMessage(pendingCelebration) : ""}
                onClose={dismissCelebration}
            />

            <Modal
                open={deleteModalOpen}
                onClose={() => !isDeleting && setDeleteModalOpen(false)}
                title={
                    <span className="text-red-600 font-bold flex items-center gap-2">
                        <Trash2 className="h-5 w-5" /> Delete Your Account?
                    </span>
                }
            >
                <div className="flex flex-col gap-4 font-sans text-body-sm text-neutral-text-2 mt-2">
                    <p className="font-semibold text-neutral-ink">
                        This action is irreversible and will permanently delete:
                    </p>
                    <ul className="list-disc pl-5 flex flex-col gap-1 text-caption">
                        <li>Your member profile and credentials</li>
                        <li>All future and past class bookings ({classHistory.length} bookings)</li>
                        <li>All active and remaining class packages</li>
                        <li>All unlocked milestones and earned toy rewards</li>
                    </ul>

                    {deleteError && (
                        <div className="bg-red-50 border border-red-200 text-red-600 rounded-sm p-3 text-caption">
                            {deleteError}
                        </div>
                    )}

                    <div className="flex flex-col gap-1.5 border-t border-neutral-line pt-4">
                        <label className="text-caption font-semibold text-neutral-ink uppercase tracking-wider">
                            Type <span className="text-red-600 font-bold">DELETE</span> to confirm:
                        </label>
                        <Input
                            type="text"
                            placeholder="Type DELETE"
                            value={confirmText}
                            onChange={(e) => setConfirmText(e.target.value.toUpperCase())}
                            disabled={isDeleting}
                            className="text-center font-bold tracking-widest uppercase focus-visible:outline-red-500"
                        />
                    </div>

                    <div className="flex gap-3 justify-end border-t border-neutral-line pt-4 mt-2">
                        <Button
                            type="button"
                            variant="ghost"
                            onClick={() => setDeleteModalOpen(false)}
                            disabled={isDeleting}
                            className="h-10 text-caption rounded-sm"
                        >
                            Cancel
                        </Button>
                        <Button
                            type="button"
                            variant="destructive"
                            onClick={handleDeleteConfirm}
                            loading={isDeleting}
                            disabled={isDeleting || confirmText.trim().toUpperCase() !== "DELETE"}
                            className="h-10 text-caption rounded-sm font-semibold"
                        >
                            Confirm Delete
                        </Button>
                    </div>
                </div>
            </Modal>
        </>
    );
}
