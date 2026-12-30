"use client";

import { useEffect, useState, useCallback } from "react";
import { format, parseISO } from "date-fns";
import { toZonedTime } from "date-fns-tz";
import { STUDIO_TZ } from "@/lib/dates";
import { getLevel } from "@/lib/levels";
import { useStudioSettings } from "@/lib/settings/use-studio-settings";
import { cn } from "@/lib/cn";
import { Button, Card, Badge, Sheet, Modal, Input, Sparkline } from "@/components/ui";
import {
    Users,
    Search,
    Phone,
    Mail,
    Award,
    Plus,
    Clock,
    Loader,
    ChevronRight,
    Trash2,
} from "lucide-react";

interface Member {
    id: string;
    lineUserId: string;
    displayName: string;
    email: string;
    phone: string;
    classesAttended: number;
    level: "CAT" | "TIGER" | "LEOPARD";
    isAdmin: boolean;
    createdAt: string;
    lastCheckedInAt?: string | null;
    riskStatus?: "active" | "inactive" | "expiring";
}

interface Package {
    id: string;
    classesRemaining: number;
    expiresAt: string;
    status: "ACTIVE" | "EXPIRED" | "EXHAUSTED";
    createdAt: string;
    offer: {
        name: string;
    };
}

interface Attendance {
    id: string;
    status: "BOOKED" | "CHECKED_IN" | "CANCELLED" | "NO_SHOW";
    checkedInAt: string | null;
    createdAt: string;
    classOccurrence: {
        startsAt: string;
        name: string;
        instructor: {
            name: string;
        };
    };
}

interface Milestone {
    id: string;
    unlockedAt: string;
    milestone: {
        name: string;
    };
}

interface MembersDirectoryTabProps {
    onLoading?: (loading: boolean) => void;
}

interface PackageOfferChoice {
    id: string;
    name: string;
    priceTHB: number;
    classCount: number;
    active: boolean;
}

export function MembersDirectoryTab({ onLoading }: MembersDirectoryTabProps) {
    const [members, setMembers] = useState<Member[]>([]);
    const [loading, setLoading] = useState(true);
    const [searchQuery, setSearchQuery] = useState("");

    // Details state
    const [selectedMember, setSelectedMember] = useState<Member | null>(null);
    const [loadingDetail, setLoadingDetail] = useState(false);
    const [packages, setPackages] = useState<Package[]>([]);
    const [remainingClasses, setRemainingClasses] = useState(0);
    const [balanceInput, setBalanceInput] = useState<number | "">(0);
    const [savingBalance, setSavingBalance] = useState(false);
    const [savingAdmin, setSavingAdmin] = useState(false);
    // The admin access change waiting for confirmation.
    const [adminChange, setAdminChange] = useState<{ member: Member; isAdmin: boolean } | null>(null);
    const [attendances, setAttendances] = useState<Attendance[]>([]);
    const [milestones, setMilestones] = useState<Milestone[]>([]);
    const [sixMonthAttendanceTrend, setSixMonthAttendanceTrend] = useState<number[]>([]);
    const [favoriteInstructor, setFavoriteInstructor] = useState<{ id: string; name: string; attendanceCount: number } | null>(null);

    // Manual Grant state
    const [grantModalOpen, setGrantSheetOpen] = useState(false);
    const [packageOffers, setPackageOffers] = useState<PackageOfferChoice[]>([]);
    const [selectedOfferId, setSelectedOfferId] = useState("");
    const [submittingGrant, setSubmittingGrant] = useState(false);

    // Administrative Deletion state
    const [adminDeleteModalOpen, setAdminDeleteModalOpen] = useState(false);
    const [adminConfirmText, setAdminConfirmText] = useState("");
    const [isDeletingMember, setIsDeletingMember] = useState(false);

    // Administrative Reset state
    const [adminResetModalOpen, setAdminResetModalOpen] = useState(false);
    const [adminResetConfirmText, setAdminResetConfirmText] = useState("");
    const [isResettingMember, setIsResettingMember] = useState(false);

    // Bulk actions state
    const [selectedMemberIds, setSelectedMemberIds] = useState<Set<string>>(new Set());
    const { memberLevels } = useStudioSettings().settings;
    const [levelFilter, setLevelFilter] = useState<"" | "CAT" | "TIGER" | "LEOPARD">("");
    const [statusFilter, setStatusFilter] = useState<"" | "active" | "inactive" | "expiring">("");
    const [bulkGrantModalOpen, setBulkGrantModalOpen] = useState(false);
    const [bulkGrantOfferId, setBulkGrantOfferId] = useState("");
    const [isSubmittingBulkGrant, setIsSubmittingBulkGrant] = useState(false);

    const handleDeleteMember = async () => {
        if (!selectedMember || adminConfirmText.trim().toUpperCase() !== "DELETE") return;
        setIsDeletingMember(true);
        try {
            const res = await fetch(`/api/admin/members/${selectedMember.id}?action=delete`, {
                method: "DELETE",
            });
            if (res.ok) {
                alert("Member and all their associated data have been permanently deleted.");
                setAdminDeleteModalOpen(false);
                setSelectedMember(null);
                loadMembers(searchQuery);
            } else {
                const err = await res.json();
                alert(err.error || "Failed to delete member.");
            }
        } catch (err) {
            console.error("Error deleting member:", err);
            alert("Network error.");
        } finally {
            setIsDeletingMember(false);
        }
    };

    const handleResetMember = async () => {
        if (!selectedMember || adminResetConfirmText.trim().toUpperCase() !== "WIPE") return;
        setIsResettingMember(true);
        try {
            const res = await fetch(`/api/admin/members/${selectedMember.id}?action=reset`, {
                method: "DELETE",
            });
            if (res.ok) {
                alert("Member's class history, packages, milestones, and payment slips have been completely wiped. Profile reset to brand new CAT level.");
                setAdminResetModalOpen(false);
                setSelectedMember(null);
                loadMembers(searchQuery);
            } else {
                const err = await res.json();
                alert(err.error || "Failed to reset member.");
            }
        } catch (err) {
            console.error("Error resetting member:", err);
            alert("Network error.");
        } finally {
            setIsResettingMember(false);
        }
    };

    const loadMembers = useCallback(async (q: string) => {
        setLoading(true);
        onLoading?.(true);
        try {
            const res = await fetch(`/api/admin/members?q=${encodeURIComponent(q)}`);
            if (res.ok) {
                const data = await res.json();
                setMembers(data.members);
            }
        } catch (error) {
            console.error("Failed to load members:", error);
        } finally {
            setLoading(false);
            onLoading?.(false);
        }
    }, [onLoading]);

    // Load member detail deep-dive
    const handleMemberClick = async (member: Member) => {
        setSelectedMember(member);
        setLoadingDetail(true);
        setPackages([]);
        setRemainingClasses(0);
        setBalanceInput(0);
        setAttendances([]);
        setMilestones([]);
        setSixMonthAttendanceTrend([]);
        setFavoriteInstructor(null);

        try {
            const res = await fetch(`/api/admin/members/${member.id}`);
            if (res.ok) {
                const data = await res.json();
                setPackages(data.packages);
                setRemainingClasses(data.remainingClasses);
                setBalanceInput(data.remainingClasses);
                setAttendances(data.attendances);
                setMilestones(data.milestones);
                setSixMonthAttendanceTrend(data.sixMonthAttendanceTrend || []);
                setFavoriteInstructor(data.favoriteInstructor || null);
            }
        } catch (err) {
            console.error("Failed to load member profile:", err);
        } finally {
            setLoadingDetail(false);
        }
    };

    const handleBalanceSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!selectedMember) return;

        const nextBalance = Number(balanceInput);
        if (!Number.isInteger(nextBalance) || nextBalance < 0) {
            alert("Remaining classes must be a nonnegative integer.");
            return;
        }

        setSavingBalance(true);
        try {
            const res = await fetch(`/api/admin/members/${selectedMember.id}`, {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ remainingClasses: nextBalance }),
            });

            if (res.ok) {
                setRemainingClasses(nextBalance);
                await handleMemberClick(selectedMember);
            } else {
                const err = await res.json();
                alert(err.error || "Failed to update remaining classes.");
            }
        } catch (err) {
            console.error("Failed to update remaining classes:", err);
            alert("Network error.");
        } finally {
            setSavingBalance(false);
        }
    };

    const handleConfirmAdminChange = async () => {
        if (!adminChange) return;
        const { member, isAdmin } = adminChange;
        setSavingAdmin(true);
        try {
            const res = await fetch(`/api/admin/members/${member.id}`, {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ isAdmin }),
            });
            if (res.ok) {
                setMembers((prev) => prev.map((m) => (m.id === member.id ? { ...m, isAdmin } : m)));
                setSelectedMember((prev) => (prev?.id === member.id ? { ...prev, isAdmin } : prev));
                setAdminChange(null);
            } else {
                const err = await res.json();
                alert(err.error || "Failed to update admin access.");
            }
        } catch (err) {
            console.error("Failed to update admin access:", err);
            alert("Network error.");
        } finally {
            setSavingAdmin(false);
        }
    };

    // Load package choices for the single and bulk grant modals
    const loadPackageOffers = async () => {
        try {
            const res = await fetch("/api/admin/packages");
            if (res.ok) {
                const data = await res.json();
                setPackageOffers(
                    (data.offers as PackageOfferChoice[]).filter((offer) => offer.active),
                );
            }
        } catch (err) {
            console.error(err);
        }
    };

    const handleOpenGrantModal = () => {
        setGrantSheetOpen(true);
        void loadPackageOffers();
    };

    const handleOpenBulkGrantModal = () => {
        setBulkGrantModalOpen(true);
        void loadPackageOffers();
    };

    const handleGrantSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!selectedMember || !selectedOfferId) return;

        setSubmittingGrant(true);
        try {
            const res = await fetch(`/api/admin/members/${selectedMember.id}`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ packageOfferId: selectedOfferId }),
            });

            if (res.ok) {
                alert("Package granted. Its classes were added to the member's pooled balance.");
                setGrantSheetOpen(false);
                setSelectedOfferId("");
                // Refresh detail views
                handleMemberClick(selectedMember);
            } else {
                const err = await res.json();
                alert(err.error || "Failed to grant package.");
            }
        } catch (err) {
            console.error(err);
            alert("Network error.");
        } finally {
            setSubmittingGrant(false);
        }
    };

    const handleBulkGrant = async (e: React.FormEvent) => {
        e.preventDefault();
        if (selectedMemberIds.size === 0 || !bulkGrantOfferId) return;

        setIsSubmittingBulkGrant(true);
        try {
            const res = await fetch("/api/admin/members/bulk-grant", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    memberIds: Array.from(selectedMemberIds),
                    packageOfferId: bulkGrantOfferId,
                }),
            });

            if (res.ok) {
                const data = await res.json();
                alert(`Successfully granted package to ${data.grantedCount} members!`);
                setBulkGrantModalOpen(false);
                setBulkGrantOfferId("");
                setSelectedMemberIds(new Set());
                loadMembers(searchQuery);
            } else {
                const err = await res.json();
                alert(err.error || "Failed to grant packages.");
            }
        } catch (err) {
            console.error(err);
            alert("Network error.");
        } finally {
            setIsSubmittingBulkGrant(false);
        }
    };

    const handleBulkExport = async () => {
        if (selectedMemberIds.size === 0) return;

        try {
            const ids = Array.from(selectedMemberIds).join(",");
            const res = await fetch(`/api/admin/members/export?ids=${encodeURIComponent(ids)}`);
            if (res.ok) {
                const blob = await res.blob();
                const url = window.URL.createObjectURL(blob);
                const a = document.createElement("a");
                a.href = url;
                a.download = `members-export-${Date.now()}.csv`;
                document.body.appendChild(a);
                a.click();
                window.URL.revokeObjectURL(url);
                document.body.removeChild(a);
            } else {
                alert("Failed to export members.");
            }
        } catch (err) {
            console.error(err);
            alert("Network error.");
        }
    };

    // Filter members based on active filters
    const filteredMembers = members.filter((member) => {
        if (levelFilter && member.level !== levelFilter) return false;
        if (statusFilter && member.riskStatus !== statusFilter) return false;
        return true;
    });

    useEffect(() => {
        const timeout = setTimeout(() => {
            loadMembers(searchQuery);
        }, 300); // debounce text searching

        return () => clearTimeout(timeout);
    }, [searchQuery, loadMembers]);

    return (
        <div
            className={cn(
                "flex flex-col gap-6 transition-[margin] duration-300",
                selectedMember && "lg:mr-[32rem] xl:mr-[35rem]",
            )}
        >
            {/* SEARCH AND FILTERS */}
            <div className="flex flex-col gap-3 bg-neutral-card border border-neutral-line rounded-md p-3.5 shadow-sm">
                <div className="flex gap-4 items-center">
                    <div className="relative flex-1">
                        <Search className="absolute left-3 top-3.5 h-4.5 w-4.5 text-neutral-text-3" />
                        <input
                            type="text"
                            placeholder="Search members by name, phone, or email…"
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            className="w-full h-11 pl-10 pr-4 rounded-sm bg-neutral-bg border border-neutral-line text-neutral-text focus-visible:outline-primary-500 text-body-sm"
                        />
                    </div>
                </div>

                {/* Filters Row */}
                <div className="flex gap-3 items-center flex-wrap">
                    <select
                        value={levelFilter}
                        onChange={(e) => setLevelFilter(e.target.value as typeof levelFilter)}
                        className="h-9 px-3 rounded-sm bg-neutral-bg border border-neutral-line text-neutral-text focus-visible:outline-primary-500 text-body-sm"
                    >
                        <option value="">All Levels</option>
                        <option value="CAT">{memberLevels[0].label}</option>
                        <option value="TIGER">{memberLevels[1].label}</option>
                        <option value="LEOPARD">{memberLevels[2].label} and above</option>
                    </select>

                    <select
                        value={statusFilter}
                        onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
                        className="h-9 px-3 rounded-sm bg-neutral-bg border border-neutral-line text-neutral-text focus-visible:outline-primary-500 text-body-sm"
                    >
                        <option value="">All Status</option>
                        <option value="active">Active</option>
                        <option value="inactive">Inactive 30+ days</option>
                        <option value="expiring">Expiring Soon</option>
                    </select>

                    {selectedMemberIds.size > 0 && (
                        <>
                            <div className="flex-1" />
                            <span className="text-caption font-medium text-neutral-text-2">
                                {selectedMemberIds.size} selected
                            </span>
                            <Button
                                variant="secondary"
                                size="sm"
                                onClick={handleOpenBulkGrantModal}
                            >
                                Grant Package
                            </Button>
                            <Button
                                variant="secondary"
                                size="sm"
                                onClick={handleBulkExport}
                            >
                                Export CSV
                            </Button>
                            <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => setSelectedMemberIds(new Set())}
                            >
                                Clear
                            </Button>
                        </>
                    )}
                </div>
            </div>

            {/* MEMBERS TABLE */}
            <div className="flex-grow min-h-[300px]">
                {loading ? (
                    <div className="flex flex-col items-center justify-center py-20 gap-2">
                        <Loader className="h-8 w-8 animate-spin text-primary-600" />
                        <span className="text-body-sm text-neutral-text-3 font-medium">Searching directory…</span>
                    </div>
                ) : filteredMembers.length === 0 ? (
                    <div className="flex flex-col items-center justify-center py-16 px-4 border border-neutral-line rounded-md bg-neutral-card text-center">
                        <Users className="h-12 w-12 text-neutral-line mb-3" />
                        <p className="font-display text-h3 font-semibold text-neutral-ink">No members found</p>
                        <p className="font-sans text-caption text-neutral-text-3 max-w-md mt-1">
                            {members.length === 0
                                ? "Your search query did not return any records. Try checking for typos or searching a different phone."
                                : "No members match the selected filters. Try adjusting your filters."}
                        </p>
                    </div>
                ) : (
                    <div className="overflow-x-auto border border-neutral-line bg-neutral-card rounded-md shadow-sm">
                        <table className="w-full text-left border-collapse text-body-sm">
                            <thead>
                                <tr className="border-b border-neutral-line bg-neutral-bg font-display text-overline uppercase tracking-[0.08em] text-neutral-text-2">
                                    <th className="p-4 w-12">
                                        <input
                                            type="checkbox"
                                            checked={selectedMemberIds.size === filteredMembers.length && filteredMembers.length > 0}
                                            onChange={(e) => {
                                                if (e.target.checked) {
                                                    setSelectedMemberIds(new Set(filteredMembers.map((m) => m.id)));
                                                } else {
                                                    setSelectedMemberIds(new Set());
                                                }
                                            }}
                                            className="rounded border-neutral-line"
                                        />
                                    </th>
                                    <th className="p-4">Customer Name</th>
                                    <th className={cn("hidden p-4 sm:table-cell sm:w-[18rem]", selectedMember && "sm:hidden")}>Contact Info</th>
                                    <th className="p-4">Tier Level</th>
                                    <th className="p-4">Attended Classes</th>
                                    <th className={cn("hidden p-4 sm:table-cell", selectedMember && "sm:hidden")}>Status</th>
                                    <th className="p-4">Registered On</th>
                                    <th className="p-4 text-right">Action</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-neutral-line">
                                {filteredMembers.map((member) => {
                                    const createdLocal = toZonedTime(parseISO(member.createdAt), STUDIO_TZ);
                                    const levelInfo = getLevel(member.classesAttended, memberLevels);
                                    const isSelected = selectedMemberIds.has(member.id);
                                    return (
                                        <tr key={member.id} className={`hover:bg-neutral-bg/50 transition-colors ${isSelected ? "bg-primary-50" : ""}`}>
                                            <td className="p-4 w-12">
                                                <input
                                                    type="checkbox"
                                                    checked={isSelected}
                                                    onChange={(e) => {
                                                        const newIds = new Set(selectedMemberIds);
                                                        if (e.target.checked) {
                                                            newIds.add(member.id);
                                                        } else {
                                                            newIds.delete(member.id);
                                                        }
                                                        setSelectedMemberIds(newIds);
                                                    }}
                                                    className="rounded border-neutral-line"
                                                />
                                            </td>
                                            <td className="p-4">
                                                <span className="font-display text-body-sm font-semibold text-neutral-ink">
                                                    {member.displayName}
                                                </span>
                                            </td>
                                            <td className={cn("hidden p-4 sm:table-cell sm:w-[18rem]", selectedMember && "sm:hidden")}>
                                                <div className="flex flex-col gap-0.5 font-sans text-caption text-neutral-text-3">
                                                    <span className="whitespace-nowrap">📞 {member.phone}</span>
                                                    <span className="whitespace-nowrap">✉️ {member.email}</span>
                                                </div>
                                            </td>
                                            <td className="p-4">
                                                <Badge
                                                    tone={
                                                        member.level === "CAT"
                                                            ? "neutral"
                                                            : member.level === "TIGER"
                                                              ? "primary"
                                                              : "accent"
                                                    }
                                                    className="font-medium text-caption"
                                                >
                                                    {levelInfo.label}
                                                </Badge>
                                            </td>
                                            <td className="p-4 font-semibold text-neutral-ink">
                                                {member.classesAttended} <span className={selectedMember ? "hidden" : "hidden sm:inline"}>classes</span><span className={selectedMember ? "" : "sm:hidden"}>cls</span>
                                            </td>
                                            <td className={cn("hidden p-4 sm:table-cell", selectedMember && "sm:hidden")}>
                                                {member.riskStatus === "inactive" && (
                                                    <Badge tone="error" className="text-caption">
                                                        Inactive 30+ days
                                                    </Badge>
                                                )}
                                                {member.riskStatus === "expiring" && (
                                                    <Badge tone="warning" className="text-caption">
                                                        Expiring Soon
                                                    </Badge>
                                                )}
                                                {member.riskStatus === "active" && (
                                                    <Badge tone="success" className="text-caption">
                                                        Active
                                                    </Badge>
                                                )}
                                            </td>
                                            <td className="p-4 text-neutral-text-2">
                                                {format(createdLocal, "d MMM yyyy")}
                                            </td>
                                            <td className="p-4 text-right">
                                                <Button
                                                    variant="secondary"
                                                    size="sm"
                                                    rightIcon={<ChevronRight className="h-4 w-4" />}
                                                    onClick={() => handleMemberClick(member)}
                                                >
                                                    {selectedMember ? (
                                                        "View"
                                                    ) : (
                                                        <>
                                                            <span className="sm:hidden">View</span>
                                                            <span className="hidden sm:inline">View Profile</span>
                                                        </>
                                                    )}
                                                </Button>
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                )}
            </div>

            <Sheet
                open={selectedMember !== null}
                onClose={() => {
                    setSelectedMember(null);
                    setAdminDeleteModalOpen(false);
                    setAdminResetModalOpen(false);
                }}
                title={selectedMember ? (
                    <div className="flex items-center gap-2">
                        <span>{selectedMember.displayName}</span>
                        {selectedMember.riskStatus === "inactive" && (
                            <Badge tone="error" className="text-caption">
                                Inactive 30+ days
                            </Badge>
                        )}
                        {selectedMember.riskStatus === "expiring" && (
                            <Badge tone="warning" className="text-caption">
                                Expiring Soon
                            </Badge>
                        )}
                        {selectedMember.riskStatus === "active" && (
                            <Badge tone="success" className="text-caption">
                                Active
                            </Badge>
                        )}
                    </div>
                ) : "Member Profile"}
                desktopSidebar
                className="lg:w-[34rem] xl:w-[38rem]"
            >
                {selectedMember && (
                    <div className="flex flex-col gap-6 mt-6 font-sans pb-4 lg:mt-0">
                        {/* Level progress strip */}
                        <div className="bg-primary-50/50 border border-primary-200 rounded-md p-4 flex justify-between items-center gap-4">
                            <div className="flex-1">
                                <span className="text-[10px] font-bold text-primary-800 uppercase tracking-wider">
                                    Current Tier Level
                                </span>
                                <h3 className="font-display text-h3 font-bold text-neutral-ink mt-0.5">
                                    {getLevel(selectedMember.classesAttended, memberLevels).label}
                                </h3>
                                <p className="text-caption text-neutral-text-2 mt-1">
                                    Progress: {selectedMember.classesAttended} classes attended total.
                                    {getLevel(selectedMember.classesAttended, memberLevels).next && (
                                        <span> Only {getLevel(selectedMember.classesAttended, memberLevels).remaining} left to reach next rank!</span>
                                    )}
                                </p>
                                {getLevel(selectedMember.classesAttended, memberLevels).next ? (
                                    <div className="mt-3 flex flex-col gap-1.5">
                                        <div className="flex justify-between text-caption">
                                            <span className="font-medium text-neutral-text-2">Progress to {getLevel(selectedMember.classesAttended, memberLevels).next!.label}</span>
                                            <span className="font-semibold text-primary-700">
                                                {Math.round(getLevel(selectedMember.classesAttended, memberLevels).progress * 100)}%
                                            </span>
                                        </div>
                                        <div className="w-full h-2 bg-primary-200 rounded-full overflow-hidden">
                                            <div
                                                className="h-full bg-primary-600 transition-all duration-300"
                                                style={{
                                                    width: `${Math.min(100, getLevel(selectedMember.classesAttended, memberLevels).progress * 100)}%`,
                                                }}
                                            />
                                        </div>
                                    </div>
                                ) : null}
                            </div>
                            <Award className="h-10 w-10 text-primary-500 shrink-0" />
                        </div>

                        {/* 6-Month Attendance Sparkline */}
                        {sixMonthAttendanceTrend.length > 0 && (
                            <Card className="border border-neutral-line p-4 flex flex-col gap-3">
                                <div className="flex items-center justify-between">
                                    <p className="text-caption font-semibold uppercase tracking-[0.05em] text-neutral-text-3">
                                        6-Month Attendance Trend
                                    </p>
                                    <Sparkline
                                        data={sixMonthAttendanceTrend}
                                        width={80}
                                        height={20}
                                        color="currentColor"
                                        className="text-primary-600"
                                    />
                                </div>
                                <p className="text-caption text-neutral-text-3">
                                    Classes attended per month (checked-in only)
                                </p>
                            </Card>
                        )}

                        {/* Contact info details card */}
                        <Card className="border border-neutral-line p-4 flex flex-col gap-3">
                            <h3 className="font-display text-body font-semibold text-neutral-ink border-b border-neutral-line pb-2.5">
                                Registration Details
                            </h3>
                            <div className="grid grid-cols-2 gap-4 text-body-sm text-neutral-text-2">
                                <div className="flex flex-col gap-1">
                                    <span className="text-[11px] font-semibold text-neutral-text-3 uppercase tracking-wider">Phone Number</span>
                                    <span className="font-medium flex items-center gap-1.5"><Phone className="h-4 w-4 text-neutral-text-3" /> {selectedMember.phone}</span>
                                </div>
                                <div className="flex flex-col gap-1">
                                    <span className="text-[11px] font-semibold text-neutral-text-3 uppercase tracking-wider">Email Address</span>
                                    <span className="font-medium flex items-center gap-1.5"><Mail className="h-4 w-4 text-neutral-text-3" /> {selectedMember.email}</span>
                                </div>
                            </div>
                        </Card>

                        {/* LINE admin access */}
                        <Card className="border border-neutral-line p-4">
                            <label className="flex items-start gap-3">
                                <input
                                    type="checkbox"
                                    className="mt-0.5 h-5 w-5 shrink-0 accent-primary-600"
                                    checked={selectedMember.isAdmin}
                                    disabled={savingAdmin}
                                    onChange={(e) => setAdminChange({ member: selectedMember, isAdmin: e.target.checked })}
                                />
                                <span>
                                    <span className="block text-body-sm font-semibold text-neutral-ink">Studio admin on LINE</span>
                                    <span className="block text-caption text-neutral-text-3">
                                        Gets attendance messages after each class and can mark who came. They need to have added
                                        the studio&apos;s LINE account as a friend.
                                    </span>
                                </span>
                            </label>
                        </Card>

                        {/* Favorite Instructor */}
                        {favoriteInstructor && (
                            <Card className="border border-neutral-line p-4 flex flex-col gap-3 bg-primary-50/30">
                                <h3 className="font-display text-body font-semibold text-neutral-ink">
                                    Favorite Instructor
                                </h3>
                                <div className="flex items-center justify-between">
                                    <div className="flex flex-col gap-1">
                                        <p className="font-display text-h4 font-bold text-neutral-ink">
                                            {favoriteInstructor.name}
                                        </p>
                                        <p className="text-caption text-neutral-text-3">
                                            {favoriteInstructor.attendanceCount} checked-in classes
                                        </p>
                                    </div>
                                    <Award className="h-6 w-6 text-primary-600 shrink-0" />
                                </div>
                            </Card>
                        )}

                        {/* Milestones & Achievements */}
                        <div className="border-t border-neutral-line pt-5 flex flex-col gap-3">
                            <h3 className="font-display text-body font-semibold text-neutral-ink flex items-center gap-2">
                                Unlocked Milestones & Achievements <Badge tone="primary">{milestones.length}</Badge>
                            </h3>
                            <div className="border border-neutral-line bg-neutral-card rounded-md p-3.5">
                                {loadingDetail ? (
                                    <div className="flex items-center justify-center p-4">
                                        <Loader className="h-5 w-5 animate-spin text-neutral-text-3" />
                                    </div>
                                ) : milestones.length === 0 ? (
                                    <div className="text-center text-caption text-neutral-text-3 italic py-2">
                                        No milestones or toy rewards unlocked yet.
                                    </div>
                                ) : (
                                    <div className="flex flex-wrap gap-2">
                                        {milestones.map((m) => (
                                            <div
                                                key={m.id}
                                                className="flex items-center gap-1.5 bg-primary-50 border border-primary-200 text-primary-800 rounded-sm px-2.5 py-1 text-caption font-medium"
                                            >
                                                <Award className="h-3.5 w-3.5 text-primary-500" />
                                                <span>{m.milestone.name}</span>
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </div>
                        </div>

                        {/* Pooled class balance and dated lots */}
                        <div className="border-t border-neutral-line pt-5 flex flex-col gap-3">
                            <div className="flex justify-between items-center">
                                <h3 className="font-display text-body font-semibold text-neutral-ink">
                                    Class Balance & Package Lots
                                </h3>
                                <Button
                                    variant="secondary"
                                    size="sm"
                                    leftIcon={<Plus className="h-4 w-4" />}
                                    onClick={handleOpenGrantModal}
                                >
                                    Grant Offer
                                </Button>
                            </div>

                            <form
                                onSubmit={handleBalanceSubmit}
                                className="rounded-md border border-primary-200 bg-primary-50/50 p-4"
                            >
                                <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
                                    <div>
                                        <p className="text-[11px] font-semibold uppercase tracking-wider text-primary-800">
                                            Pooled Usable Balance
                                        </p>
                                        <p className="font-display text-display-sm font-bold text-neutral-ink">
                                            {remainingClasses} classes
                                        </p>
                                        <p className="mt-1 text-caption text-neutral-text-3">
                                            Sum of unexpired lots with classes remaining.
                                        </p>
                                    </div>
                                    <div className="flex items-end gap-2">
                                        <div className="flex flex-col gap-1">
                                            <label
                                                htmlFor="member-remaining-classes"
                                                className="text-caption font-medium text-neutral-text-2"
                                            >
                                                Set balance
                                            </label>
                                            <Input
                                                id="member-remaining-classes"
                                                type="number"
                                                min={0}
                                                step={1}
                                                value={balanceInput}
                                                onChange={(e) => setBalanceInput(e.target.value === "" ? "" : Number(e.target.value))}
                                                className="w-24"
                                                required
                                            />
                                        </div>
                                        <Button
                                            type="submit"
                                            variant="primary"
                                            size="sm"
                                            loading={savingBalance}
                                            disabled={savingBalance}
                                        >
                                            Save
                                        </Button>
                                    </div>
                                </div>
                            </form>

                            <div className="border border-neutral-line bg-neutral-card rounded-md p-3.5">
                                <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-neutral-text-3">
                                    Lot Breakdown
                                </p>
                                {loadingDetail ? (
                                    <div className="flex items-center justify-center p-4">
                                        <Loader className="h-5 w-5 animate-spin text-neutral-text-3" />
                                    </div>
                                ) : packages.length === 0 ? (
                                    <div className="text-center text-caption text-neutral-text-3 italic py-2">
                                        No package lots. Grant an offer to create a dated lot.
                                    </div>
                                ) : (
                                    <ul className="divide-y divide-neutral-line">
                                        {packages.map((pkg) => {
                                            const expiresLocal = toZonedTime(parseISO(pkg.expiresAt), STUDIO_TZ);
                                            return (
                                                <li key={pkg.id} className="p-3 flex items-center justify-between gap-4">
                                                    <div className="flex flex-col">
                                                        <span className="font-display text-body-sm font-semibold text-neutral-ink">
                                                            {pkg.offer.name}
                                                        </span>
                                                        <span className="font-sans text-caption text-neutral-text-3 mt-0.5">
                                                            {pkg.classesRemaining} classes remaining
                                                        </span>
                                                    </div>
                                                    <div className="flex items-center gap-2">
                                                        <div className="text-right">
                                                            <p className="text-caption font-semibold text-neutral-text-2">
                                                                Expires {format(expiresLocal, "d MMM yyyy")}
                                                            </p>
                                                        </div>
                                                        <Badge
                                                            tone={
                                                                pkg.status === "ACTIVE"
                                                                    ? "success"
                                                                    : pkg.status === "EXPIRED"
                                                                      ? "error"
                                                                      : "neutral"
                                                            }
                                                            className="text-caption shrink-0"
                                                        >
                                                            {pkg.status}
                                                        </Badge>
                                                    </div>
                                                </li>
                                            );
                                        })}
                                    </ul>
                                )}
                            </div>
                        </div>

                        {/* Class attendance history */}
                        <div className="border-t border-neutral-line pt-5 flex flex-col gap-3">
                            <h3 className="font-display text-body font-semibold text-neutral-ink flex items-center gap-2">
                                Class Attendance History <Badge tone="primary">{attendances.length}</Badge>
                            </h3>
                            <div className="border border-neutral-line bg-neutral-card rounded-md p-3.5 max-h-96 overflow-y-auto">
                                {loadingDetail ? (
                                    <div className="flex items-center justify-center p-4">
                                        <Loader className="h-5 w-5 animate-spin text-neutral-text-3" />
                                    </div>
                                ) : attendances.length === 0 ? (
                                    <div className="text-center text-caption text-neutral-text-3 italic py-2">
                                        No class attendance records yet.
                                    </div>
                                ) : (
                                    <ul className="divide-y divide-neutral-line">
                                        {attendances.map((att) => {
                                            const localStarts = toZonedTime(parseISO(att.classOccurrence.startsAt), STUDIO_TZ);
                                            return (
                                                <li key={att.id} className="p-3 flex items-center justify-between gap-4 hover:bg-neutral-bg/30">
                                                    <div className="flex flex-col">
                                                        <span className="font-display text-body-sm font-semibold text-neutral-ink leading-tight">
                                                            {att.classOccurrence.name}
                                                        </span>
                                                        <span className="font-sans text-caption text-neutral-text-3 mt-0.5">
                                                            {format(localStarts, "EEEE, d MMM yyyy · HH:mm")} with {att.classOccurrence.instructor.name}
                                                        </span>
                                                    </div>
                                                    <Badge
                                                        tone={
                                                            att.status === "CHECKED_IN"
                                                                ? "success"
                                                                : att.status === "BOOKED"
                                                                  ? "primary"
                                                                  : att.status === "CANCELLED"
                                                                    ? "neutral"
                                                                    : "error"
                                                        }
                                                        className="text-caption shrink-0"
                                                    >
                                                        {att.status === "CHECKED_IN"
                                                            ? "Attended"
                                                            : att.status === "BOOKED"
                                                              ? parseISO(att.classOccurrence.startsAt) > new Date()
                                                                  ? "Upcoming"
                                                                  : "Not marked"
                                                              : att.status === "CANCELLED"
                                                                ? "Cancelled"
                                                                : "No Show"}
                                                    </Badge>
                                                </li>
                                            );
                                        })}
                                    </ul>
                                )}
                            </div>
                        </div>

                        {/* Danger zone / deletion */}
                        <div className="border-t border-red-100 pt-5 mt-4">
                            <h3 className="font-display text-body font-bold text-error-fg mb-2 flex items-center gap-1.5">
                                <Trash2 className="h-4 w-4" /> Danger Zone
                            </h3>
                            <p className="font-sans text-caption text-neutral-text-3 mb-4 leading-relaxed">
                                Choose whether to reset the customer&apos;s activity so they can start fresh, or completely erase their entire presence and account from the system.
                            </p>
                            <div className="flex flex-col gap-2.5">
                                <Button
                                    type="button"
                                    variant="secondary"
                                    onClick={() => {
                                        setAdminResetModalOpen(true);
                                        setAdminResetConfirmText("");
                                    }}
                                    className="w-full text-caption h-10 rounded-sm font-semibold border-error-border text-error-fg hover:bg-error-bg/5"
                                >
                                    Wipe Activity & Reset as New (Keep Login)
                                </Button>
                                <Button
                                    type="button"
                                    variant="destructive"
                                    onClick={() => {
                                        setAdminDeleteModalOpen(true);
                                        setAdminConfirmText("");
                                    }}
                                    className="w-full text-caption h-10 rounded-sm font-semibold"
                                >
                                    Delete Member Completely (Erase Everything)
                                </Button>
                            </div>
                        </div>
                    </div>
                )}
            </Sheet>

            {/* MANUAL GRANT MODAL */}
            <Modal
                open={grantModalOpen}
                onClose={() => setGrantSheetOpen(false)}
                title="Grant Package Offer Manually"
            >
                {selectedMember && (
                    <form onSubmit={handleGrantSubmit} className="flex flex-col gap-5 max-w-xl font-sans mt-4">
                        <div className="bg-warning-bg/30 border border-warning-border rounded-md p-3.5 flex gap-2.5 items-start text-caption text-warning-fg">
                            <Award className="h-5 w-5 shrink-0 mt-0.5 text-warning-fg" />
                            <div className="flex flex-col">
                                <span className="font-bold">Administrative Override</span>
                                <span className="mt-0.5">
                                    Granting an offer creates a new dated lot and adds its classes to the member&apos;s pooled balance. Use this for physical cash payments at the counter or special loyalty awards.
                                </span>
                            </div>
                        </div>

                        <div className="flex flex-col gap-1">
                            <span className="text-caption font-semibold text-neutral-text-3 uppercase tracking-wider">Target Member</span>
                            <span className="font-display text-body font-bold text-neutral-ink">{selectedMember.displayName}</span>
                        </div>

                        <div className="flex flex-col gap-1.5">
                            <label className="text-caption font-medium text-neutral-text-2">Select Active Offer</label>
                            <select
                                required
                                value={selectedOfferId}
                                onChange={(e) => setSelectedOfferId(e.target.value)}
                                className="w-full h-11 px-3 rounded-sm bg-neutral-card border border-neutral-line text-neutral-text focus-visible:outline-primary-500"
                            >
                                <option value="">-- Choose Package --</option>
                                {packageOffers.map((offer) => (
                                    <option key={offer.id} value={offer.id}>
                                        {offer.name} ({offer.classCount} classes · ฿{offer.priceTHB.toLocaleString()})
                                    </option>
                                ))}
                            </select>
                        </div>

                        <div className="flex gap-3 justify-end border-t border-neutral-line pt-4 mt-2 shrink-0">
                            <Button
                                type="button"
                                variant="ghost"
                                onClick={() => setGrantSheetOpen(false)}
                                disabled={submittingGrant}
                            >
                                Cancel
                            </Button>
                            <Button
                                type="submit"
                                variant="primary"
                                loading={submittingGrant}
                                disabled={submittingGrant}
                            >
                                Grant & Add Classes
                            </Button>
                        </div>
                    </form>
                )}
            </Modal>

            {/* ADMIN ACCESS CONFIRMATION */}
            <Modal
                open={adminChange !== null}
                onClose={() => {
                    if (!savingAdmin) setAdminChange(null);
                }}
                title={adminChange?.isAdmin ? "Make this person an admin?" : "Remove admin access?"}
            >
                {adminChange && (
                    <div className="flex flex-col gap-4 font-sans">
                        <div>
                            <p className="font-display text-body font-bold text-neutral-ink">{adminChange.member.displayName}</p>
                            <p className="text-caption text-neutral-text-3">
                                {adminChange.member.phone} · {adminChange.member.email}
                            </p>
                        </div>
                        <p className="text-body-sm text-neutral-text-2">
                            {adminChange.isAdmin
                                ? "They'll see the names of everyone booked, mark who came, and give classes back. They'll also get a LINE message after each class."
                                : "They'll stop getting attendance messages and won't be able to open the attendance page."}
                        </p>
                        <div className="flex justify-end gap-3 border-t border-neutral-line pt-4">
                            <Button type="button" variant="ghost" disabled={savingAdmin} onClick={() => setAdminChange(null)}>
                                Cancel
                            </Button>
                            <Button
                                type="button"
                                variant={adminChange.isAdmin ? "primary" : "destructive"}
                                loading={savingAdmin}
                                onClick={() => void handleConfirmAdminChange()}
                            >
                                {adminChange.isAdmin ? "Make admin" : "Remove access"}
                            </Button>
                        </div>
                    </div>
                )}
            </Modal>

            {/* DELETE CONFIRMATION MODAL */}
            <Modal
                open={adminDeleteModalOpen}
                onClose={() => setAdminDeleteModalOpen(false)}
                title="Delete Member Permanently"
            >
                {selectedMember && (
                    <form
                        onSubmit={(e) => {
                            e.preventDefault();
                            handleDeleteMember();
                        }}
                        className="flex flex-col gap-4 max-w-md font-sans mt-4"
                    >
                        <div className="bg-error-bg/20 border border-error-border rounded-md p-3.5 flex gap-2.5 items-start text-caption text-error-fg">
                            <Trash2 className="h-5 w-5 shrink-0 mt-0.5" />
                            <div className="flex flex-col">
                                <span className="font-bold">This action cannot be undone</span>
                                <span className="mt-0.5">
                                    All data associated with {selectedMember.displayName} will be permanently erased from the system, including class history, packages, milestones, and payment records.
                                </span>
                            </div>
                        </div>

                        <div className="flex flex-col gap-1.5">
                            <label className="text-caption font-medium text-neutral-text-2">
                                Type <span className="font-bold">DELETE</span> to confirm
                            </label>
                            <Input
                                type="text"
                                value={adminConfirmText}
                                onChange={(e) => setAdminConfirmText(e.target.value)}
                                placeholder="DELETE"
                                className="font-mono"
                            />
                        </div>

                        <div className="flex gap-3 justify-end border-t border-neutral-line pt-4 mt-2 shrink-0">
                            <Button
                                type="button"
                                variant="ghost"
                                onClick={() => setAdminDeleteModalOpen(false)}
                                disabled={isDeletingMember}
                            >
                                Cancel
                            </Button>
                            <Button
                                type="submit"
                                variant="destructive"
                                loading={isDeletingMember}
                                disabled={isDeletingMember || adminConfirmText.trim().toUpperCase() !== "DELETE"}
                            >
                                Delete Permanently
                            </Button>
                        </div>
                    </form>
                )}
            </Modal>

            {/* RESET CONFIRMATION MODAL */}
            <Modal
                open={adminResetModalOpen}
                onClose={() => setAdminResetModalOpen(false)}
                title="Reset Member Activity"
            >
                {selectedMember && (
                    <form
                        onSubmit={(e) => {
                            e.preventDefault();
                            handleResetMember();
                        }}
                        className="flex flex-col gap-4 max-w-md font-sans mt-4"
                    >
                        <div className="bg-warning-bg/20 border border-warning-border rounded-md p-3.5 flex gap-2.5 items-start text-caption text-warning-fg">
                            <Clock className="h-5 w-5 shrink-0 mt-0.5" />
                            <div className="flex flex-col">
                                <span className="font-bold">Reset to brand new member</span>
                                <span className="mt-0.5">
                                    {selectedMember.displayName}&apos;s class history, packages, milestones, and payment slips will be wiped. Their profile will be reset to CAT level with zero classes attended. Their login will remain active.
                                </span>
                            </div>
                        </div>

                        <div className="flex flex-col gap-1.5">
                            <label className="text-caption font-medium text-neutral-text-2">
                                Type <span className="font-bold">WIPE</span> to confirm
                            </label>
                            <Input
                                type="text"
                                value={adminResetConfirmText}
                                onChange={(e) => setAdminResetConfirmText(e.target.value)}
                                placeholder="WIPE"
                                className="font-mono"
                            />
                        </div>

                        <div className="flex gap-3 justify-end border-t border-neutral-line pt-4 mt-2 shrink-0">
                            <Button
                                type="button"
                                variant="ghost"
                                onClick={() => setAdminResetModalOpen(false)}
                                disabled={isResettingMember}
                            >
                                Cancel
                            </Button>
                            <Button
                                type="submit"
                                variant="secondary"
                                loading={isResettingMember}
                                disabled={isResettingMember || adminResetConfirmText.trim().toUpperCase() !== "WIPE"}
                            >
                                Reset Activity
                            </Button>
                        </div>
                    </form>
                )}
            </Modal>

            {/* BULK GRANT MODAL */}
            <Modal
                open={bulkGrantModalOpen}
                onClose={() => setBulkGrantModalOpen(false)}
                title="Grant Package to Multiple Members"
            >
                <form onSubmit={handleBulkGrant} className="flex flex-col gap-5 max-w-xl font-sans mt-4">
                    <div className="bg-primary-bg/30 border border-primary-border rounded-md p-3.5 flex gap-2.5 items-start text-caption text-primary-fg">
                        <Award className="h-5 w-5 shrink-0 mt-0.5 text-primary-fg" />
                        <div className="flex flex-col">
                            <span className="font-bold">Bulk Grant Package</span>
                            <span className="mt-0.5">
                                Grant the same offer to {selectedMemberIds.size} selected members. Each member receives a new dated lot whose classes are added to their pooled balance.
                            </span>
                        </div>
                    </div>

                    <div className="flex flex-col gap-1">
                        <span className="text-caption font-semibold text-neutral-text-3 uppercase tracking-wider">Selected Members</span>
                        <span className="font-display text-body font-bold text-neutral-ink">{selectedMemberIds.size} members</span>
                    </div>

                    <div className="flex flex-col gap-1.5">
                        <label className="text-caption font-medium text-neutral-text-2">Select Package Offer</label>
                        <select
                            required
                            value={bulkGrantOfferId}
                            onChange={(e) => setBulkGrantOfferId(e.target.value)}
                            className="w-full h-11 px-3 rounded-sm bg-neutral-card border border-neutral-line text-neutral-text focus-visible:outline-primary-500"
                        >
                            <option value="">-- Choose Package --</option>
                            {packageOffers.map((offer) => (
                                <option key={offer.id} value={offer.id}>
                                    {offer.name} ({offer.classCount} classes · ฿{offer.priceTHB.toLocaleString()})
                                </option>
                            ))}
                        </select>
                    </div>

                    <div className="flex gap-3 justify-end border-t border-neutral-line pt-4 mt-2 shrink-0">
                        <Button
                            type="button"
                            variant="ghost"
                            onClick={() => setBulkGrantModalOpen(false)}
                            disabled={isSubmittingBulkGrant}
                        >
                            Cancel
                        </Button>
                        <Button
                            type="submit"
                            variant="primary"
                            loading={isSubmittingBulkGrant}
                            disabled={isSubmittingBulkGrant || !bulkGrantOfferId}
                        >
                            Grant to {selectedMemberIds.size} Members
                        </Button>
                    </div>
                </form>
            </Modal>
        </div>
    );
}
