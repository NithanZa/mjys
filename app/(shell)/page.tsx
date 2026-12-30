"use client";

import {
    ThaiCalendarCard,
    TigerHeader,
    TigerPromoCard,
    WorkshopPromo,
} from "@/components/home";
import { MilestoneCelebrationCard } from "@/components/rewards";
import { useMember } from "@/lib/profile/use-member";
import { celebratedTierCodes, isCelebratedTier } from "@/lib/levels";
import { useStudioSettings } from "@/lib/settings/use-studio-settings";
import { getUnseenUnlockedMilestones } from "@/lib/rewards";
import { motion } from "motion/react";
import { useMemo, useCallback, useEffect, useState } from "react";
import { getHomeBanners, type HomeBannerDTO } from "@/lib/api/home-banners";

const containerVariants = {
    hidden: {},
    visible: {
        transition: {
            staggerChildren: 0.08,
        },
    },
};

const itemVariants = {
    hidden: { opacity: 0, y: 16 },
    visible: {
        opacity: 1,
        y: 0,
        transition: {
            duration: 0.4,
            ease: "easeOut" as const,
        },
    },
};

export default function HomePage() {
    const { member, markCelebrated, markMilestoneSeen } = useMember();
    const { memberLevels } = useStudioSettings().settings;
    const [banners, setBanners] = useState<HomeBannerDTO[]>([]);

    useEffect(() => {
        getHomeBanners().then(setBanners);
    }, []);

    // Show the first unseen unlocked milestone, if any.
    const unseenMilestones = useMemo(() => {
        if (!member) return [];
        return getUnseenUnlockedMilestones(
            member.classesAttended,
            [...celebratedTierCodes(member.celebratedLevels), ...member.seenMilestones],
            memberLevels,
        );
    }, [member, memberLevels]);

    const nextMilestone = unseenMilestones[0] ?? null;

    const handleDismiss = useCallback(async () => {
        if (!nextMilestone) return;
        if (isCelebratedTier(nextMilestone.code)) await markCelebrated(nextMilestone.code);
        else await markMilestoneSeen(nextMilestone.code);
    }, [nextMilestone, markCelebrated, markMilestoneSeen]);

    return (
        <>
            <motion.div
                className="mx-auto flex w-full max-w-screen-sm flex-col gap-5 pb-12"
                variants={containerVariants}
                initial="hidden"
                animate="visible"
            >
                <motion.div variants={itemVariants}>
                    <TigerHeader />
                </motion.div>

                <motion.div variants={itemVariants}>
                    <ThaiCalendarCard displayName={member?.displayName} />
                </motion.div>

                {nextMilestone && (
                    <motion.div variants={itemVariants}>
                        <MilestoneCelebrationCard
                            milestone={nextMilestone}
                            onDismiss={handleDismiss}
                        />
                    </motion.div>
                )}

                {banners.map((banner) => (
                    <motion.div key={banner.id} variants={itemVariants}>
                        <TigerPromoCard
                            href={banner.href}
                            title={banner.title}
                            eyebrow={banner.eyebrow || undefined}
                            image={banner.imageUrl}
                        />
                    </motion.div>
                ))}

                <motion.div variants={itemVariants}>
                    <WorkshopPromo />
                </motion.div>
            </motion.div>
        </>
    );
}
