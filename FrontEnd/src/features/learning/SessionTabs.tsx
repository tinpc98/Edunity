import { useId, useState, type KeyboardEvent, type ReactNode } from "react";

type SessionTab = { key: string; label: string; children: ReactNode };

export default function SessionTabs({ items, activeKey, onChange }: { items: SessionTab[]; activeKey?: string; onChange?: (key: string) => void }) {
  const id = useId();
  const [selected, setSelected] = useState(items[0]?.key);
  const [visited, setVisited] = useState<string[]>(() => (activeKey ? [activeKey] : []));
  const currentKey = activeKey ?? selected;
  const active = items.some(({ key }) => key === currentKey) ? currentKey : items[0]?.key;

  const activate = (key: string) => {
    setSelected(key);
    setVisited((previous) => previous.includes(key) ? previous : [...previous, key]);
    onChange?.(key);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const last = items.length - 1;
    const next = event.key === "Home" ? 0 : event.key === "End" ? last
      : event.key === "ArrowRight" ? (index + 1) % items.length
      : event.key === "ArrowLeft" ? (index + last) % items.length : null;
    if (next === null) return;
    event.preventDefault();
    const { key } = items[next];
    activate(key);
    document.getElementById(`${id}-tab-${key}`)?.focus();
  };

  return <div className="min-w-0 space-y-3 pt-2">
    <div role="tablist" aria-label="Các mục của buổi học" className="grid grid-cols-3 gap-1.5 rounded-xl bg-teal-50 p-1.5 sm:flex sm:flex-wrap">
      {items.map(({ key, label }, index) => <button key={key} type="button" role="tab" id={`${id}-tab-${key}`}
        aria-selected={active === key} aria-controls={`${id}-panel-${key}`} tabIndex={active === key ? 0 : -1}
        onClick={() => activate(key)} onKeyDown={(event) => onKeyDown(event, index)}
        className="min-h-10 rounded-lg px-2 py-1 text-sm font-semibold text-slate-700 hover:bg-white focus-visible:outline-2 focus-visible:outline-teal-700 aria-selected:bg-teal-700 aria-selected:text-white sm:px-3">
        {label}
      </button>)}
    </div>
    {items.map(({ key, children }) => <div key={key} role="tabpanel" id={`${id}-panel-${key}`}
      aria-labelledby={`${id}-tab-${key}`} hidden={key !== active} className="min-w-0">
      {(key === active || key === items[0]?.key || visited.includes(key)) && children}
    </div>)}
  </div>;
}
