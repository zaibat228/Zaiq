import type { ReactNode } from "react";

interface CardProps {
  title?: string;
  subtitle?: string;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
}

/** Нео-брутальная карточка: чёрная обводка, жёсткая тень и фиолетовый маркер заголовка. */
export function Card({ title, subtitle, actions, children, className = "" }: CardProps) {
  return (
    <section className={`brutal-card relative rounded-[4px] p-5 ${className}`}>
      {(title || actions) && (
        <header className="mb-4 flex flex-wrap items-start justify-between gap-x-3 gap-y-2.5 border-b-[1.5px] border-line pb-3">
          <div className="min-w-0 flex-1 basis-[180px]">
            {title && (
              <h2 className="flex items-center gap-2 font-display text-[14px] leading-tight font-bold tracking-[-0.01em] text-ink">
                <span className="size-2.5 shrink-0 border-[1.5px] border-strong bg-accent" aria-hidden />
                <span>{title}</span>
              </h2>
            )}
            {subtitle && <p className="mt-1.5 text-[12px] leading-relaxed text-muted">{subtitle}</p>}
          </div>
          {actions && <div className="ml-auto shrink-0">{actions}</div>}
        </header>
      )}
      {children}
    </section>
  );
}
