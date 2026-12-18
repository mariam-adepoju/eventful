// Percentage with one decimal.
export const percent = (part: number, whole: number): number =>
  whole <= 0 ? 0 : Math.round((part / whole) * 1000) / 10;

export interface PaymentsByStatus {
  PENDING: { count: number; amount: number };
  PAID: { count: number; amount: number };
  FAILED: { count: number; amount: number };
  EXPIRED: { count: number; amount: number };
  REFUND_REQUIRED: { count: number; amount: number };
}

// Turns grouped rows into the payment summary the API returns. Amounts are kobo.
export function summarisePayments(
  rows: { status: keyof PaymentsByStatus; count: number; amount: number }[],
) {
  const by: PaymentsByStatus = {
    PENDING: { count: 0, amount: 0 },
    PAID: { count: 0, amount: 0 },
    FAILED: { count: 0, amount: 0 },
    EXPIRED: { count: 0, amount: 0 },
    REFUND_REQUIRED: { count: 0, amount: 0 },
  };
  for (const r of rows) by[r.status] = { count: r.count, amount: r.amount };
  return {
    currency: 'NGN',
    paidPurchases: by.PAID.count,
    revenue: by.PAID.amount,
    pendingHolds: by.PENDING.count,
    refundRequired: by.REFUND_REQUIRED,
  };
}
