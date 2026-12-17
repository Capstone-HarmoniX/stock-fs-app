import Image from "next/image";
import { cx } from "@/utils/cx";

const TILE = {
  sm: { className: "size-10 rounded-xl", px: 40 },
  md: { className: "size-14 rounded-2xl", px: 56 },
  lg: { className: "size-28 rounded-3xl", px: 112 },
};

/** The white tile is baked into the image so the black emblem stays visible in dark mode. */
export function BrandMark({ size = "sm", className }: { size?: keyof typeof TILE; className?: string }) {
  const { className: tile, px } = TILE[size];
  return <Image src="/brand/byn-logo.webp" alt="" width={px} height={px} loading="eager" className={cx("shrink-0", tile, className)} />;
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
