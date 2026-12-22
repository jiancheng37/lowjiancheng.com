/* ──────────────────────────────────────────────────────────────────────────
   If the piano can't be drawn (no WebGL: a locked-down work laptop, a remote
   desktop, a blocked graphics card) or breaks, the site's words show instead:
   the text version that's always in public/index.html, brought into view,
   with the thoughts written out under it so its links have somewhere to go.
   ────────────────────────────────────────────────────────────────────────── */

import React from 'react';
import { SheetBody, slugOf } from './piano/Sheet';
import { THOUGHTS } from './piano/thoughts';
import { useContentVersion } from './piano/liveContent';

const Written: React.FC = () => {
  useContentVersion();
  return (
    <div className="text-thoughts">
      {THOUGHTS.filter((t) => !t.hidden && !t.soon).map((t) => (
        <article key={slugOf(t)} id={`thoughts/${slugOf(t)}`}>
          <h2>{t.title}</h2>
          <p>{t.date}</p>
          <SheetBody body={t.body} colour dot={1} />
        </article>
      ))}
    </div>
  );
};

export class TextFallback extends React.Component<{ children: React.ReactNode }, { broken: boolean }> {
  state = { broken: false };

  static getDerivedStateFromError() {
    return { broken: true };
  }

  componentDidCatch() {
    document.documentElement.classList.add('is-text-only');
    /* its links are kept out of the tab order while it's out of sight */
    document.querySelectorAll('main.text-only a').forEach((a) => a.removeAttribute('tabindex'));
  }

  render() {
    return this.state.broken ? <Written /> : this.props.children;
  }
}
