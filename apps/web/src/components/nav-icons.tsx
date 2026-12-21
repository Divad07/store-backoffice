import type { SVGProps } from "react";

/**
 * The sidebar's module icons, drawn as in the AST admin redesign: 24 px grid, 1.8 stroke, round caps
 * and joins. Discounts, Payments, Shipping and the sales channels aren't in the design and are drawn to match.
 */
export type NavIcon = (props: SVGProps<SVGSVGElement>) => React.JSX.Element;

const icon = (paths: React.ReactNode): NavIcon =>
  function Icon({ strokeWidth = 1.8, ...props }) {
    return (
      <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" {...props}>
        {paths}
      </svg>
    );
  };

export const HomeIcon = icon(<><path d="M4 11l8-6.5 8 6.5" /><path d="M6 9.5V20h12V9.5" /></>);
export const OrdersIcon = icon(<><path d="M5 4h14v16H5z" /><path d="M9 9h6M9 13h6M9 17h3" /></>);
export const ProductsIcon = icon(<><path d="M3 12V3.5h8.5L21 13l-8 8z" /><circle cx="7.5" cy="7.5" r="1.5" /></>);
export const CustomersIcon = icon(<><circle cx="12" cy="8" r="4" /><path d="M4 20c1-4 4.2-6 8-6s7 2 8 6" /></>);
export const SupportIcon = icon(<path d="M4 5h16v11H9l-5 4z" />);
export const MarketingIcon = icon(<><path d="M3 10.5v3a1 1 0 0 0 1 1h2l6 4.5V5L6 9.5H4a1 1 0 0 0-1 1z" /><path d="M16 8.5a5 5 0 0 1 0 7" /></>);
export const ContentIcon = icon(<><path d="M6 3h8l5 5v13H6z" /><path d="M14 3v5h5" /></>);
export const ReportsIcon = icon(<path d="M4 20V10M10 20V4M16 20v-7M21 20H3" />);
export const SettingsIcon = icon(<><circle cx="12" cy="12" r="3" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1" /></>);
export const OnlineStoreIcon = icon(<><path d="M4 10v10h16V10" /><path d="M5 4h14l2 5a3 3 0 0 1-6 0 3 3 0 0 1-6 0 3 3 0 0 1-6 0z" /><path d="M10 20v-5h4v5" /></>);
export const InstagramIcon = icon(<><rect x="4" y="4" width="16" height="16" rx="4.5" /><circle cx="12" cy="12" r="3.5" /><path d="M16.5 7.5h.01" /></>);
export const DiscountsIcon = icon(<><path d="M3 6h18v4a2 2 0 0 0 0 4v4H3v-4a2 2 0 0 0 0-4z" /><path d="M9.5 14.5l5-5" /><circle cx="9.5" cy="9.5" r=".5" /><circle cx="14.5" cy="14.5" r=".5" /></>);
export const PaymentsIcon = icon(<><path d="M3 6h18v12H3z" /><path d="M3 10h18M7 15h3" /></>);
export const ShippingIcon = icon(<><path d="M3 6h11v10H3zM14 9h4l3 3.5V16h-7" /><circle cx="7" cy="17.5" r="1.5" /><circle cx="17.5" cy="17.5" r="1.5" /></>);
