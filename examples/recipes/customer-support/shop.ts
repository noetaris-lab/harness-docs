/** The shop's own system, as the agent sees it. In the recipe it is a fake that keeps orders in memory. */
export interface Shop {
  findOrder(orderId: string): Promise<{ orderId: string; item: string; price: number; status: string } | null>;
  /** Pays the money back. The same `key` never refunds twice. */
  refund(orderId: string, key: string): Promise<void>;
}

export function createFakeShop() {
  const orders = new Map([
    ['A-17', { orderId: 'A-17', item: 'teapot', price: 30, status: 'delivered' }],
    ['B-02', { orderId: 'B-02', item: 'cups', price: 18, status: 'shipped' }],
  ]);
  const refunds = new Map<string, string>();

  const shop: Shop = {
    findOrder: async (orderId) => orders.get(orderId) ?? null,
    refund: async (orderId, key) => {
      if (refunds.has(key)) return;
      const order = orders.get(orderId);
      if (!order) throw new Error(`no order ${orderId}`);
      refunds.set(key, orderId);
      order.status = 'refunded';
    },
  };
  return { shop, refunds: () => [...refunds.values()] };
}
