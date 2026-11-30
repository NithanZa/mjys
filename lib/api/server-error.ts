import { NextResponse } from "next/server";

/** Thrown when a backing service the request depends on cannot be reached. */
export class ServiceUnavailableError extends Error {
    constructor(
        readonly service: string,
        cause?: unknown,
    ) {
        super(`${service} could not be reached`, { cause });
        this.name = "ServiceUnavailableError";
    }
}

const NETWORK_CODES = new Set([
    "ENOTFOUND",
    "EAI_AGAIN",
    "ECONNREFUSED",
    "ECONNRESET",
    "ETIMEDOUT",
    "UND_ERR_CONNECT_TIMEOUT",
]);

type Classified = { status: number; message: string };

function errorChain(error: unknown): Array<Record<string, unknown>> {
    const chain: Array<Record<string, unknown>> = [];
    let current: unknown = error;
    while (current && typeof current === "object" && chain.length < 5) {
        chain.push(current as Record<string, unknown>);
        current = (current as { cause?: unknown }).cause;
    }
    return chain;
}

function classify(error: unknown): Classified {
    const chain = errorChain(error);

    const unavailable = chain.find((e) => e instanceof ServiceUnavailableError) as
        | ServiceUnavailableError
        | undefined;
    if (unavailable) {
        return {
            status: 503,
            message: `${unavailable.service} is unreachable, so this request can't be processed right now. Please try again later.`,
        };
    }

    if (error instanceof SyntaxError) {
        return { status: 400, message: "The request body is not valid JSON." };
    }

    const isPrisma = chain.some(
        (e) => typeof e.name === "string" && e.name.startsWith("PrismaClient"),
    );
    const isDbConnection = chain.some(
        (e) =>
            (typeof e.code === "string" && /^P10(0[0-2]|1[0-7])$/.test(e.code)) ||
            e.name === "PrismaClientInitializationError" ||
            (isPrisma && typeof e.code === "string" && NETWORK_CODES.has(e.code)),
    );
    if (isDbConnection) {
        return {
            status: 503,
            message: "The database could not be reached. Please try again in a moment.",
        };
    }

    const isNetwork = chain.some(
        (e) => typeof e.code === "string" && NETWORK_CODES.has(e.code),
    );
    if (isNetwork) {
        return {
            status: 503,
            message: "An upstream service could not be reached. Please try again in a moment.",
        };
    }

    const message = error instanceof Error ? error.message : String(error);
    if (/is not (configured|set)/i.test(message)) {
        return {
            status: 500,
            message:
                process.env.NODE_ENV === "production"
                    ? "The server is misconfigured. Please contact the studio."
                    : `Server configuration error: ${message}.`,
        };
    }

    if (isPrisma) {
        return { status: 500, message: "A database error occurred. Please try again." };
    }

    return { status: 500, message: "Something went wrong on our side. Please try again." };
}

/**
 * Log an unexpected route error and return a JSON response whose `error`
 * names what actually failed. Outside production the raw message is attached
 * as `detail` to make local debugging possible.
 */
export function serverErrorResponse(scope: string, error: unknown): NextResponse {
    console.error(`[${scope}]`, error);
    const { status, message } = classify(error);
    const body: { error: string; detail?: string } = { error: message };
    if (process.env.NODE_ENV !== "production") {
        body.detail = errorChain(error)
            .map((e) => (typeof e.message === "string" ? e.message : ""))
            .filter(Boolean)
            .join(" ← ");
    }
    return NextResponse.json(body, { status });
}
