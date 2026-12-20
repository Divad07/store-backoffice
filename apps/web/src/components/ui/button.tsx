import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { Loader2 } from "lucide-react";
import * as React from "react";
import { cn } from "@/lib/utils";

/**
 * Height 32, padding 0 12, label 13/600. One primary per page, placed last.
 * Hover and pressed darken; disabled keeps the shape but loses the shadow.
 */
const buttonVariants = cva(
  "inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-control font-[600] transition-[background-color,box-shadow] focus-visible:shadow-focus focus-visible:outline-none disabled:pointer-events-none disabled:shadow-none [&_svg]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        primary: "bg-ink text-white shadow-primary hover:bg-topbar active:bg-topbar active:shadow-pressed disabled:bg-line disabled:text-faint",
        secondary: "bg-surface text-ink shadow-control hover:bg-sunken active:bg-canvas active:shadow-[inset_0_1px_1px_rgb(0_0_0/0.15)] disabled:text-faint disabled:shadow-[0_0_0_1px_var(--color-line)]",
        ghost: "text-ink hover:bg-black/5 active:bg-black/10 disabled:text-faint",
        /** A link-looking action, such as Edit on a card. */
        plain: "h-auto min-h-0 px-1 font-medium text-primary hover:text-primary-strong hover:underline disabled:text-faint",
        danger: "bg-surface text-danger shadow-control hover:bg-danger-tint disabled:text-faint",
        /** Only for the button that does it, inside a confirmation. */
        "danger-solid": "bg-danger-solid text-white shadow-[inset_0_-1px_0_var(--critical-strong)] hover:bg-[color-mix(in_oklab,var(--critical),black_12%)] disabled:bg-line disabled:text-faint",
        /** On the dark top bar and save bar. */
        inverse: "bg-ink text-white hover:bg-[#4a4a4a]",
        "inverse-primary": "bg-surface text-ink hover:bg-line",
      },
      size: {
        sm: "h-7 px-2.5 text-sm",
        md: "h-8 px-3 text-sm",
        lg: "h-9 px-3.5 text-sm",
        icon: "size-8",
      },
    },
    compoundVariants: [{ variant: "plain", className: "h-auto px-1" }],
    defaultVariants: { variant: "primary", size: "md" },
  },
);

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
  asChild?: boolean;
  loading?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild, loading, children, disabled, ...props }, ref) => {
    const Comp = asChild ? Slot : "button";
    return (
      <Comp ref={ref} data-variant={variant ?? "primary"} className={cn(buttonVariants({ variant, size }), className)} disabled={disabled || loading} aria-busy={loading || undefined} {...props}>
        {asChild ? (
          children
        ) : (
          <>
            {loading && <Loader2 className="animate-spin" aria-hidden />}
            {children}
          </>
        )}
      </Comp>
    );
  },
);
Button.displayName = "Button";
