import type { NextConfig } from "next";

const nextConfig: NextConfig = {
    allowedDevOrigins: ["estella-tapelike-eulogistically.ngrok-free.dev"],
    images: {
        remotePatterns: [
            {
                protocol: "https",
                hostname: "**.supabase.co",
            },
            // LINE profile pictures for "Who's going". Keep in sync with
            // LINE_PICTURE_HOST in lib/line/picture-url.ts.
            {
                protocol: "https",
                hostname: "profile.line-scdn.net",
            },
        ],
    },
};

export default nextConfig;
