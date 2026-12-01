import { Card } from "@/components/ui/Card";
import Image from "next/image";

export interface PaymentQrCardProps {
  /** Formatted amount to pay, e.g. "฿850". */
  amountLabel: string;
}

/**
 * The studio's PromptPay QR (public/payment.JPG). It is a static QR with no
 * amount in it, so the member types the amount in their banking app.
 */
export function PaymentQrCard({ amountLabel }: PaymentQrCardProps) {
  return (
    <Card elevation="sm" className="flex flex-col items-center gap-3">
      <Image
        src="/payment.JPG"
        alt="Studio PromptPay QR code"
        width={208}
        height={208}
        className="rounded-md"
        unoptimized
      />
      <div className="flex flex-col items-center gap-1 text-center">
        <p className="font-display text-h3 font-medium text-neutral-ink">
          Scan to pay {amountLabel}
        </p>
        <p className="font-sans text-caption text-neutral-text-2">
          PromptPay · enter {amountLabel} in your banking app
        </p>
      </div>
    </Card>
  );
}
