/** Shipping rates and carriers, from Settings → Shipping and delivery. */

export interface ShippingRate {
  id: string;
  name: string;
  /** In the store's currency, e.g. "150.00". */
  price: string;
  /** Free when the products cost at least this much. Null = never free. */
  freeOver: string | null;
}

/** What a new order and the "Mark as fulfilled" dialog offer: GET /shipping/options. */
export interface ShippingOptions {
  rates: ShippingRate[];
  carriers: string[];
}

/** The settings screen's copy: GET and PUT /shipping. */
export interface ShippingSettings extends ShippingOptions {
  currency: string;
  /** Null until someone saves them the first time. */
  updatedAt: string | null;
}

/** True when the rate costs nothing for products worth `subtotal`, before any discount. */
export const isFree = (rate: ShippingRate, subtotal: number) => rate.freeOver !== null && subtotal >= Number(rate.freeOver);

/** The shipping cost a rate gives an order whose products cost `subtotal`, as the order form writes it. */
export const costOf = (rate: ShippingRate, subtotal: number) => (isFree(rate, subtotal) ? "0" : rate.price);
