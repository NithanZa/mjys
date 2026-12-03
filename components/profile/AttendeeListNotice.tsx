"use client";

import { Button, Modal } from "@/components/ui";
import { isStandaloneMode } from "@/lib/auth/mode";
import { useMember } from "@/lib/profile/use-member";
import Link from "next/link";
import { useCallback, useState } from "react";

const DISMISSED_KEY = "mjys.attendeeNoticeDismissed";

function readDismissed(): boolean {
    try {
        return typeof window !== "undefined" && sessionStorage.getItem(DISMISSED_KEY) === "1";
    } catch {
        return false;
    }
}

function writeDismissed(): void {
    try {
        sessionStorage.setItem(DISMISSED_KEY, "1");
    } catch {
        /* private mode: the modal stays closed until reload */
    }
}

/**
 * One-time "Who's going" notice for members who joined before the feature.
 * Until they choose, attendeeListNoticeAt stays null and they are never shown
 * to others by name or picture.
 */
export function AttendeeListNotice() {
    const { account, updateAttendeePrivacy } = useMember();
    const [dismissed, setDismissed] = useState(readDismissed);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const open =
        account.kind === "member" && account.member.attendeeListNoticeAt === null && !dismissed;

    const close = useCallback(() => {
        writeDismissed();
        setDismissed(true);
    }, []);

    const choose = async (body: Parameters<typeof updateAttendeePrivacy>[0]) => {
        setSaving(true);
        setError(null);
        try {
            // On success the member's attendeeListNoticeAt is set, which closes the modal.
            await updateAttendeePrivacy(body);
        } catch {
            setError("Couldn't save your choice. Please try again.");
        } finally {
            setSaving(false);
        }
    };

    return (
        <Modal open={open} onClose={close} title="New: see who's going to class">
            <div className="flex flex-col gap-4">
                <p className="font-sans text-body text-neutral-text-2">
                    Members booked into the same class can now see each other&apos;s{" "}
                    {isStandaloneMode ? "first name" : "first name and LINE profile picture"}.
                    Guests only see a count. You can change this at any time in Profile.{" "}
                    <Link
                        href="/privacy#whos-going"
                        onClick={close}
                        className="font-medium text-primary-700 underline underline-offset-2 hover:text-primary-800"
                    >
                        Read more
                    </Link>
                </p>
                {error && (
                    <p role="alert" className="font-sans text-caption text-error-fg">
                        {error}
                    </p>
                )}
                <div className="flex flex-col gap-2">
                    <Button
                        type="button"
                        fullWidth
                        disabled={saving}
                        onClick={() => void choose({ acknowledgeAttendeeNotice: true })}
                    >
                        Got it
                    </Button>
                    <Button
                        type="button"
                        variant="ghost"
                        fullWidth
                        disabled={saving}
                        onClick={() => void choose({ showInAttendeeList: false })}
                    >
                        Don&apos;t show me
                    </Button>
                </div>
            </div>
        </Modal>
    );
}
