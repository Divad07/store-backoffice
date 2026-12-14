import { Controller, Get } from "@nestjs/common";
import { RequirePermission } from "../auth/auth.guard.js";
import { getStoreSettings } from "../store/store-settings.js";

/**
 * Dashboard summary.
 * Orders, catalog and support are built in later phases, so this returns
 * clearly-flagged SAMPLE data to design the screen against. Replace each block
 * with real queries as those modules land.
 */
@Controller("dashboard")
export class DashboardController {
  @Get("summary")
  @RequirePermission("dashboard", "view")
  async summary() {
    const { currency } = await getStoreSettings();
    const today = new Date();
    const days = Array.from({ length: 14 }, (_, i) => {
      const d = new Date(today);
      d.setDate(today.getDate() - (13 - i));
      // Deterministic pseudo-random curve so the chart is stable between reloads.
      const base = 1800 + Math.round(Math.sin(i / 2) * 420 + i * 55);
      return { date: d.toISOString().slice(0, 10), revenue: base, orders: Math.round(base / 64) };
    });
    const todayRow = days[days.length - 1]!;
    const yesterday = days[days.length - 2]!;

    return {
      sample: true,
      currency,
      kpis: {
        ordersToday: todayRow.orders,
        ordersYesterday: yesterday.orders,
        revenueToday: todayRow.revenue,
        revenueYesterday: yesterday.revenue,
        averageOrderValue: Math.round(todayRow.revenue / todayRow.orders),
        openTickets: 7,
        lowStockCount: 5,
      },
      salesByDay: days,
      recentOrders: [
        { number: "#10482", customer: "Maria Santos", total: 129.5, status: "Paid", fulfilment: "Unfulfilled", placedAt: minutesAgo(12) },
        { number: "#10481", customer: "James Carter", total: 64.0, status: "Paid", fulfilment: "Shipped", placedAt: minutesAgo(48) },
        { number: "#10480", customer: "Aiko Tanaka", total: 212.75, status: "Pending", fulfilment: "Unfulfilled", placedAt: minutesAgo(95) },
        { number: "#10479", customer: "Lucas Moreau", total: 38.9, status: "Refunded", fulfilment: "Returned", placedAt: minutesAgo(180) },
        { number: "#10478", customer: "Priya Nair", total: 89.0, status: "Paid", fulfilment: "Shipped", placedAt: minutesAgo(260) },
      ],
      lowStock: [
        { sku: "TS-BLK-M", product: "Classic tee, Black / M", stock: 2 },
        { sku: "HD-GRY-L", product: "Zip hoodie, Grey / L", stock: 3 },
        { sku: "CP-NVY", product: "Canvas cap, Navy", stock: 1 },
        { sku: "TB-NAT", product: "Tote bag, Natural", stock: 4 },
        { sku: "SK-WHT-42", product: "Court sneaker, White / 42", stock: 2 },
      ],
      openTickets: [
        { id: "T-311", subject: "Where is my order #10471?", customer: "Ben Ortiz", age: "2h" },
        { id: "T-310", subject: "Wrong size received", customer: "Hana Kim", age: "5h" },
        { id: "T-308", subject: "Discount code not applied", customer: "Sofia Rossi", age: "1d" },
      ],
    };
  }
}

function minutesAgo(m: number) {
  return new Date(Date.now() - m * 60_000).toISOString();
}
