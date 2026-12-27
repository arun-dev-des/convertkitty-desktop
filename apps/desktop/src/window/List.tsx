/** The list of files, grouped by kind. Only the rows on screen are drawn, so ten thousand photos scroll like ten. */
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react';
import { CHOICES, KINDS, KIND_LABEL, alreadyIs, canConvert, choiceLabel } from '../catalog.ts';
import type { Kind } from '../types.ts';
import { Icon } from './icons.tsx';
import { MenuButton, type MenuGroup } from './Menu.tsx';
import { changed, converts, isBusy, remove, retry, setFormat, setGroupFormat, store, targetOf, unlock, useStore, type Row } from './store.ts';
import { FINDER, bytes, count, folderName } from './text.ts';

const HEADER = 60;
const LINE = 56;
const LOCKED = 104;
type Entry = { kind: Kind; rows: Row[]; top: number; height: number; row?: undefined } | { row: Row; top: number; height: number };

/** The formats of a kind that at least one of the files can become. */
export function formatGroups(kinds: Kind[], rows: Row[]): MenuGroup[] {
  const shared = kinds.length === 1 ? CHOICES[kinds[0]!] : [];
  return shared.map((g) => ({ title: g.title, items: g.choices.filter((c) => rows.some((r) => canConvert(r.kind, r.from, c.id))) })).filter((g) => g.items.length > 0);
}

const shows = { all: () => true, todo: (r: Row) => r.state === 'ready' || isBusy(r), done: (r: Row) => r.state === 'done', problem: (r: Row) => r.state === 'problem' || (!!r.again && isBusy(r)) };

export function List() {
  const s = useStore();
  const box = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ top: 0, height: 600 });
  const last = useRef<number | null>(null);

  const entries: Entry[] = [];
  let top = 0;
  for (const kind of KINDS) {
    const all = s.rows.filter((r) => r.kind === kind);
    const rows = all.filter(shows[s.filter]);
    if (!rows.length) continue;
    entries.push({ kind, rows: all, top, height: HEADER });
    top += HEADER;
    if (s.collapsed.has(kind)) continue;
    for (const row of rows) {
      const height = row.locked ? LOCKED : LINE;
      entries.push({ row, top, height });
      top += height;
    }
    top += 10;
  }
  const visible = entries.filter((e) => e.top + e.height > view.top - 300 && e.top < view.top + view.height + 300);
  const order = useMemo(() => entries.flatMap((e) => (e.row ? [e] : [])), [entries]);

  useLayoutEffect(() => {
    const el = box.current!;
    const measure = () => setView({ top: el.scrollTop, height: el.clientHeight });
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);

  const select = (id: number, e: { shiftKey: boolean; metaKey: boolean; ctrlKey: boolean }) => {
    if (e.shiftKey && last.current !== null) {
      const at = order.findIndex((x) => x.row.id === last.current);
      const to = order.findIndex((x) => x.row.id === id);
      if (!e.metaKey) s.selected.clear();
      for (const x of order.slice(Math.min(at, to), Math.max(at, to) + 1)) s.selected.add(x.row.id);
    } else {
      if (e.metaKey || e.ctrlKey) s.selected.has(id) ? s.selected.delete(id) : s.selected.add(id);
      else s.selected = new Set([id]);
      last.current = id;
    }
    changed();
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.target !== box.current) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      const at = order.findIndex((x) => x.row.id === last.current);
      const next = order[Math.max(0, Math.min(order.length - 1, at + (e.key === 'ArrowDown' ? 1 : -1)))];
      if (!next) return;
      select(next.row.id, { shiftKey: false, metaKey: false, ctrlKey: false });
      const el = box.current!;
      if (next.top < el.scrollTop) el.scrollTop = next.top - 8;
      else if (next.top + next.height > el.scrollTop + el.clientHeight) el.scrollTop = next.top + next.height - el.clientHeight + 8;
    } else if (e.key === 'a' && (e.metaKey || e.ctrlKey)) {
      s.selected = new Set(order.map((x) => x.row.id));
      changed();
    } else if (e.key === 'Escape') {
      s.selected.clear();
      changed();
    } else if (e.key === 'Backspace' || e.key === 'Delete') remove(s.selected);
    else if (e.key === ' ' && last.current !== null) window.kitty.preview(last.current);
    else return;
    e.preventDefault();
  };

  return (
    <div className="list" ref={box} tabIndex={0} role="listbox" aria-label="Files" aria-multiselectable="true" onScroll={(e) => setView({ top: e.currentTarget.scrollTop, height: e.currentTarget.clientHeight })} onKeyDown={onKeyDown} onClick={(e) => { if (e.target === e.currentTarget) { s.selected.clear(); changed(); } }}>
      <div style={{ height: top }} className="list-inner">
        {visible.map((e) => (e.row ? <Line key={e.row.id} row={e.row} top={e.top} height={e.height} selected={s.selected.has(e.row.id)} onSelect={select} /> : <Header key={e.kind} kind={e.kind} rows={e.rows} top={e.top} />))}
      </div>
      {top === 0 && <p className="nothing">{s.filter === 'problem' ? 'No problems.' : 'Nothing here.'}</p>}
    </div>
  );
}

function Header({ kind, rows, top }: { kind: Kind; rows: Row[]; top: number }) {
  const s = useStore();
  const closed = s.collapsed.has(kind);
  const to = s.formats[kind];
  const over = rows.filter((r) => r.state === 'done').length;
  const busy = rows.some(isBusy);
  return (
    <div className="group" style={{ top, height: HEADER }}>
      <button type="button" className="fold" aria-expanded={!closed} aria-label={`${closed ? 'Show' : 'Hide'} ${KIND_LABEL[kind][1]}`} onClick={() => (closed ? s.collapsed.delete(kind) : s.collapsed.add(kind), changed())}>
        <Icon name="down" size={16} />
        <h2>{KIND_LABEL[kind][1]}</h2>
        <span className="soft">{rows.length.toLocaleString('en-US')} · {bytes(rows.reduce((n, r) => n + r.size, 0))}{over ? ` · ${over.toLocaleString('en-US')} done` : ''}</span>
      </button>
      <span className="soft to">{to === 'folder' ? 'Unpack to' : 'Convert to'}</span>
      <MenuButton label={`Format for ${KIND_LABEL[kind][1].toLowerCase()}: ${choiceLabel(to)}`} className="main" value={to} groups={formatGroups([kind], rows)} disabled={busy} onChoose={(id) => setGroupFormat(kind, id)}>
        <b>{choiceLabel(to)}</b>
      </MenuButton>
    </div>
  );
}

/** By file and, once it is made, by result: a Video CD track has no picture of its own, the MP4 made of it does. */
const thumbs = new Map<string, string | null>();
function Thumb({ row }: { row: Row }) {
  const key = `${row.id} ${row.output ?? ''}`;
  const [url, setUrl] = useState(thumbs.get(key) ?? null);
  useEffect(() => {
    if (thumbs.has(key)) return setUrl(thumbs.get(key)!);
    let here = true;
    const wait = setTimeout(async () => { // not while the list flies past
      const found = await window.kitty.thumbnail(row.id);
      if (thumbs.size > 5000) thumbs.clear();
      thumbs.set(key, found);
      if (here) setUrl(found);
    }, 90);
    return () => { here = false; clearTimeout(wait); };
  }, [key, row.id]);
  return <span className="thumb">{url ? <img src={url} alt="" draggable={false} /> : <Icon name={row.kind} />}</span>;
}

function Line({ row, top, height, selected, onSelect }: { row: Row; top: number; height: number; selected: boolean; onSelect: (id: number, e: MouseEvent) => void }) {
  const to = targetOf(row);
  const works = converts(row);
  const saved = row.output ? folderName(row.output) : '';
  const quiet = row.state === 'ready' && !works;
  const where = row.root ? row.path.slice(row.root.length - folderName(row.root).length, -row.name.length - 1) : '';
  return (
    <div
      className={`line ${row.state}${selected ? ' selected' : ''}${quiet ? ' quiet' : ''}`}
      style={{ top, height }}
      role="option"
      aria-selected={selected}
      draggable={row.state === 'done'}
      onDragStart={(e) => { e.preventDefault(); draggingOut.now = true; window.kitty.dragOut([...dragIds(row)]); }}
      onClick={(e) => onSelect(row.id, e)}
      onDoubleClick={() => window.kitty.open(row.id)}
    >
      <Thumb row={row} />
      <div className="what">
        <div className="name" title={row.output ?? row.path}>{row.state === 'done' ? saved : row.name}</div>
        {row.state === 'problem' ? <div className="sub bad">{row.problem}</div>
          : row.note ? <div className="sub note" title={row.note}>{row.note}</div>
          : <div className="sub">{row.state === 'done' && row.outputBytes ? `${bytes(row.size)} → ${bytes(row.outputBytes)}` : bytes(row.size)}{where ? ` · ${where}` : ''}</div>}
        {row.locked && <Unlock row={row} />}
      </div>
      <div className="side" onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
        {row.state === 'ready' && (
          <>
            {quiet && <span className="soft">{alreadyIs(row.from, to) ? `Already ${choiceLabel(to)}` : `Can’t become ${choiceLabel(to)}`}</span>}
            <MenuButton label={`Format for ${row.name}: ${choiceLabel(to)}`} className={row.to ? 'own' : quiet ? '' : 'same'} value={to} groups={formatGroups([row.kind], [row])} onChoose={(id) => setFormat([row.id], id)}>{quiet ? 'Change' : choiceLabel(to)}</MenuButton>
            <button type="button" className="bare" aria-label={`Remove ${row.name}`} title="Remove from the list" onClick={() => remove([row.id])}><Icon name="close" /></button>
          </>
        )}
        {row.state === 'waiting' && <span className="soft">Waiting</span>}
        {row.state === 'working' && (
          <span className="going" role="progressbar" aria-label={row.name} aria-valuenow={row.percent === null ? undefined : Math.round(row.percent)}>
            <span className={`bar${row.percent === null ? ' unknown' : ''}`}><i style={{ width: `${row.percent ?? 30}%` }} /></span>
            <span className="number">{row.percent === null ? '' : `${Math.round(row.percent)}%`}</span>
          </span>
        )}
        {row.state === 'done' && (
          <>
            <button type="button" className="bare stay" aria-label={`Show ${saved} in ${FINDER}`} title={`Show in ${FINDER}`} onClick={() => window.kitty.showInFinder([row.id])}><Icon name="folder" /></button>
            <span className="ok" aria-label="Saved"><Icon name="check" /></span>
          </>
        )}
        {row.state === 'problem' && (
          <>
            {!row.locked && <button type="button" className="plain" onClick={() => retry([row])}>Try again</button>}
            <button type="button" className="bare" aria-label={`Remove ${row.name}`} title="Remove from the list" onClick={() => remove([row.id])}><Icon name="close" /></button>
          </>
        )}
      </div>
    </div>
  );
}

/** Set while results are being dragged out, so that letting go over this window doesn't add them. */
export const draggingOut = { now: false };
const dragIds = (row: Row) => {
  const { selected } = store;
  return selected.has(row.id) ? selected : new Set([row.id]);
};

function Unlock({ row }: { row: Row }) {
  const s = useStore();
  const [password, setPassword] = useState('');
  const [all, setAll] = useState(true);
  const others = s.rows.filter((r) => r.locked);
  const go = () => password && unlock(all ? others : [row], password);
  return (
    <form className="unlock" onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()} onSubmit={(e) => (e.preventDefault(), go())}>
      <Icon name="lock" size={16} />
      <input type="password" value={password} placeholder="Password" aria-label={`Password for ${row.name}`} onChange={(e) => setPassword(e.target.value)} />
      <button type="submit" className="plain" disabled={!password}>Unlock</button>
      {others.length > 1 && <label><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} /> Try it on all {count(others.length, 'locked archive')}</label>}
    </form>
  );
}
