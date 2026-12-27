/** What people call the program that shows their files. */
export const onMac = globalThis.window?.kitty?.platform !== 'win32';
export const FINDER = onMac ? 'Finder' : 'File Explorer';

export function bytes(n: number): string {
  if (n < 1000) return `${n} bytes`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let v = n / 1000; // as the Finder counts
  let i = 0;
  while (v >= 999.5 && i < units.length - 1) {
    v /= 1000;
    i++;
  }
  return `${i === 0 || v >= 100 ? Math.round(v) : v.toFixed(1)} ${units[i]}`;
}
export const count = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;
export function timeLeft(ms: number): string {
  const s = ms / 1000;
  if (s < 50) return 'less than a minute left';
  const min = Math.round(s / 60);
  if (min < 60) return `about ${count(min, 'minute')} left`;
  const h = Math.floor(min / 60);
  const m = Math.round((min % 60) / 5) * 5;
  return `about ${h} h${m ? ` ${m} min` : ''} left`;
}
export const folderName = (path: string) => path.split(/[\\/]/).filter(Boolean).pop() ?? path;
