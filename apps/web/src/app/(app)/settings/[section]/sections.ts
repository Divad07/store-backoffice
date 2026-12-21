export interface Section {
  title: string;
  heading: string;
  text: string;
  rows: [label: string, value: string][];
  /** Where the work itself is done. */
  link?: { href: string; label: string };
}

/** By the last part of the address. Once a screen gets settings of its own, give it a page and remove it here. */
export const SECTIONS: Record<string, Section> = {
  plan: {
    title: "Plan",
    heading: "Your plan",
    text: "This back office is your own installation, so there is no subscription to choose or renew.",
    rows: [["Hosting", "Your own server"], ["Subscription", "None"]],
  },
  billing: {
    title: "Billing",
    heading: "Charges",
    text: "The back office doesn't charge you. Services you connect to it bill you directly.",
    rows: [["Sending emails", "Resend"], ["Writing with AI", "Google Gemini"]],
  },
  payments: {
    title: "Payments",
    heading: "How you get paid",
    text: "Customers pay you directly, and staff record the payment on the order. Refunds are recorded the same way; no money moves through the back office.",
    rows: [["Suggested methods", "Cash, cash on delivery, bank transfer, card"], ["Online payments", "Not connected"]],
    link: { href: "/orders", label: "Orders" },
  },
  checkout: {
    title: "Checkout",
    heading: "How orders are placed",
    text: "Staff enter orders for customers. There is no online checkout.",
    rows: [["Online checkout", "Not connected"]],
    link: { href: "/orders/new", label: "Create order" },
  },
  shipping: {
    title: "Shipping and delivery",
    heading: "How orders are shipped",
    text: "Staff enter the shipping cost on each order, and the carrier and tracking number when it leaves.",
    rows: [["Shipping cost", "Set per order"], ["Carrier and tracking", "Entered when an order is shipped"]],
    link: { href: "/settings/locations", label: "Locations" },
  },
  domains: {
    title: "Domains",
    heading: "Addresses",
    text: "The address of the back office is set on the server it runs on.",
    rows: [["Online store", "Not connected"]],
  },
  languages: {
    title: "Languages",
    heading: "Languages",
    text: "The back office is in English. The text of customer emails is yours to write, in any language.",
    rows: [["Back office", "English"]],
    link: { href: "/marketing/templates", label: "Email templates" },
  },
  policies: {
    title: "Policies",
    heading: "Store policies",
    text: "Write your refund, privacy, shipping and terms pages under Content, like any other page.",
    rows: [],
    link: { href: "/content", label: "Pages" },
  },
};
