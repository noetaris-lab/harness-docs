const COUPONS: Record<string, number> = {
  WELCOME10: 0.1,
  VIP20: 0.2,
};

export function applyDiscount(amount: number, coupon?: string): number {
  const rate = coupon ? (COUPONS[coupon] ?? 0) : 0;
  return amount * (1 - rate);
}
