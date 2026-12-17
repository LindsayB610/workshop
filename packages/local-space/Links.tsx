import type { Link } from './model';
import { isSafeHttps } from './model';

/** Never put an edition URL into the webview's navigation or prefetch path. */
export function Links({ links, open }: {links: Link[]; open: (url: string) => void}) {
  if (!links.length) return null;
  return <span className="ls-links">{links.map(({ label, url }, index) =>
    isSafeHttps(url)
      ? <button type="button" className="ls-source" key={index} onClick={() => open(url)}>{label}</button>
      : <span className="ls-unsupported" key={index}>{label} (unavailable in Workshop)</span>
  )}</span>;
}
