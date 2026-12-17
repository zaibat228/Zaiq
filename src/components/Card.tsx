import type { ReactNode } from "react";

interface CardProps {
  title?: string;
  subtitle?: string;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
}

/** Стеклянная Bento-карточка с тонкой обводкой и верхним бликом. */
export function Card({ title, subtitle, actions, children, className = "" }: CardProps) {
  return (
    <section className={`glass-card relative rounded-[22px] p-5 ${className}`}>
      {(title || actions) && (
        <header className="relative mb-4 flex items-start justify-between gap-3">
          <div className="min-w-0">
            {title && (
              <h2 className="font-display text-[15px] font-semibold tracking-tight text-slate-50">{title}</h2>
            )}
            {subtitle && <p className="mt-1 text-[12px] leading-relaxed text-slate-500">{subtitle}</p>}
          </div>
          {actions && <div className="shrink-0">{actions}</div>}
        </header>
      )}
      {children}
    </section>
  );
}
