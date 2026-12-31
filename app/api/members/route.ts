import { NextRequest, NextResponse } from "next/server";
import { serverErrorResponse } from "@/lib/api/server-error";
import { prisma } from "@/lib/db";
import { formatMailerError } from "@/lib/auth-error";
import { supabase } from "@/lib/supabase";
import { authenticateRequest, resolveAuthenticatedMember } from "@/lib/auth/member-request";
import { isStandaloneMode } from "@/lib/auth/mode";
import { checkRateLimit } from "@/lib/rate-limit";
import { getMilestoneStatuses } from "@/lib/rewards";
import { getStudioSettings } from "@/lib/settings/server";
import {
    createSessionToken,
    SESSION_COOKIE_NAME,
    SESSION_COOKIE_OPTIONS,
} from "@/lib/standalone-auth";
import { z } from "zod";
import { CACHE_TAGS, expireCacheTag } from "@/lib/cache/tags";

const RegistrationSchema = z.object({
    displayName: z.string().trim().min(2).max(60),
    email: z.string().trim().email(),
    phone: z.string().trim().regex(/^[0-9+\-\s]{8,20}$/),
    dob: z.string().min(1),
    address: z.string().trim().min(5),
    tocAccepted: z.literal(true),
    password: z.string().min(6).optional(),
});

export async function POST(request: NextRequest) {
    let lineUserId: string = "";
    const isStandalone = isStandaloneMode;

    if (!isStandalone) {
        const auth = await authenticateRequest(request);
        if (!auth.ok) {
            return NextResponse.json({ error: auth.error }, { status: auth.status });
        }
        if (auth.method !== "line") {
            return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
        }
        lineUserId = auth.lineUserId;
    }

    try {
        const body = await request.json();
        const parsed = RegistrationSchema.safeParse(body);
        if (!parsed.success) {
            return NextResponse.json(
                { error: "Validation failed", details: parsed.error.format() },
                { status: 400 },
            );
        }

        const { displayName, email, phone, dob, address, tocAccepted, password } = parsed.data;

        if (isStandalone) {
            if (!password) {
                return NextResponse.json(
                    { error: "Password is required for standalone accounts." },
                    { status: 400 },
                );
            }

            const rateLimitResponse = await checkRateLimit(request, "register", email);
            if (rateLimitResponse) {
                return rateLimitResponse;
            }

            // Check if member already exists in our database with this email
            const existingMember = await prisma.member.findFirst({
                where: { email },
            });

            if (existingMember) {
                return NextResponse.json(
                    { error: "An account with this email already exists. Try signing in or resetting your password." },
                    { status: 409 },
                );
            }

            const origin =
                process.env.NEXT_PUBLIC_SITE_URL ?? new URL(request.url).origin;

            const { data: signUpData, error: signUpError } = await supabase.auth.signUp({
                email,
                password,
                options: {
                    emailRedirectTo: origin,
                },
            });

            if (signUpError) {
                return NextResponse.json(
                    { error: formatMailerError(signUpError) },
                    { status: 400 },
                );
            }

            if (!signUpData.user) {
                return NextResponse.json(
                    { error: "Failed to create authentication user." },
                    { status: 500 },
                );
            }

            lineUserId = "sa_" + signUpData.user.id;

            const emailVerified = !!signUpData.user.email_confirmed_at;

            const member = await prisma.member.create({
                data: {
                    lineUserId,
                    displayName,
                    email,
                    phone,
                    dob,
                    address,
                    tocAccepted,
                    // The registration form shows the "Who's going" notice.
                    attendeeListNoticeAt: new Date(),
                },
            });
            expireCacheTag(CACHE_TAGS.memberStats);

            if (!emailVerified) {
                return NextResponse.json(
                    {
                        member: null,
                        unverified: true,
                        email,
                        message: "Profile created! Please check your email to verify your account before signing in.",
                    },
                    { status: 201 },
                );
            }

            const res = NextResponse.json({ member }, { status: 201 });
            res.cookies.set(
                SESSION_COOKIE_NAME,
                createSessionToken(member.id),
                SESSION_COOKIE_OPTIONS,
            );
            return res;
        }

        const member = await prisma.member.create({
            data: {
                lineUserId,
                displayName,
                email,
                phone,
                dob,
                address,
                tocAccepted,
                // The registration form shows the "Who's going" notice.
                attendeeListNoticeAt: new Date(),
            },
        });
        expireCacheTag(CACHE_TAGS.memberStats);

        return NextResponse.json({ member }, { status: 201 });
    } catch (error) {
        if ((error as { code?: unknown } | null)?.code === "P2002") {
            console.error("[api-members] Error registering member:", error);
            return NextResponse.json(
                { error: "This account is already registered." },
                { status: 409 },
            );
        }
        return serverErrorResponse("api-members", error);
    }
}
export async function PATCH(request: NextRequest) {
    // Members may only record which level celebrations and milestone cards they've seen.
    // classesAttended is set server-side (check-in) and never by the member.
    const updateSchema = z.strictObject({ seenMilestone: z.string().min(1).max(40) });

    const result = await resolveAuthenticatedMember(request);
    if (!result.ok) {
        return NextResponse.json({ error: result.error }, { status: result.status });
    }

    try {
        const body = await request.json();
        const parsed = updateSchema.safeParse(body);
        if (!parsed.success) {
            return NextResponse.json(
                { error: "Validation failed", details: parsed.error.format() },
                { status: 400 },
            );
        }
        // Only something the member has actually reached can be marked as seen.
        const { seenMilestone } = parsed.data;
        const { classesAttended } = result.member;
        const { memberLevels } = await getStudioSettings();
        const reached =
            memberLevels.some((tier) => tier.code === seenMilestone && classesAttended >= tier.at) ||
            getMilestoneStatuses(classesAttended, memberLevels).some(
                (status) => status.unlocked && status.milestone.code === seenMilestone,
            );
        if (!reached) {
            return NextResponse.json({ error: "Not reached yet" }, { status: 400 });
        }
        const member = await prisma.member.update({
            where: { id: result.member.id },
            data: { seenMilestones: [...new Set([...result.member.seenMilestones, seenMilestone])] },
        });
        return NextResponse.json({ member });
    } catch (error) {
        return serverErrorResponse("api-members", error);
    }
}

