import { cx } from "@/utils/cx";

/** Three stacked cartons: the warehouse's stock, counted in dus. */
export function CartonsGlyph({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
      <rect x="7.75" y="3.5" width="8.5" height="7.75" rx="1.25" />
      <path d="M12 3.5v2.75" />
      <rect x="3" y="12.25" width="8.5" height="7.75" rx="1.25" />
      <path d="M7.25 12.25V15" />
      <rect x="12.5" y="12.25" width="8.5" height="7.75" rx="1.25" />
      <path d="M16.75 12.25V15" />
    </svg>
  );
}

const TILE = {
  sm: "size-9 rounded-xl [&_svg]:size-5",
  md: "size-12 rounded-2xl [&_svg]:size-7",
  lg: "size-14 rounded-2xl [&_svg]:size-8",
};

export function BrandMark({ size = "sm", className }: { size?: keyof typeof TILE; className?: string }) {
  return (
    <span className={cx("flex shrink-0 items-center justify-center bg-accent-600 text-text-white shadow-sm", TILE[size], className)}>
      <CartonsGlyph />
    </span>
  );
}

export function Brand({ size = "sm", className }: { size?: keyof typeof TILE; className?: string }) {
  return (
    <div className={cx("flex min-w-0 items-center gap-3", className)}>
      <BrandMark size={size} />
      <div className="flex min-w-0 flex-col">
        <span className={cx("truncate text-text-primary", size === "sm" ? "text-body-semibold" : "text-headline-semibold")}>BYN Jaya Perkasa</span>
        <span className="truncate text-caption-1-regular text-text-secondary">Grosir minuman</span>
      </div>
    </div>
  );
}
