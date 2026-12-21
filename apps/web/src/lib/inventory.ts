export type StockReason =
  | "opening" | "order_placed" | "order_cancelled" | "order_returned" | "order_changed" | "imported"
  | "received" | "damaged" | "lost" | "counted" | "other" | "removed";

export const REASONS: Record<StockReason, string> = {
  opening: "Starting stock",
  order_placed: "Order placed",
  order_cancelled: "Order cancelled",
  order_returned: "Order returned",
  order_changed: "Order edited",
  imported: "Imported from a spreadsheet",
  received: "Received",
  damaged: "Damaged",
  lost: "Lost",
  counted: "Counted",
  other: "Other",
  removed: "Deleted",
};

export interface InventoryItem {
  id: string;
  productId: string;
  title: string;
  status: "draft" | "live";
  imageId: string | null;
  optionValues: string[];
  sku: string;
  available: number;
  /** In orders that haven't left yet: no longer available, but still on the shelf. */
  toShip: number;
  onShelf: number;
  low: boolean;
  /** Null = the store's usual level. */
  lowStockAt: number | null;
  usualLowStockAt: number;
  lastChange: { reason: StockReason; change: number; createdAt: string } | null;
}

export interface StockMovement {
  id: number;
  reason: StockReason;
  change: number;
  before: number;
  after: number;
  note: string | null;
  order: { id: string; number: number } | null;
  by: string | null;
  createdAt: string;
}

export const signed = (n: number) => (n > 0 ? `+${n.toLocaleString("en")}` : n < 0 ? `−${Math.abs(n).toLocaleString("en")}` : "0");
