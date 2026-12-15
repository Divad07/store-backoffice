/** The back office's own mark. The store's name always stands beside it. */
export function StoreMark() {
  return (
    <span className="grid size-7 shrink-0 place-items-center rounded-control bg-ink" aria-hidden>
      <svg viewBox="0 0 20 20" className="size-4" fill="none" stroke="white" strokeWidth="2" strokeLinecap="round">
        <path d="M3 7.5h14M3 12.5h14M5.5 7.5v-3M10 7.5v-3M14.5 7.5v-3M7 12.5v-5M13 12.5v-5M4 16.5h12" />
      </svg>
    </span>
  );
}
