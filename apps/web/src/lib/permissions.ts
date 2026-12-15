import {
  BarChart3,
  CreditCard,
  FileText,
  LayoutDashboard,
  LifeBuoy,
  Megaphone,
  Package,
  Settings,
  ShoppingBag,
  TicketPercent,
  Truck,
  Users,
  type LucideIcon,
} from "lucide-react";

// Keep in sync with apps/api/src/common/permissions.ts
/** A role id: built-in (OWNER, STORE_MANAGER, …) or a custom role created in Settings. Names come from the API. */
export type StaffRole = string;
export type Access = "none" | "view" | "edit";
export type ModuleKey = "dashboard" | "catalog" | "content" | "orders" | "customers" | "marketing" | "support" | "reports" | "settings";
export type Permissions = Record<ModuleKey, Access>;

export interface NavItem {
  /** The module whose access this item needs. Planned items share the key of an existing module. */
  key: ModuleKey;
  label: string;
  href: string;
  icon: LucideIcon;
  /** What this module will do, shown until the module is built. */
  summary?: string;
  phase?: string;
  /** A single screen with its own place in the menu that isn't built yet: what it will do. */
  planned?: string;
  /** Screens listed under this one in the sidebar. They need the same access. */
  children?: NavChild[];
}

export interface NavChild {
  label: string;
  href: string;
  /** Not built yet: what the screen will do. Remove it once the screen works. */
  planned?: string;
}

/** The nine modules from the plan, grouped the way staff think about them. */
export const NAV_GROUPS: { label: string; items: NavItem[] }[] = [
  {
    label: "Overview",
    items: [
      { key: "dashboard", label: "Dashboard", href: "/", icon: LayoutDashboard, summary: "", phase: "MVP" },
    ],
  },
  {
    label: "E-commerce",
    items: [
      { key: "orders", label: "Orders", href: "/orders", icon: ShoppingBag, summary: "Order list and detail, status changes, refunds, shipping labels, invoices and notes on the order.", phase: "MVP" },
      { key: "catalog", label: "Catalog", href: "/catalog", icon: Package, summary: "Products, variants, prices, stock, categories, collections, images, SEO fields and CSV import and export.", phase: "MVP", children: [
        { label: "Products", href: "/catalog" },
        { label: "Categories", href: "/catalog/categories" },
        { label: "Inventory", href: "/catalog/inventory", planned: "Stock of every variant in one list, with low-stock warnings, adjustments and a history of changes. Until then, stock is edited on the product." },
      ] },
      { key: "marketing", label: "Discounts", href: "/discounts", icon: TicketPercent, planned: "Discount codes with an amount, limits and an end date. Until then, staff can enter a discount amount on an order." },
      { key: "orders", label: "Payments", href: "/payments", icon: CreditCard, planned: "Payments and refunds across all orders in one list. Until then, each order shows its own." },
      { key: "orders", label: "Shipping", href: "/shipping", icon: Truck, planned: "Shipments, carriers, tracking numbers and labels across all orders. Until then, orders are marked as shipped one by one." },
    ],
  },
  {
    label: "CRM",
    items: [
      { key: "customers", label: "Customers", href: "/customers", icon: Users, summary: "Customer profiles with order history, lifetime value, addresses, tags, internal notes, and GDPR export and delete.", phase: "MVP", children: [
        { label: "All customers", href: "/customers" },
        { label: "Leads", href: "/customers/leads", planned: "People who may become customers, with their status, source, assigned staff member and follow-up date." },
        { label: "Contacts", href: "/customers/contacts", planned: "People you deal with who aren't customers themselves, such as a buyer at a company." },
        { label: "Companies", href: "/customers/companies", planned: "Businesses, with the contacts and customers that belong to them." },
        { label: "Sales pipeline", href: "/customers/pipeline", planned: "Deals by stage, with their value, assigned staff member and expected closing date." },
        { label: "Activities", href: "/customers/activities", planned: "Calls, meetings and follow-ups with customers and leads, in one timeline." },
      ] },
      { key: "support", label: "Support", href: "/support", icon: LifeBuoy, summary: "Notes on customers and orders first; a ticket inbox with canned replies and returns (RMA) follows.", phase: "MVP: notes, inbox in phase 2" },
      { key: "marketing", label: "Marketing", href: "/marketing", icon: Megaphone, summary: "Emails to customers about their orders; affiliates, campaigns and discount codes follow.", phase: "MVP", children: [
        { label: "Overview", href: "/marketing" },
        { label: "Email templates", href: "/marketing/templates" },
        { label: "Email log", href: "/marketing/emails" },
        { label: "Campaigns", href: "/marketing/campaigns", planned: "Emails to a chosen group of customers who agreed to receive them, sent now or scheduled." },
        { label: "Promotions", href: "/marketing/promotions", planned: "Offers that apply by themselves for a set time, such as a seasonal sale." },
      ] },
    ],
  },
  {
    label: "CMS",
    items: [
      { key: "content", label: "Content", href: "/content", icon: FileText, summary: "Pages, homepage banners, blog posts and a media library; menus follow.", phase: "MVP", children: [
        { label: "Pages and banners", href: "/content" },
        { label: "Blog posts", href: "/content/posts" },
        { label: "Media library", href: "/content/media" },
        { label: "Navigation menus", href: "/content/menus", planned: "The links in the header and footer of the store's website, and their order." },
        { label: "Website settings", href: "/content/website", planned: "The website's logo, default SEO texts and social links. The store's name and contact details are in Settings." },
      ] },
    ],
  },
  {
    label: "System",
    items: [
      { key: "reports", label: "Reports", href: "/reports", icon: BarChart3, summary: "Sales by day and product first; customer cohorts and channel reports follow, all exportable to CSV.", phase: "MVP: basic sales", children: [
        { label: "Sales reports", href: "/reports", planned: "Sales by day and product, exportable to CSV." },
        { label: "Business analytics", href: "/reports/analytics", planned: "Trends over longer periods: sales, returning customers and best-selling products." },
      ] },
      { key: "settings", label: "Settings", href: "/settings", icon: Settings, summary: "", phase: "MVP", children: [
        { label: "Store details", href: "/settings/store" },
        { label: "Staff", href: "/settings/staff" },
        { label: "Roles and permissions", href: "/settings/roles" },
        { label: "Audit log", href: "/settings/audit-log" },
      ] },
    ],
  },
];

export const ALL_NAV = NAV_GROUPS.flatMap((g) => g.items);

/** The module itself, not a planned screen that shares its access. */
export const moduleItem = (key: ModuleKey) => ALL_NAV.find((n) => n.key === key && !n.planned)!;

export function canView(permissions: Permissions | undefined, key: ModuleKey) {
  const a = permissions?.[key] ?? "none";
  return a === "view" || a === "edit";
}
