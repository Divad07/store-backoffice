import {
  BarChart3,
  FileText,
  LayoutDashboard,
  LifeBuoy,
  Megaphone,
  Package,
  Settings,
  ShoppingBag,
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
  key: ModuleKey;
  label: string;
  href: string;
  icon: LucideIcon;
  /** What this module will do, shown until the module is built. */
  summary: string;
  phase: string;
  /** Screens listed under this one in the sidebar. They need the same access. */
  children?: { label: string; href: string }[];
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
      ] },
    ],
  },
  {
    label: "CRM",
    items: [
      { key: "customers", label: "Customers", href: "/customers", icon: Users, summary: "Customer profiles with order history, lifetime value, addresses, tags, internal notes, and GDPR export and delete.", phase: "MVP" },
      { key: "support", label: "Support", href: "/support", icon: LifeBuoy, summary: "Notes on customers and orders first; a ticket inbox with canned replies and returns (RMA) follows.", phase: "MVP: notes, inbox in phase 2" },
      { key: "marketing", label: "Marketing", href: "/marketing", icon: Megaphone, summary: "Emails to customers about their orders; affiliates, campaigns and discount codes follow.", phase: "MVP", children: [
        { label: "Overview", href: "/marketing" },
        { label: "Email templates", href: "/marketing/templates" },
        { label: "Email log", href: "/marketing/emails" },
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
      ] },
    ],
  },
  {
    label: "System",
    items: [
      { key: "reports", label: "Reports", href: "/reports", icon: BarChart3, summary: "Sales by day and product first; customer cohorts and channel reports follow, all exportable to CSV.", phase: "MVP: basic sales" },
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

export function canView(permissions: Permissions | undefined, key: ModuleKey) {
  const a = permissions?.[key] ?? "none";
  return a === "view" || a === "edit";
}
