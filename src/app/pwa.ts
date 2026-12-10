import { setUpdateReady } from '../state/actions';
import { hasUnsavedWrites } from '../state/actions';

interface InstallEvent extends Event { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> }
let deferred: InstallEvent | null = null;
const subs = new Set<() => void>();
export const onInstallChange = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
export const canInstall = () => deferred !== null;
export const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true;

export async function promptInstall() {
  if (!deferred) return;
  await deferred.prompt();
  await deferred.userChoice;
  deferred = null;
  subs.forEach((f) => f());
}

let waiting: ServiceWorker | null = null;

export function applyUpdate() {
  const go = () => { waiting?.postMessage('SKIP_WAITING'); };
  // Never reload while a write is still in flight.
  if (hasUnsavedWrites()) setTimeout(go, 800); else go();
}

export function registerPwa() {
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e as InstallEvent; subs.forEach((f) => f()); });
  window.addEventListener('appinstalled', () => { deferred = null; subs.forEach((f) => f()); });
  if (!('serviceWorker' in navigator) || !import.meta.env.PROD) return;
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').then((reg) => {
      const watch = (sw: ServiceWorker | null) => {
        if (!sw) return;
        sw.addEventListener('statechange', () => {
          if (sw.state === 'installed' && navigator.serviceWorker.controller) { waiting = sw; setUpdateReady(true); }
        });
      };
      if (reg.waiting && navigator.serviceWorker.controller) { waiting = reg.waiting; setUpdateReady(true); }
      reg.addEventListener('updatefound', () => watch(reg.installing));
    }).catch(() => { /* offline support is a bonus; the app still works */ });
    let reloaded = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (!reloaded) { reloaded = true; location.reload(); } });
  });
}
