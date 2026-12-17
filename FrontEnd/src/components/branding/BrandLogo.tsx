import type { ImgHTMLAttributes } from "react";

export interface BrandLogoProps extends Omit<ImgHTMLAttributes<HTMLImageElement>, "src"> {
  variant?: "full" | "icon";
  tone?: "default" | "white";
}

/** Shared Edunity mark for public pages and every signed-in workspace. */
export default function BrandLogo({
  variant = "full",
  tone = "default",
  alt = "Edunity",
  ...imageProps
}: BrandLogoProps) {
  const src = variant === "icon"
    ? "/branding/edunity-icon.svg"
    : tone === "white"
      ? "/branding/edunity-logo-white.svg"
      : "/branding/edunity-logo.svg";

  return <img src={src} alt={alt} {...imageProps} />;
}
