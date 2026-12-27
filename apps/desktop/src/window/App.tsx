import { useEffect, useRef, useState } from 'react';
import { KIND_LABEL, KINDS } from '../catalog.ts';
import { Cat, Icon } from './icons.tsx';
import { List, draggingOut, formatGroups } from './List.tsx';
import { MenuButton } from './Menu.tsx';
import { addDropped, batchProgress, begin, changed, choose, chooseDestination, clear, convert, forgetSkipped, isBusy, isReady, remove, retry, setDestination, setFormat, setPaused, stop, store, useStore, type Filter, type Row } from './store.ts';
import { FINDER, bytes, count, folderName, onMac, timeLeft } from './text.ts';

const kitty = window.kitty;

function reveal() {
  const done = store.rows.filter((r) => r.state === 'done');
  const picked = done.filter((r) => store.selected.has(r.id));
  kitty.showInFinder((picked.length ? picked : done).map((r) => r.id));
}

export function App() {
  const s = useStore();
  const [over, setOver] = useState(false);
  useEffect(() => {
    void begin();
    return kitty.onCommand((command) => {
      if (command === 'add') void choose();
      else if (command === 'add-folder') void choose(true);
      else if (command === 'convert') convert();
      else if (command === 'reveal') reveal();
      else if (command === 'clear') clear();
      else if (command === 'finished') changed();
    });
  }, []);
  useEffect(() => {
    let depth = 0;
    const files = (e: DragEvent) => !!e.dataTransfer?.types.includes('Files') && !draggingOut.now;
    const enter = (e: DragEvent) => { if (files(e)) { depth++; setOver(true); } };
    const leave = (e: DragEvent) => { if (files(e) && --depth <= 0) { depth = 0; setOver(false); } };
    const overIt = (e: DragEvent) => { e.preventDefault(); if (e.dataTransfer) e.dataTransfer.dropEffect = files(e) ? 'copy' : 'none'; };
    const drop = (e: DragEvent) => {
      e.preventDefault();
      depth = 0;
      setOver(false);
      if (files(e)) void addDropped([...e.dataTransfer!.files]);
      draggingOut.now = false;
    };
    const free = (e: MouseEvent) => { if (!e.buttons) draggingOut.now = false; };
    const events = { dragenter: enter, dragleave: leave, dragover: overIt, drop } as const;
    for (const [name, fn] of Object.entries(events)) addEventListener(name, fn as EventListener);
    addEventListener('mousemove', free);
    return () => {
      for (const [name, fn] of Object.entries(events)) removeEventListener(name, fn as EventListener);
      removeEventListener('mousemove', free);
    };
  }, []);

  const empty = s.rows.length === 0;
  return (
    <div className={`app${over ? ' over' : ''}`}>
      <TitleBar empty={empty} />
      <Skipped />
      {empty ? <Empty /> : <><List /><Bar /></>}
      {over && !empty && <div className="drop-here"><div><Icon name="plus" size={30} />Drop to add</div></div>}
    </div>
  );
}

function TitleBar({ empty }: { empty: boolean }) {
  const s = useStore();
  const picked = [...s.selected].map((id) => s.byId.get(id)).filter((r): r is Row => !!r && !isBusy(r));
  if (empty) return <header className="title"><span className="brand">ConvertKitty</span></header>;
  if (picked.length > 1) {
    const kinds = KINDS.filter((k) => picked.some((r) => r.kind === k));
    return (
      <header className="title">
        <b>{picked.length.toLocaleString('en-US')} selected</b>
        {kinds.length === 1 && <MenuButton label="Format for the selected files" groups={formatGroups(kinds, picked)} onChoose={(id) => setFormat(picked.map((r) => r.id), id)}>Convert to…</MenuButton>}
        <button type="button" className="plain" onClick={() => remove(picked.map((r) => r.id))}>Remove</button>
        <span className="grow" />
        <button type="button" className="plain" onClick={() => (s.selected.clear(), changed())}>Done</button>
      </header>
    );
  }
  const n = (state: Row['state']) => s.rows.filter((r) => r.state === state).length;
  const done = n('done');
  const problems = n('problem');
  const tabs: Array<[Filter, string, number]> = [['all', 'All', s.rows.length], ['todo', 'To do', s.rows.length - done - problems], ['done', 'Done', done], ['problem', 'Problems', problems]];
  return (
    <header className="title">
      {done + problems > 0 || s.filter !== 'all' ? (
        <div className="tabs" role="tablist" aria-label="Which files to show">
          {tabs.map(([id, label, many]) => (
            <button key={id} type="button" role="tab" aria-selected={s.filter === id} className={id === 'problem' && many ? 'bad' : ''} onClick={() => ((s.filter = id), changed())}>{label} <span>{many.toLocaleString('en-US')}</span></button>
          ))}
        </div>
      ) : <b>{count(s.rows.length, 'file')} <span className="soft">{bytes(s.rows.reduce((t, r) => t + r.size, 0))}</span></b>}
      <span className="grow" />
      {!s.rows.some(isBusy) && s.rows.some((r) => r.state === 'ready') && <button type="button" className="plain" onClick={clear}>Clear</button>}
      <button type="button" className="plain add" onClick={() => void choose()} disabled={s.adding}><Icon name="plus" size={16} />{s.adding ? 'Adding…' : 'Add'}</button>
    </header>
  );
}

function Empty() {
  const s = useStore();
  return (
    <main className="empty">
      <Cat size={76} />
      <h1>{s.adding ? 'Looking at your files…' : 'Drop files or folders here'}</h1>
      <p>{s.adding ? 'Large folders take a moment.' : 'As many as you like, of any size.'}</p>
      {onMac ? <button type="button" className="go" onClick={() => void choose()} disabled={s.adding}>Choose Files or Folders</button> : (
        <div className="two">
          <button type="button" className="go" onClick={() => void choose()} disabled={s.adding}>Choose Files</button>
          <button type="button" className="plain" onClick={() => void choose(true)} disabled={s.adding}>Choose a Folder</button>
        </div>
      )}
      <ul>
        {KINDS.map((k) => <li key={k}><Icon name={k} />{KIND_LABEL[k][1]}</li>)}
      </ul>
      <p className="safe"><Icon name="shield" size={17} />Everything is converted on this computer. Nothing is uploaded.</p>
    </main>
  );
}

/** Files that can't be converted, said once. */
function Skipped() {
  const s = useStore();
  const kinds = Object.entries(s.skipped).sort((a, b) => b[1] - a[1]);
  const total = kinds.reduce((n, [, k]) => n + k, 0);
  if (!total && !s.unreadable) return null;
  const list = kinds.slice(0, 4).map(([ending, n]) => `${n.toLocaleString('en-US')} ${ending}`).join(', ');
  return (
    <div className="skipped" role="status">
      <span>
        {total > 0 && <>{count(total, 'file was', 'files were')} left out, because ConvertKitty can’t convert {total === 1 ? 'it' : 'them'} yet: {list}{kinds.length > 4 ? ' and others' : ''}. </>}
        {s.unreadable > 0 && <>{count(s.unreadable, 'item')} couldn’t be opened.</>}
      </span>
      <button type="button" className="bare" aria-label="Hide this message" onClick={forgetSkipped}><Icon name="close" /></button>
    </div>
  );
}

/** The bar at the bottom: what to do next, then how it is going, then what came of it. */
function Bar() {
  const s = useStore();
  const [, tick] = useState(0);
  const working = s.rows.some(isBusy);
  useEffect(() => {
    if (!working) return;
    const timer = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(timer);
  }, [working]);
  const ready = s.rows.filter(isReady);
  const done = s.rows.filter((r) => r.state === 'done');
  const problems = s.rows.filter((r) => r.state === 'problem');
  if (working) return <Working more={ready.length} />;
  if (ready.length || !(done.length + problems.length)) return <Ready ready={ready} />;
  return <Finished done={done} problems={problems} />;
}

function Ready({ ready }: { ready: Row[] }) {
  const s = useStore();
  const d = s.destination;
  const value = d.mode === 'beside' ? 'beside' : d.path === s.resultsFolder ? 'results' : 'other';
  const label = value === 'beside' ? 'Next to the originals' : value === 'results' ? 'Downloads, ConvertKitty' : folderName((d as { path: string }).path);
  const size = ready.reduce((n, r) => n + r.size, 0);
  const tight = s.free !== null && size > s.free;
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (document.activeElement === document.body) button.current?.focus(); }, []);
  return (
    <footer className="bar-bottom">
      <span className="soft">Save to</span>
      <MenuButton
        label={`Save to: ${label}`}
        className="place"
        value={value}
        groups={[{ items: [
          { id: 'beside', label: 'Next to the originals', hint: 'Each result in the folder its file came from' },
          { id: 'results', label: 'Downloads', hint: 'In a folder called ConvertKitty' },
          { id: 'other', label: value === 'other' ? label : 'Another folder…', hint: value === 'other' ? 'Choose a different folder' : 'Any folder or disk' },
        ] }]}
        onChoose={(id) => (id === 'beside' ? setDestination({ mode: 'beside' }) : id === 'results' ? setDestination({ mode: 'folder', path: s.resultsFolder }) : void chooseDestination())}
      >
        <Icon name="folder" size={17} />{label}
      </MenuButton>
      <span className={tight ? 'sub warn' : 'sub'} role="status">{s.free === null ? '' : tight ? `Only ${bytes(s.free)} free: there may not be room for everything` : `${bytes(s.free)} free`}</span>
      <span className="grow" />
      {ready.length === 0 && <span className="sub">Choose another format to start</span>}
      <button ref={button} type="button" className="go" disabled={!ready.length} onClick={convert}>Convert {ready.length ? count(ready.length, 'file') : ''}</button>
    </footer>
  );
}

function Working({ more }: { more: number }) {
  const s = useStore();
  const { count: total, over, fraction, left } = batchProgress();
  const percent = Math.round(fraction * 100);
  return (
    <footer className="bar-bottom working-bar">
      <div className="whole" role="progressbar" aria-label="All files" aria-valuenow={percent}><i style={{ width: `${fraction * 100}%` }} /></div>
      <div>
        <b>{s.paused ? 'Paused' : 'Converting'} · {over.toLocaleString('en-US')} of {total.toLocaleString('en-US')} done</b>
        <div className="sub">{s.paused ? 'Nothing is lost. Press Resume to go on.' : `${percent}%${left === null ? '' : `, ${timeLeft(left)}`}`}</div>
      </div>
      <span className="grow" />
      {more > 0 && <button type="button" className="plain" onClick={convert}>Add {count(more, 'file')} to the queue</button>}
      <button type="button" className="plain" onClick={() => setPaused(!s.paused)}>{s.paused ? 'Resume' : 'Pause'}</button>
      <button type="button" className="plain" onClick={stop}>Stop</button>
    </footer>
  );
}

function Finished({ done, problems }: { done: Row[]; problems: Row[] }) {
  const s = useStore();
  const before = done.reduce((n, r) => n + r.size, 0);
  const after = done.reduce((n, r) => n + (r.outputBytes ?? r.size), 0);
  const again = problems.filter((r) => !r.locked);
  return (
    <footer className={`bar-bottom finished${done.length ? '' : ' none'}`}>
      <span className="badge"><Icon name={done.length ? 'check' : 'close'} size={20} /></span>
      <div role="status">
        <b>{done.length ? `${count(done.length, 'file')} saved` : 'Nothing was converted'}</b>
        <div className="sub">
          {done.length > 0 && `${bytes(before)} became ${bytes(after)}`}
          {problems.length > 0 && <>{done.length > 0 && ' · '}<button type="button" className="link" onClick={() => ((s.filter = 'problem'), changed())}>{count(problems.length, 'problem')}</button></>}
        </div>
      </div>
      <span className="grow" />
      {again.length > 0 && <button type="button" className="plain" onClick={() => retry(again)}>Try {again.length === 1 ? 'it' : 'them'} again</button>}
      <button type="button" className="plain" onClick={clear}>Start over</button>
      {done.length > 0 && <button type="button" className="go" onClick={reveal}>Show in {FINDER}</button>}
    </footer>
  );
}
