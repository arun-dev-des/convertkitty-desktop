import { contextBridge, ipcRenderer, webUtils } from 'electron';
import type { Bridge, JobUpdate, ScanResult } from '../types.ts';

const on = <T,>(channel: string, listener: (value: T) => void) => {
  const fn = (_event: unknown, value: T) => listener(value);
  ipcRenderer.on(channel, fn);
  return () => void ipcRenderer.off(channel, fn);
};
const bridge: Bridge = {
  platform: process.platform,
  settings: () => ipcRenderer.invoke('settings'),
  saveSettings: (settings) => ipcRenderer.send('save-settings', settings),
  addDropped: (files) => ipcRenderer.invoke('add', files.map((f) => webUtils.getPathForFile(f))),
  choose: (folder) => ipcRenderer.invoke('choose', folder),
  chooseDestination: () => ipcRenderer.invoke('choose-destination'),
  freeSpace: (destination) => ipcRenderer.invoke('free-space', destination),
  start: (request) => ipcRenderer.send('start', request),
  pause: (paused) => ipcRenderer.send('pause', paused),
  stop: () => ipcRenderer.send('stop'),
  forget: (ids) => ipcRenderer.send('forget', ids),
  thumbnail: (id) => ipcRenderer.invoke('thumbnail', id),
  showInFinder: (ids) => ipcRenderer.send('show', ids),
  open: (id) => ipcRenderer.send('open', id),
  preview: (id) => ipcRenderer.send('preview', id),
  dragOut: (ids) => ipcRenderer.send('drag-out', ids),
  onJobs: (listener) => on<JobUpdate[]>('jobs', listener),
  onAdded: (listener) => on<ScanResult>('added', listener),
  onCommand: (listener) => on<string>('command', listener),
};
contextBridge.exposeInMainWorld('kitty', bridge);
