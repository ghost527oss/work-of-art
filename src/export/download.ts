// @node: F9.7
// @node: F16.11 (downloadBytes: the same rules for a binary file such as the .zip)
// The small browser download helper. Never throws and never navigates. Object URLs are released.
export interface DownloadDeps {
  Blob: typeof Blob;
  URL: { createObjectURL(b: Blob): string; revokeObjectURL(u: string): void };
  document: Pick<Document, 'createElement'> & { body: { appendChild(n: Node): unknown; removeChild(n: Node): unknown } };
  setTimeout(fn: () => void, ms: number): unknown;
}

export function createDownloader(deps: DownloadDeps) {
  const urls = new Set<string>();
  const timers = new Set<string>();
  const release = (u: string) => { if (urls.delete(u)) { try { deps.URL.revokeObjectURL(u); } catch { /* ignore */ } } };
  const save = (name: string, blob: Blob): boolean => {
    try {
      const url = deps.URL.createObjectURL(blob);
      urls.add(url);
      const a = deps.document.createElement('a');
      a.href = url;
      a.download = name;
      a.rel = 'noopener';
      deps.document.body.appendChild(a);
      try { a.click(); } finally { try { deps.document.body.removeChild(a); } catch { /* already gone */ } }
      timers.add(url);
      deps.setTimeout(() => { timers.delete(url); release(url); }, 10_000);
      return true;
    } catch {
      for (const u of [...urls]) if (!timers.has(u)) release(u);
      return false;
    }
  };
  return {
    /** Binary download (for example a .zip). */
    downloadBytes(name: string, bytes: Uint8Array, type = 'application/zip'): boolean {
      try { return save(name, new deps.Blob([bytes as BlobPart], { type })); } catch { return false; }
    },
    download(name: string, text: string, type = 'text/plain'): boolean {
      try {
        const url = deps.URL.createObjectURL(new deps.Blob([text], { type: `${type};charset=utf-8` }));
        urls.add(url);
        const a = deps.document.createElement('a');
        a.href = url;
        a.download = name;
        a.rel = 'noopener';
        deps.document.body.appendChild(a);
        try { a.click(); } finally { try { deps.document.body.removeChild(a); } catch { /* already gone */ } }
        timers.add(url);
        deps.setTimeout(() => { timers.delete(url); release(url); }, 10_000);
        return true;
      } catch {
        // release a URL made before the failure
        for (const u of [...urls]) if (!timers.has(u)) release(u);
        return false;
      }
    },
    dispose() { for (const u of [...urls]) release(u); },
  };
}

export function browserDownloader() {
  return createDownloader({ Blob, URL, document, setTimeout: (fn, ms) => setTimeout(fn, ms) });
}
