/** B07: web pages that may be shown inside a note. Only these hosts, always as their embed address, never an address typed in by hand. */
export interface WebEmbed { url: string; provider: string; link: string }

export const EMBED_HOSTS = ['https://www.youtube-nocookie.com', 'https://player.vimeo.com', 'https://www.loom.com', 'https://www.google.com'];

export function toEmbed(input: string): WebEmbed | null {
  let u: URL;
  try { u = new URL(input.trim()); } catch { return null; }
  if (u.protocol !== 'https:') return null;
  const host = u.hostname.replace(/^www\./, '').replace(/^m\./, '');
  const yt = (id: string | null | undefined) => (id && /^[\w-]{11}$/.test(id) ? { url: `https://www.youtube-nocookie.com/embed/${id}`, provider: 'YouTube', link: `https://www.youtube.com/watch?v=${id}` } : null);
  if (host === 'youtube.com') {
    if (u.pathname === '/watch') return yt(u.searchParams.get('v'));
    const m = /^\/(?:shorts|embed|live)\/([\w-]{11})$/.exec(u.pathname); return m ? yt(m[1]) : null;
  }
  if (host === 'youtu.be') return yt(u.pathname.slice(1));
  if (host === 'vimeo.com') { const m = /^\/(\d{5,12})$/.exec(u.pathname); return m ? { url: `https://player.vimeo.com/video/${m[1]}`, provider: 'Vimeo', link: `https://vimeo.com/${m[1]}` } : null; }
  if (host === 'loom.com') { const m = /^\/(?:share|embed)\/([0-9a-f]{32})$/.exec(u.pathname); return m ? { url: `https://www.loom.com/embed/${m[1]}`, provider: 'Loom', link: `https://www.loom.com/share/${m[1]}` } : null; }
  if (host === 'google.com' && u.pathname === '/maps/embed' && u.search.length > 1 && u.search.length < 1500) return { url: `https://www.google.com/maps/embed${u.search}`, provider: 'Google Maps', link: `https://www.google.com/maps/embed${u.search}` };
  return null;
}
const EMBED_RES = [/^https:\/\/www\.youtube-nocookie\.com\/embed\/[\w-]{11}$/, /^https:\/\/player\.vimeo\.com\/video\/\d{5,12}$/, /^https:\/\/www\.loom\.com\/embed\/[0-9a-f]{32}$/, /^https:\/\/www\.google\.com\/maps\/embed\?[^\s"'<>]{1,1500}$/];
/** Checks an address read back from a saved note, so a hand-edited or synced note cannot smuggle in another host. */
export const isEmbedUrl = (url: unknown): url is string => typeof url === 'string' && EMBED_RES.some((r) => r.test(url));
