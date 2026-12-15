"use client";

import { X } from "lucide-react";
import * as React from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/utils";
import { Button } from "./button";

const SIZES = { sm: "w-[min(440px,calc(100vw-32px))]", md: "w-[min(600px,calc(100vw-32px))]", lg: "w-[min(920px,calc(100vw-32px))]" };

/**
 * The browser's own modal: it keeps the focus inside, closes with Escape and gives the focus back.
 * Rendered outside the page, so a form in it never sits inside another form.
 * `side` makes it a drawer over the right edge, for editing a record you are looking at.
 */
export function Dialog({ title, description, onClose, size = "sm", side, children, footer }: {
  title: string;
  description?: React.ReactNode;
  /** Asked for with Escape, the cross or a click outside. The owner decides whether it closes. */
  onClose: () => void;
  size?: keyof typeof SIZES;
  side?: boolean;
  children?: React.ReactNode;
  footer?: React.ReactNode;
}) {
  const ref = React.useRef<HTMLDialogElement>(null);
  const id = React.useId();

  React.useEffect(() => {
    const el = ref.current;
    const before = document.activeElement as HTMLElement | null;
    el?.showModal();
    // Otherwise the browser picks the cross. Mark what should have the focus, or the first field gets it.
    (el?.querySelector<HTMLElement>("[data-autofocus]") ?? el?.querySelector<HTMLElement>("input:not([type=hidden]):not([hidden]), select, textarea"))?.focus();
    document.documentElement.style.overflow = "hidden";
    return () => {
      el?.close();
      // Still open when another dialog is underneath.
      if (!document.querySelector("dialog[open]")) document.documentElement.style.overflow = "";
      before?.focus?.({ preventScroll: true });
    };
  }, []);

  return createPortal(
    <dialog
      ref={ref}
      aria-labelledby={id}
      onCancel={(e) => { e.preventDefault(); if (e.target === e.currentTarget) onClose(); }}
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
      // React events travel through portals: without this, a submit in here reaches the form around the opener.
      onSubmit={(e) => e.stopPropagation()}
      className={cn(
        "flex-col overflow-hidden border border-line bg-surface p-0 text-ink shadow-overlay backdrop:bg-ink/35 open:flex",
        side ? "mb-0 ml-auto mr-0 mt-0 h-dvh max-h-none w-[min(560px,100vw)] max-w-none border-y-0 border-r-0" : cn("m-auto max-h-[calc(100dvh-48px)] rounded-panel", SIZES[size]),
      )}
    >
      <header className="flex items-start justify-between gap-4 border-b border-line-soft px-5 py-3.5">
        <div className="min-w-0">
          <h2 id={id} className="text-section">{title}</h2>
          {description && <p className="mt-0.5 text-note text-muted">{description}</p>}
        </div>
        <Button type="button" variant="ghost" size="icon" className="-mr-2" onClick={onClose} aria-label="Close"><X aria-hidden /></Button>
      </header>
      {children && <div className="min-h-0 flex-1 overflow-y-auto p-5">{children}</div>}
      {footer && <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-line-soft bg-canvas px-5 py-3">{footer}</footer>}
    </dialog>,
    document.body,
  );
}
