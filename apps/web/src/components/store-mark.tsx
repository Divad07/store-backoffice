export function StoreMark({ className = "" }: { className?: string }) {
  return (
    <span className={`grid size-8 place-items-center rounded-[7px] bg-shelf ${className}`} aria-hidden>
      <svg viewBox="0 0 20 20" className="size-[18px]" fill="none" stroke="white" strokeWidth="1.8" strokeLinecap="round">
        <path d="M3 7.5h14M3 12.5h14M5.5 7.5v-3M10 7.5v-3M14.5 7.5v-3M7 12.5v-5M13 12.5v-5M4 16.5h12" />
      </svg>
    </span>
  );
}

