import { CSSProperties, ImgHTMLAttributes, useState } from "react";
import type { SiteImage } from "../services/site";

const WIDTHS = [64, 128, 256, 384, 640, 828, 1080, 1200, 1920];

/** The proxy URL for one width (src/controllers/uplinkSite.ts → /api/media/:id). */
export const imageAt = (image: SiteImage, width: number, quality = 75) =>
  image.fixed ? image.src : `${image.src}&w=${width}&q=${quality}`;

type Props = Omit<ImgHTMLAttributes<HTMLImageElement>, "src" | "srcSet" | "width" | "height"> & {
  image: SiteImage;
  /** How wide it is shown, e.g. "(max-width: 600px) 50vw, 150px": decides which file each screen loads. */
  sizes: string;
  /** Largest width ever needed; wider files are left out of the srcset. */
  maxWidth?: number;
};

/**
 * An Uplink image: resized copies through this site's own origin, with its blur placeholder until it loads.
 * No width/height attributes: each page's own CSS sizes its images, as it did before Uplink.
 */
export function SiteImg({ image, sizes, maxWidth = 1920, alt, style, onLoad, ...rest }: Props) {
  const [loaded, setLoaded] = useState(false);
  const widths = WIDTHS.filter((width) => width <= Math.max(maxWidth, WIDTHS[0]));
  const placeholder: CSSProperties =
    image.blur && !loaded
      ? { backgroundImage: `url("${image.blur}")`, backgroundSize: "cover", backgroundPosition: "center" }
      : {};
  return (
    <img
      {...rest}
      src={imageAt(image, widths[widths.length - 1])}
      srcSet={image.fixed ? undefined : widths.map((width) => `${imageAt(image, width)} ${width}w`).join(", ")}
      sizes={image.fixed ? undefined : sizes}
      alt={alt ?? image.alt}
      style={{ ...placeholder, ...style }}
      onLoad={(event) => {
        setLoaded(true);
        onLoad?.(event);
      }}
    />
  );
}
