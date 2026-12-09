/** Basic per-IP rate limits (requests per window). Tuned for a single-node deployment. */
export const RATE_LIMIT_WINDOW_MS = 60_000;
export const DEFAULT_REQUESTS_PER_WINDOW = 300;
/** Credential endpoints get a much lower budget to slow down password guessing. */
export const AUTH_REQUESTS_PER_WINDOW = 20;
