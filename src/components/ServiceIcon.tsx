import type { ServiceIconSpec } from "../lib/services";

interface ServiceIconProps {
  icon: ServiceIconSpec;
  /** Классы размера плитки, например size-8. */
  className?: string;
  /** Подпись для скринридеров; без неё иконка декоративная. */
  label?: string;
}

/**
 * Фирменная иконка сервиса: плитка в цвете бренда и узнаваемый глиф.
 * Для мультицветных логотипов (Figma) и особых случаев (Canva, DNS) —
 * собственные SVG-глифы; остальные пути берутся из simple-icons.
 */
export function ServiceIcon({ icon, className = "", label }: ServiceIconProps) {
  const style =
    icon.gradient !== undefined
      ? { backgroundImage: icon.gradient, backgroundColor: icon.bg, color: icon.ink }
      : { backgroundColor: icon.bg, color: icon.ink };
  const decorative = label === undefined;

  return (
    <span
      className={`service-icon service-brand ${className}`}
      style={style}
      role={decorative ? undefined : "img"}
      aria-label={label}
      aria-hidden={decorative ? true : undefined}
      title={label}
    >
      {icon.custom === "figma" ? (
        <svg viewBox="0 0 24 24" className="brand-glyph brand-glyph-wide" aria-hidden>
          <path d="M12 3H9a3 3 0 0 0 0 6h3V3Z" fill="#F24E1E" />
          <path d="M12 3h3a3 3 0 0 1 0 6h-3V3Z" fill="#FF7262" />
          <path d="M12 9H9a3 3 0 0 0 0 6h3V9Z" fill="#A259FF" />
          <circle cx="15" cy="12" r="3" fill="#1ABCFE" />
          <path d="M12 15H9a3 3 0 1 0 3 3v-3Z" fill="#0ACF83" />
        </svg>
      ) : icon.custom === "canva" ? (
        <svg viewBox="0 0 24 24" className="brand-glyph brand-glyph-wide" aria-hidden>
          <path
            d="M16.8 8.1a5.9 5.9 0 1 0 0 7.8"
            fill="none"
            stroke="currentColor"
            strokeWidth="3.1"
            strokeLinecap="round"
          />
        </svg>
      ) : icon.custom === "dns" ? (
        <svg viewBox="0 0 24 24" className="brand-glyph brand-glyph-wide" aria-hidden>
          <circle cx="12" cy="12" r="2.1" fill="currentColor" />
          <path
            d="M8 8a5.65 5.65 0 0 0 0 8M16 8a5.65 5.65 0 0 1 0 8M5.2 5.2a9.6 9.6 0 0 0 0 13.6M18.8 5.2a9.6 9.6 0 0 1 0 13.6"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinecap="round"
          />
        </svg>
      ) : icon.custom === "web" ? (
        <svg viewBox="0 0 24 24" className="brand-glyph brand-glyph-wide" aria-hidden>
          <circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" strokeWidth="1.9" />
          <ellipse cx="12" cy="12" rx="3.8" ry="8.5" fill="none" stroke="currentColor" strokeWidth="1.7" />
          <path d="M3.8 12h16.4" fill="none" stroke="currentColor" strokeWidth="1.7" />
        </svg>
      ) : (
        <svg viewBox="0 0 24 24" className="brand-glyph" fill="currentColor" aria-hidden>
          <path d={icon.path} />
        </svg>
      )}
    </span>
  );
}

/** Голый SVG-глиф без плитки — для декоративных мест вроде баннера TikTok. */
export function BrandGlyph({ icon, className = "" }: { icon: ServiceIconSpec; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden>
      <path d={icon.path} />
    </svg>
  );
}
