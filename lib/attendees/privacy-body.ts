import { z } from "zod";

/**
 * Body of PATCH /api/members/me/privacy. Strict: any other key is rejected,
 * and at least one field is required.
 */
export const privacyBodySchema = z
    .object({
        showInAttendeeList: z.boolean().optional(),
        acknowledgeAttendeeNotice: z.literal(true).optional(),
    })
    .strict()
    .refine((b) => Object.keys(b).length > 0, { message: "Nothing to update" });

export type PrivacyBody = z.infer<typeof privacyBodySchema>;
