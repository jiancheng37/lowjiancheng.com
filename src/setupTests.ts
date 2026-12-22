/* what jsdom leaves out. Asking for less motion makes every animation land at once */
class Watcher {
  observe() {}
  unobserve() {}
  disconnect() {}
}
if (typeof window !== 'undefined') {
  window.matchMedia = ((query: string) => ({ matches: /reduced-motion/.test(query), media: query })) as never;
  window.ResizeObserver = Watcher as never;
  window.IntersectionObserver = Watcher as never;
}

export {};
