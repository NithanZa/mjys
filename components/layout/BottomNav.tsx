"use client";

import { cn } from "@/lib/cn";
import { NAV_LABELS, type NavKey } from "@/lib/settings/schema";
import { useStudioSettings } from "@/lib/settings/use-studio-settings";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";

interface NavItem {
    key: NavKey;
    href: string;
    match: (pathname: string) => boolean;
}

const items: NavItem[] = [
    {
        key: "home",
        href: "/",
        match: (p) => p === "/",
    },
    {
        key: "book",
        href: "/book",
        match: (p) => p.startsWith("/book"),
    },
    {
        key: "promotion",
        href: "/promotion",
        match: (p) => p.startsWith("/promotion"),
    },
    {
        key: "about",
        href: "/about",
        match: (p) => p.startsWith("/about") || p.startsWith("/instructors"),
    },
    {
        key: "profile",
        href: "/profile",
        match: (p) => p.startsWith("/profile"),
    },
];

export function BottomNav() {
    const pathname = usePathname();
    const { settings } = useStudioSettings();

    return (
        <nav
            aria-label="Primary"
            className={cn(
                "fixed inset-x-0 bottom-0 z-30 border-t border-neutral-line bg-neutral-bg/95",
                "backdrop-blur-sm",
            )}
            style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
        >
            <ul className="mx-auto grid max-w-screen-sm grid-cols-5">
                {items.map((item) => {
                    const active = item.match(pathname);
                    const linkClass = cn(
                        "flex flex-col items-center justify-center gap-1 py-2.5",
                        "transition-colors duration-150",
                        active
                            ? "text-primary-500"
                            : "text-neutral-text-3 hover:text-neutral-text-2",
                    );

                    return (
                        <li key={item.href}>
                            <Link
                                href={item.href}
                                aria-current={active ? "page" : undefined}
                                className={linkClass}
                            >
                                <div
                                    className={cn(
                                        "relative h-6 w-6 overflow-hidden rounded-full",
                                        active && "ring-2 ring-primary-500 ring-offset-1 ring-offset-neutral-bg",
                                    )}
                                >
                                    <Image
                                        src={settings.navIcons[item.key]}
                                        alt={NAV_LABELS[item.key]}
                                        fill
                                        sizes="24px"
                                        className="object-cover"
                                    />
                                </div>
                                <span className="font-sans text-overline font-medium">
                                    {NAV_LABELS[item.key]}
                                </span>
                            </Link>
                        </li>
                    );
                })}
            </ul>
        </nav>
    );
}

/** Spacer to reserve room under content so BottomNav never covers it. */
export function BottomNavSpacer() {
    return (
        <div
            aria-hidden
            style={{
                height: `calc(64px + env(safe-area-inset-bottom))`,
            }}
        />
    );
}
