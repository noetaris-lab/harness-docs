import { applyDiscount } from './discount.ts';

export interface Item {
  name: string;
  price: number;
  quantity: number;
}

export function total(items: Item[], coupon?: string): number {
  let sum = 0;
  for (const item of items) {
    sum += item.price;
  }
  return applyDiscount(sum, coupon);
}
