import { onCLS, onINP, onLCP, type Metric } from 'web-vitals';

interface WebVitalsOptions {
  dev: boolean;
  /** Where production metrics are sent. Nothing is measured or sent when unset. */
  url?: string;
}

type Reporter = (metric: Metric) => void;

/** Picks what happens to each metric, or null when there is nowhere to report it. */
export function createReporter({ dev, url }: WebVitalsOptions): Reporter | null {
  if (dev) {
    return ({ name, value, rating }) => console.log(`[web-vitals] ${name}`, value, rating);
  }
  if (!url) return null;

  return ({ name, value, delta, rating, id, navigationType }) => {
    // Named fields only: `entries` holds DOM nodes, and page URLs can hold trade IDs.
    // A string body goes as text/plain, so a cross-origin endpoint needs no CORS preflight.
    navigator.sendBeacon(url, JSON.stringify({ name, value, delta, rating, id, navigationType }));
  };
}

/** Starts reporting LCP, INP and CLS: to the console in dev, to `url` in production. */
export function startWebVitals(options: WebVitalsOptions): void {
  const report = createReporter(options);
  if (!report) return;

  // By default a metric reports once it is final, often only when the page is hidden.
  // In dev, report every change so values show up while you use the page.
  const reportOptions = { reportAllChanges: options.dev };
  onLCP(report, reportOptions);
  onINP(report, reportOptions);
  onCLS(report, reportOptions);
}
