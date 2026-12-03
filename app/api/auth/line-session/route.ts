import { NextRequest, NextResponse } from "next/server";
import {
    clearLineSessionCookie,
    createLineSessionToken,
    setLineSessionCookie,
} from "@/lib/auth/line-session";
import { isStandaloneMode } from "@/lib/auth/mode";
import { prisma } from "@/lib/db";
import { normalizeLinePictureUrl } from "@/lib/line/picture-url";
import { verifyLineIdToken } from "@/lib/line/verify-id-token";

export const dynamic = "force-dynamic";

/**
 * Exchanges a LIFF ID token for a 30-day session cookie. LINE ID tokens expire
 * after one hour, so member APIs authenticate with the cookie instead.
 */
export async function POST(request: NextRequest) {
    if (isStandaloneMode) {
        return NextResponse.json({ error: "LINE login is disabled" }, { status: 400 });
    }

    const authHeader = request.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) {
        return NextResponse.json({ error: "Missing LINE ID token" }, { status: 401 });
    }

    try {
        const claims = await verifyLineIdToken(authHeader.substring(7));
        if (!claims) {
            const res = NextResponse.json({ error: "Invalid LINE ID token" }, { status: 401 });
            clearLineSessionCookie(res);
            return res;
        }

        // Keep the "Who's going" picture current, only for members who are shown
        // in the list. updateMany is a no-op when there is no Member row.
        const pictureUrl = normalizeLinePictureUrl(claims.pictureUrl);
        try {
            await prisma.member.updateMany({
                where: {
                    lineUserId: claims.lineUserId,
                    showInAttendeeList: true,
                    ...(pictureUrl === null
                        ? { pictureUrl: { not: null } }
                        : { OR: [{ pictureUrl: null }, { pictureUrl: { not: pictureUrl } }] }),
                },
                data: { pictureUrl },
            });
        } catch (error) {
            console.error("[api-line-session] Failed to sync LINE picture:", error);
        }

        const res = NextResponse.json(
            { ok: true },
            { headers: { "Cache-Control": "no-store" } },
        );
        setLineSessionCookie(res, await createLineSessionToken(claims.lineUserId));
        return res;
    } catch (error) {
        console.error("[api-line-session] Failed to start LINE session:", error);
        return NextResponse.json(
            { error: "LINE login is not configured on the server" },
            { status: 503 },
        );
    }
}
