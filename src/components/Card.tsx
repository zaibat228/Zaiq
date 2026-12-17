import type { ReactNode } from "react";

interface CardProps {
  title?: string;
  subtitle?: string;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
}

/** Плоская карточка: тонкая граница, без свечения. */
export function Card({ title, subtitle, actions, children, className = "" }: CardProps) {
  return (
    <section className={`rounded-2xl border border-white/[0.06] bg-white/[0.02] p-5 ${className}`}>
      {(title || actions) && (
        <header className="mb-4 flex items-start justify-between gap-3">
          <div className="min-w-0">
            {title && <h2 className="text-[14px] font-medium text-slate-100">{title}</h2>}
            {subtitle && <p className="mt-1 text-[12px] leading-relaxed text-slate-500">{subtitle}</p>}
          </div>
          {actions}
        </header>
      )}
      {children}
    </section>
  );
}
