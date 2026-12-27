const PATHS = {
  video: 'M4 6.5A1.5 1.5 0 0 1 5.5 5h9A1.5 1.5 0 0 1 16 6.5v11a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 4 17.5zM16 10.5l4.5-3v9l-4.5-3',
  audio: 'M9 17.5V6l10-2v11.5M9 17.5a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0zM19 15.5a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0z',
  picture: 'M4 6.5A1.5 1.5 0 0 1 5.5 5h13A1.5 1.5 0 0 1 20 6.5v11a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 17.5zM4 16l4.5-4.5 4 4 2.5-2.5 5 5M15.5 9.5h.01',
  archive: 'M4 5h16v4H4zM5.5 9v10h13V9M10 13h4',
  design: 'M4 19.5l1.2-4.7L15.6 4.4a2 2 0 0 1 2.8 0l1.2 1.2a2 2 0 0 1 0 2.8L9.2 18.8zM13.5 6.5l4 4',
  pdf: 'M6.5 3.5h7L18.5 8.5v12h-12zM13.5 3.5v5h5M9.5 16.5h6M9.5 13h6',
  document: 'M6.5 3.5h7L18.5 8.5v12h-12zM13.5 3.5v5h5M9.5 12h6M9.5 14.8h6M9.5 17.6h3.5',
  sheet: 'M4 5h16v14H4zM4 9.7h16M4 14.3h16M9.5 5v14',
  slides: 'M3.5 5h17M5 5v10.5h14V5M12 15.5v4M9 19.5h6',
  ebook: 'M12 6.5C10 5 7 4.7 4 5v13c3-.3 6 0 8 1.5 2-1.5 5-1.8 8-1.5V5c-3-.3-6 0-8 1.5zM12 6.5v13',
  font: 'M5 19L11 5h2l6 14M7.6 13.5h8.8M3.5 19h4M16.5 19h4',
  plus: 'M12 5v14M5 12h14',
  close: 'M7 7l10 10M17 7L7 17',
  down: 'M7 10l5 5 5-5',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  folder: 'M3.5 7A1.5 1.5 0 0 1 5 5.5h4l2 2.5h8A1.5 1.5 0 0 1 20.5 9.5v8A1.5 1.5 0 0 1 19 19H5a1.5 1.5 0 0 1-1.5-1.5z',
  lock: 'M6 11h12v8.5H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3',
  shield: 'M12 3.5l7 2.5v5.5c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6zM9 12l2.2 2.2L15.2 10',
  again: 'M19 12a7 7 0 1 1-2-4.9M19 4v4h-4',
  arrow: 'M5 12h14M13 6l6 6-6 6',
} as const;
export type IconName = keyof typeof PATHS;
export const Icon = ({ name, size = 18 }: { name: IconName; size?: number }) => (
  <svg className="icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={PATHS[name]} /></svg>
);
export const Cat = ({ size }: { size: number }) => (
  <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true"><rect width="64" height="64" rx="14" fill="#ff385c" /><path d="M14 16l8 9h20l8-9v22c0 9-8 14-18 14s-18-5-18-14z" fill="white" /><circle cx="25" cy="36" r="3" fill="#ff385c" /><circle cx="39" cy="36" r="3" fill="#ff385c" /><path d="M29 43h6l-3 3z" fill="#ff385c" /></svg>
);
