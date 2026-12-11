export type ToPhone = { t: string; [k: string]: unknown };
declare global { interface Window { ReactNativeWebView?: { postMessage(s: string): void }; NC?: { receive(json: string): void } } }
export const post = (m: ToPhone) => { const s = JSON.stringify(m); if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(s); else window.parent?.postMessage(s, '*'); };
