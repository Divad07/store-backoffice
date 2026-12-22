export interface Section {
  title: string;
  heading: string;
  text: string;
  rows: [label: string, value: string][];
  /** Where the work itself is done. */
  link?: { href: string; label: string };
}

/** By the last part of the address. Once a screen gets settings of its own, give it a page and remove it here, as Payments, Checkout, Domains, Languages, Policies and Billing did. */
export const SECTIONS: Record<string, Section> = {
  plan: {
    title: "Plan",
    heading: "Your plan",
    text: "This back office is your own installation, so there is no subscription to choose or renew.",
    rows: [["Hosting", "Your own server"], ["Subscription", "None"]],
  },
};
