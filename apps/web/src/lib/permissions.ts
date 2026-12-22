import {
  ContentIcon,
  CustomersIcon,
  HomeIcon,
  InstagramIcon,
  MarketingIcon,
  OnlineStoreIcon,
  OrdersIcon,
  ProductsIcon,
  ReportsIcon,
  SettingsIcon,
  SupportIcon,
  type NavIcon,
} from "@/components/nav-icons";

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
  icon: NavIcon;
  /** What this module will do, shown until the module is built. */
  summary?: string;
  phase?: string;
  /** A single screen with its own place in the menu that isn't built yet: what it will do. */
  planned?: string;
  /** Screens listed under this one in the sidebar. They need the same access. */
  children?: NavChild[];
  /** The module lists its screens itself, so the sidebar shows only the one link. */
  ownMenu?: boolean;
}

export interface NavChild {
  label: string;
  href: string;
  /** Not built yet: what the screen will do. Remove it once the screen works. */
  planned?: string;
  /** Screens that share this one link, as tabs on the page. The first has the same address as the link. */
  tabs?: { label: string; href: string }[];
}

/** The nine modules from the plan, grouped the way staff think about them. */
export const NAV_GROUPS: { label: string; items: NavItem[] }[] = [
  {
    label: "Overview",
    items: [
      { key: "dashboard", label: "Home", href: "/", icon: HomeIcon, summary: "", phase: "MVP" },
    ],
  },
  {
    label: "E-commerce",
    items: [
      { key: "orders", label: "Orders", href: "/orders", icon: OrdersIcon, summary: "Order list and detail, status changes, refunds, shipping labels, invoices and notes on the order.", phase: "MVP" },
      { key: "catalog", label: "Products", href: "/catalog", icon: ProductsIcon, summary: "Products, variants, prices, stock, categories, collections, images, SEO fields and CSV import and export.", phase: "MVP", children: [
        { label: "All products", href: "/catalog" },
        { label: "Categories", href: "/catalog/categories" },
        { label: "Inventory", href: "/catalog/inventory" },
      ] },
    ],
  },
  {
    label: "CRM",
    items: [
      { key: "customers", label: "Customers", href: "/customers", icon: CustomersIcon, summary: "Customer profiles with order history, lifetime value, addresses, tags, internal notes, and GDPR export and delete.", phase: "MVP" },
      { key: "support", label: "Support", href: "/support", icon: SupportIcon, summary: "What customers ask, as tickets that stay open until they are sorted out, with an inbox to reply from, canned replies, and returns (RMA) from request to refund.", phase: "MVP", children: [
        { label: "Inbox", href: "/support/inbox" },
        { label: "All tickets", href: "/support" },
        { label: "Returns", href: "/support/returns" },
        { label: "Canned replies", href: "/support/replies" },
      ] },
    ],
  },
  {
    label: "Marketing",
    items: [
      { key: "marketing", label: "Marketing", href: "/marketing", icon: MarketingIcon, summary: "Discount codes, campaigns, affiliates and emails to customers about their orders.", phase: "MVP", children: [
        { label: "Overview", href: "/marketing" },
        { label: "Discounts", href: "/marketing/discounts" },
        { label: "Campaigns", href: "/marketing/campaigns" },
        { label: "Affiliates", href: "/marketing/affiliates" },
        { label: "Emails", href: "/marketing/templates", tabs: [
          { label: "Email templates", href: "/marketing/templates" },
          { label: "Email log", href: "/marketing/emails" },
        ] },
      ] },
    ],
  },
  {
    label: "CMS",
    items: [
      { key: "content", label: "Content", href: "/content", icon: ContentIcon, summary: "Pages, homepage banners, blog posts and files.", phase: "MVP", children: [
        { label: "Pages and banners", href: "/content" },
        { label: "Blog posts", href: "/content/posts" },
        { label: "Files", href: "/content/media" },
      ] },
    ],
  },
  {
    label: "System",
    items: [
      { key: "reports", label: "Reports", href: "/reports", icon: ReportsIcon, summary: "Sales by day and product, trends by month, customer cohorts and sales channels, all exportable to CSV.", phase: "MVP", children: [
        { label: "Sales reports", href: "/reports" },
        { label: "Business analytics", href: "/reports/analytics" },
        { label: "Customer cohorts", href: "/reports/cohorts" },
        { label: "Sales channels", href: "/reports/channels" },
        { label: "Google Analytics", href: "/reports/google-analytics" },
      ] },
      { key: "settings", label: "Settings", href: "/settings", icon: SettingsIcon, summary: "", phase: "MVP", ownMenu: true, children: [
        { label: "General", href: "/settings" },
        { label: "Plan", href: "/settings/plan" },
        { label: "Billing", href: "/settings/billing" },
        { label: "Users and permissions", href: "/settings/staff" },
        { label: "Roles", href: "/settings/roles" },
        { label: "Payments", href: "/settings/payments" },
        { label: "Checkout", href: "/settings/checkout" },
        { label: "Shipping and delivery", href: "/settings/shipping" },
        { label: "Taxes and duties", href: "/settings/taxes" },
        { label: "Locations", href: "/settings/locations" },
        { label: "Notifications", href: "/settings/notifications" },
        { label: "Domains", href: "/settings/domains" },
        { label: "Languages", href: "/settings/languages" },
        { label: "Policies", href: "/settings/policies" },
        { label: "Audit log", href: "/settings/audit-log" },
      ] },
    ],
  },
];

/** Under their own heading in the sidebar. Each opens the products that channel shows. */
export const CHANNEL_NAV: NavItem[] = [
  { key: "catalog", label: "Online store", href: "/channels/online-store", icon: OnlineStoreIcon },
  { key: "catalog", label: "Instagram", href: "/channels/instagram", icon: InstagramIcon },
];

export const ALL_NAV = [...NAV_GROUPS.flatMap((g) => g.items), ...CHANNEL_NAV];

/** The module itself, not a planned screen that shares its access. */
export const moduleItem = (key: ModuleKey) => ALL_NAV.find((n) => n.key === key && !n.planned)!;

export function canView(permissions: Permissions | undefined, key: ModuleKey) {
  const a = permissions?.[key] ?? "none";
  return a === "view" || a === "edit";
}
