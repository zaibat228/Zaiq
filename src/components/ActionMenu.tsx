import { useEffect, useRef, useState } from "react";
import { ChevronDown, MoreHorizontal, type LucideIcon } from "lucide-react";

export interface ActionMenuItem {
  id: string;
  label: string;
  hint?: string;
  icon?: LucideIcon;
  danger?: boolean;
  disabled?: boolean;
  separatorBefore?: boolean;
  onSelect: () => void | Promise<void>;
}

interface ActionMenuProps {
  items: readonly ActionMenuItem[];
  /** Подпись кнопки-триггера; если не задана, используется только иконка. */
  label?: string;
  icon?: LucideIcon;
  ariaLabel?: string;
  title?: string;
  align?: "left" | "right";
  triggerClassName?: string;
  showChevron?: boolean;
}

/** Компактное кнопочное меню действий (popover) в стиле Neo-Brutalism. */
export function ActionMenu({
  items,
  label,
  icon: Icon = MoreHorizontal,
  ariaLabel,
  title,
  align = "right",
  triggerClassName,
  showChevron = true,
}: ActionMenuProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent): void => {
      if (rootRef.current !== null && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape") {
        event.stopPropagation();
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onScroll = (): void => setOpen(false);
    window.addEventListener("resize", onScroll);
    return () => window.removeEventListener("resize", onScroll);
  }, [open]);

  function pick(item: ActionMenuItem): void {
    if (item.disabled === true) return;
    setOpen(false);
    void Promise.resolve(item.onSelect()).catch(() => undefined);
  }

  return (
    <div ref={rootRef} className="relative inline-flex">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={ariaLabel ?? label ?? "Действия"}
        title={title}
        onClick={() => setOpen((value) => !value)}
        className={
          triggerClassName ??
          "btn-brutal h-9 px-3 text-[12.5px]"
        }
      >
        <Icon className="size-3.5 text-accent" strokeWidth={2.1} aria-hidden />
        {label !== undefined && <span>{label}</span>}
        {showChevron && (
          <ChevronDown
            className={`size-3.5 text-muted transition-transform duration-150 ${open ? "rotate-180" : ""}`}
            strokeWidth={2.2}
            aria-hidden
          />
        )}
      </button>

      {open && (
        <div
          role="menu"
          className={`palette-enter absolute top-[calc(100%+6px)] z-40 w-64 rounded-[3px] border-[1.5px] border-strong bg-surface p-1 shadow-[4px_4px_0_0_var(--shadow)] ${
            align === "left" ? "left-0" : "right-0"
          }`}
        >
          {items.map((item) => {
            const ItemIcon = item.icon;
            const disabled = item.disabled === true;
            return (
              <div key={item.id}>
                {item.separatorBefore === true && <div className="my-1 h-[1.5px] bg-line" />}
                <button
                  type="button"
                  role="menuitem"
                  disabled={disabled}
                  onClick={() => pick(item)}
                  className={`flex w-full items-start gap-2.5 rounded-[2px] border-[1.5px] border-transparent px-2.5 py-2 text-left text-[12.5px] font-semibold transition-colors duration-100 disabled:cursor-not-allowed disabled:opacity-40 ${
                    item.danger === true
                      ? "text-danger hover:border-danger/50 hover:bg-danger-soft"
                      : "text-soft hover:border-line hover:bg-surface2 hover:text-ink"
                  }`}
                >
                  {ItemIcon !== undefined && (
                    <ItemIcon
                      className={`mt-0.5 size-3.5 shrink-0 ${
                        item.danger === true ? "text-danger" : "text-accent"
                      }`}
                      strokeWidth={2.1}
                      aria-hidden
                    />
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="block">{item.label}</span>
                    {item.hint !== undefined && (
                      <span className="mt-0.5 block text-[11px] leading-snug font-normal text-muted">
                        {item.hint}
                      </span>
                    )}
                  </span>
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
