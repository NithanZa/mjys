"use client";

import type { PackageOffer } from "@/lib/api/packages";
import { useMember } from "@/lib/profile/use-member";
import {
  createContext,
  createElement,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

export type PurchaseStatus = "PENDING" | "APPROVED" | "REJECTED" | "EXPIRED" | "EXHAUSTED";

export interface Purchase {
  id: string;
  offerId: string | null;
  offer: PackageOffer | null;
  kind: "PACKAGE" | "SPECIAL_CLASS";
  status: PurchaseStatus;
  classesRemaining: number | null;
  expiresAt: string | null;
  createdAt: string;
  reviewedAt: string | null;
  proofImageUrl: string | null;
  rejectionReason: string | null;
  amountTHB: number;
  className: string | null;
}

export interface NextExpiryView {
  classesRemaining: number;
  expiresAt: Date;
  /** Largest expiry warning stage of the lot (days before expiry); null = no warnings. */
  warnFromDays: number | null;
}

export interface UsePurchasesResult {
  purchases: Purchase[];
  pendingPurchases: Purchase[];
  remainingClasses: number;
  nextExpiry: NextExpiryView | null;
  loading: boolean;
  error: string | null;
  uploadSlip: (file: File) => Promise<string>;
  createPending: (offerId: string, proofImageUrl?: string) => Promise<string>;
  refresh: () => Promise<void>;
}

interface PackageWire {
  id: string;
  packageOfferId: string;
  offer: PackageOffer;
  status: "ACTIVE" | "EXPIRED" | "EXHAUSTED";
  classesRemaining: number;
  expiresAt: string;
  createdAt: string;
  updatedAt: string;
}

interface PendingPurchaseWire {
  id: string;
  packageOfferId: string | null;
  offer: PackageOffer | null;
  kind: "PACKAGE" | "SPECIAL_CLASS";
  status: "PENDING" | "APPROVED" | "REJECTED";
  createdAt: string;
  reviewedAt: string | null;
  proofImageUrl: string | null;
  rejectionReason: string | null;
  amountTHB: number;
  classOccurrence: { name: string } | null;
}

interface PurchasesWire {
  packages: PackageWire[];
  pendingPurchases: PendingPurchaseWire[];
  remainingClasses: number;
  nextExpiry: { classesRemaining: number; expiresAt: string; warnFromDays: number | null } | null;
}

const PurchasesContext = createContext<UsePurchasesResult | null>(null);

function usePurchasesState(): UsePurchasesResult {
  const { member, loading: memberLoading } = useMember();
  const memberId = member?.id ?? null;
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [remainingClasses, setRemainingClasses] = useState(0);
  const [nextExpiry, setNextExpiry] = useState<NextExpiryView | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const loadedMemberId = useRef<string | null>(null);
  const currentMemberId = useRef(memberId);
  const requestId = useRef(0);
  currentMemberId.current = memberId;

  const refresh = useCallback(async () => {
    const activeRequestId = ++requestId.current;
    const requestedMemberId = memberId;
    const isCurrentRequest = () =>
      activeRequestId === requestId.current &&
      requestedMemberId === currentMemberId.current;

    if (!memberId) {
      setPurchases([]);
      setRemainingClasses(0);
      setNextExpiry(null);
      setLoading(true);
      return;
    }
    setLoading(true);
    try {
      const res = await fetch("/api/purchases");
      if (!res.ok) throw new Error("Failed to fetch purchases");
      const data = (await res.json()) as PurchasesWire;
      const packagePurchases: Purchase[] = data.packages.map((pkg) => ({
        id: pkg.id,
        offerId: pkg.packageOfferId,
        offer: pkg.offer as PackageOffer,
        kind: "PACKAGE" as const,
        status: pkg.status === "ACTIVE" ? "APPROVED" : pkg.status,
        classesRemaining: pkg.classesRemaining,
        expiresAt: pkg.expiresAt,
        createdAt: pkg.createdAt,
        reviewedAt: pkg.updatedAt,
        proofImageUrl: null,
        rejectionReason: null,
        amountTHB: pkg.offer.discountPriceTHB ?? pkg.offer.priceTHB,
        className: null,
      }));
      const pendingPurchases: Purchase[] = data.pendingPurchases
        .filter((purchase) => purchase.kind === "SPECIAL_CLASS" || purchase.status !== "APPROVED")
        .map((purchase) => ({
          id: purchase.id,
          offerId: purchase.packageOfferId ?? null,
          offer: purchase.offer as PackageOffer | null,
          kind: purchase.kind as "PACKAGE" | "SPECIAL_CLASS",
          status: purchase.status as PurchaseStatus,
          classesRemaining: null,
          expiresAt: null,
          createdAt: purchase.createdAt,
          reviewedAt: purchase.reviewedAt,
          proofImageUrl: purchase.proofImageUrl ?? null,
          rejectionReason: purchase.rejectionReason ?? null,
          amountTHB: purchase.amountTHB,
          className: purchase.classOccurrence?.name ?? null,
        }));
      const nextPurchases = [...packagePurchases, ...pendingPurchases];
      if (!isCurrentRequest()) return;
      setPurchases(nextPurchases);
      setRemainingClasses(data.remainingClasses ?? 0);
      setNextExpiry(
        data.nextExpiry
          ? {
              classesRemaining: data.nextExpiry.classesRemaining,
              expiresAt: new Date(data.nextExpiry.expiresAt),
              warnFromDays: data.nextExpiry.warnFromDays ?? null,
            }
          : null,
      );
      setError(null);
    } catch (err) {
      if (!isCurrentRequest()) return;
      const message = err instanceof Error ? err.message : "Failed to fetch purchases";
      setError(message);
      setPurchases([]);
      setRemainingClasses(0);
      setNextExpiry(null);
    } finally {
      if (isCurrentRequest()) setLoading(false);
    }
  }, [memberId]);

  useEffect(() => {
    if (!memberId) {
      loadedMemberId.current = null;
      void refresh();
      return;
    }
    if (loadedMemberId.current === memberId) return;
    loadedMemberId.current = memberId;
    void refresh();
  }, [memberId, refresh]);

  const uploadSlip = useCallback(async (file: File): Promise<string> => {
    const form = new FormData();
    form.append("file", file);
    const res = await fetch("/api/upload", {
      method: "POST",
      body: form,
    });
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      throw new Error(body.error || "Failed to upload slip");
    }
    const data = await res.json();
    return data.path as string;
  }, []);

  const createPending = useCallback(async (offerId: string, proofImageUrl?: string): Promise<string> => {
    const res = await fetch("/api/purchases", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ packageOfferId: offerId, proofImageUrl }),
    });
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      throw new Error(body.error || "Failed to create purchase");
    }
    const data = await res.json();
    await refresh();
    return data.pendingPurchase.id as string;
  }, [refresh]);

  const pendingPurchases = useMemo(
    () => purchases.filter((purchase) => purchase.status === "PENDING"),
    [purchases],
  );

  return {
    purchases,
    pendingPurchases,
    remainingClasses,
    nextExpiry,
    loading: memberId ? loading : memberLoading,
    error,
    uploadSlip,
    createPending,
    refresh,
  };
}

export function PurchasesProvider({ children }: { children: ReactNode }) {
  const value = usePurchasesState();
  return createElement(PurchasesContext.Provider, { value }, children);
}

export function usePurchases(): UsePurchasesResult {
  const value = useContext(PurchasesContext);
  if (!value) {
    throw new Error("usePurchases must be used within PurchasesProvider");
  }
  return value;
}
