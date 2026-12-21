interface Item {
  name: string;
  price: number;
  qty: number;
}

export function lineTotal(item: Item): number {
  if (item.qty < 0) throw new RangeError(`Negative quantity for ${item.name}`);
  return item.price * item.qty;
}

export function cartTotal(items: Item[]): number {
  return items.reduce((sum, item) => sum + lineTotal(item), 0);
}

export function checkout(items: Item[]) {
  const total = cartTotal(items);
  return { total, currency: "EUR" };
}

checkout([
  { name: "Tea", price: 4, qty: 2 },
  { name: "Cups", price: 9, qty: -1 },
]);
