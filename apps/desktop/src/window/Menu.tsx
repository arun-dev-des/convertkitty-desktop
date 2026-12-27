/** The two menus of the window: which format, and where to save. Arrow keys, Return and Esc work in both. */
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Icon } from './icons.tsx';

export interface MenuItem { id: string; label: string; hint: string; disabled?: boolean }
export interface MenuGroup { title?: string; items: MenuItem[] }

export function MenuButton({ label, children, groups, value, onChoose, className = '', disabled }: { label: string; children: ReactNode; groups: MenuGroup[]; value?: string; onChoose: (id: string) => void; className?: string; disabled?: boolean }) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button ref={button} type="button" className={`pick ${className}`} aria-label={label} aria-haspopup="menu" aria-expanded={open} disabled={disabled} onClick={(e) => (e.stopPropagation(), setOpen(!open))} onDoubleClick={(e) => e.stopPropagation()}>
        {children}
        <Icon name="down" size={16} />
      </button>
      {open && <Menu anchor={button.current!} label={label} groups={groups} value={value} onChoose={(id) => (setOpen(false), button.current?.focus(), onChoose(id))} onClose={() => (setOpen(false), button.current?.focus())} />}
    </>
  );
}

function Menu({ anchor, label, groups, value, onChoose, onClose }: { anchor: HTMLElement; label: string; groups: MenuGroup[]; value?: string; onChoose: (id: string) => void; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<{ left: number; top: number } | null>(null);
  useLayoutEffect(() => {
    const a = anchor.getBoundingClientRect();
    const m = box.current!.getBoundingClientRect();
    const below = a.bottom + 6 + m.height <= innerHeight - 10;
    const top = below ? a.bottom + 6 : Math.max(10, Math.min(a.top - 6 - m.height, innerHeight - 10 - m.height));
    setPlace({ left: Math.max(10, Math.min(a.right - m.width, innerWidth - 10 - m.width)), top });
  }, [anchor]);
  useEffect(() => {
    if (!place) return;
    const now = box.current!.querySelector<HTMLElement>('[aria-checked="true"]:not(:disabled)') ?? box.current!.querySelector<HTMLElement>('button:not(:disabled)');
    now?.focus();
  }, [place]);
  const move = (by: number) => {
    const all = [...box.current!.querySelectorAll<HTMLElement>('button:not(:disabled)')];
    all[(all.indexOf(document.activeElement as HTMLElement) + by + all.length) % all.length]?.focus();
  };
  return (
    <div className="menu-back" onClick={(e) => (e.stopPropagation(), onClose())} onDoubleClick={(e) => e.stopPropagation()}>
      <div
        ref={box}
        className={`menu ${groups.reduce((n, g) => n + g.items.length + 1, 0) > 16 ? 'wide' : ''}`}
        role="menu"
        aria-label={label}
        style={place ?? { visibility: 'hidden' }}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Escape' || e.key === 'Tab') onClose();
          else if (e.key === 'ArrowDown') move(1);
          else if (e.key === 'ArrowUp') move(-1);
          else return;
          e.preventDefault();
        }}
      >
        {groups.map((group, i) => (
          <div key={group.title ?? i} role="group" aria-label={group.title}>
            {group.title && <div className="menu-title">{group.title}</div>}
            {group.items.map((item) => (
              <button key={item.id} type="button" role="menuitemradio" aria-checked={item.id === value} disabled={item.disabled} onClick={() => onChoose(item.id)} onMouseEnter={(e) => e.currentTarget.focus()}>
                <span className="tick">{item.id === value && <Icon name="check" size={16} />}</span>
                <b>{item.label}</b>
                <span className="hint">{item.hint}</span>
              </button>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
