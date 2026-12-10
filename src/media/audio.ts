/** Length in seconds of an audio file, or null if the browser cannot read it. */
export function audioDuration(blob: Blob): Promise<number | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(blob);
    const a = new Audio();
    const done = (v: number | null) => { URL.revokeObjectURL(url); resolve(v); };
    a.preload = 'metadata';
    a.onloadedmetadata = () => {
      if (Number.isFinite(a.duration)) return done(a.duration);
      // Recorded WebM often reports Infinity until the end is reached: seek far ahead to make it report.
      a.onseeked = () => done(Number.isFinite(a.duration) ? a.duration : null);
      a.currentTime = 1e9;
    };
    a.onerror = () => done(null);
    a.src = url;
    setTimeout(() => done(null), 8000);
  });
}
