import { useEffect, useMemo, useState } from "react";
import { errorMessage } from "../lib/navigation";
import { categoriesFromTargets } from "../lib/services";
import type { TargetsConfig } from "../types/zaiq";
import { ServicesModal } from "./ServicesModal";
import { useToast } from "./Toast";

const EMPTY_DISABLED: readonly string[] = [];

interface ServicesModalHostProps {
  open: boolean;
  onClose: () => void;
}

/**
 * Единое окно настройки сервисов для Главной и Настроек: загружает цели и
 * настройки, сохраняет изменения сразу и показывает их во всех разделах.
 */
export function ServicesModalHost({ open, onClose }: ServicesModalHostProps) {
  const api = window.zaiqAPI;
  const toast = useToast();
  const [targets, setTargets] = useState<TargetsConfig | null>(null);
  const [serverDisabled, setServerDisabled] = useState<string[] | null>(null);
  const [override, setOverride] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    let mounted = true;
    const offSettings = api.settings.onChange((next) => {
      if (mounted) setServerDisabled(next.disabledCategories);
    });
    void Promise.all([api.targets.list(), api.settings.get()])
      .then(([nextTargets, nextSettings]) => {
        if (!mounted) return;
        setTargets(nextTargets);
        setServerDisabled(nextSettings.disabledCategories);
      })
      .catch((loadError: unknown) => {
        toast.push("error", "Не удалось загрузить сервисы", errorMessage(loadError));
      });
    return () => {
      mounted = false;
      offSettings();
    };
  }, [api, open, toast]);

  useEffect(() => {
    setOverride(null);
  }, [serverDisabled]);

  const categories = useMemo(() => categoriesFromTargets(targets?.targets), [targets]);
  const disabled = override ?? serverDisabled ?? EMPTY_DISABLED;

  async function update(next: string[]): Promise<void> {
    if (busy) return;
    setOverride(next);
    setBusy(true);
    try {
      await api.settings.save({ disabledCategories: next });
    } catch (saveError: unknown) {
      setOverride(null);
      toast.push("error", "Не удалось сохранить сервисы", errorMessage(saveError));
    } finally {
      setBusy(false);
    }
  }

  return (
    <ServicesModal
      open={open && targets !== null && serverDisabled !== null}
      categories={categories}
      disabled={disabled}
      busy={busy}
      onChange={(next) => void update(next)}
      onClose={onClose}
    />
  );
}
