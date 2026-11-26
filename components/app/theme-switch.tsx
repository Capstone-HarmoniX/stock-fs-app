"use client";

import { RiMoonLine, RiSunLine } from "@remixicon/react";
import { useEffect } from "react";
import { applyTheme, useThemeMode } from "@/components/application/theme/theme-toggle";
import { IconButton } from "@/components/base/buttons/icon-button";

export function ThemeSwitch({ className }: { className?: string }) {
  const dark = useThemeMode() === "dark";
  const label = dark ? "Ganti ke mode terang" : "Ganti ke mode gelap";

  useEffect(() => {
    try {
      applyTheme(localStorage.getItem("boardui:theme") === "dark" ? "dark" : "light", { persist: false });
    } catch {
      // Storage blocked: stay on the current class.
    }
  }, []);

  return (
    <IconButton
      icon={dark ? RiSunLine : RiMoonLine}
      aria-label={label}
      title={label}
      className={className}
      onClick={() => applyTheme(dark ? "light" : "dark")}
    />
  );
}
