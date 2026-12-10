/**
 * Retrying of the requests that failed for a temporary reason.
 *
 * The network of a laptop drops from time to time and Google throttles the
 * requests when there are too many of them. Both look the same to the caller:
 * the request did not deliver the file. A second try a moment later usually
 * works, so the failures of that kind are worth another attempt.
 */

const TRANSIENT = [
  /ENOTFOUND/i,
  /EAI_AGAIN/i,
  /ECONNRESET/i,
  /ECONNREFUSED/i,
  /ETIMEDOUT/i,
  /EPIPE/i,
  /EHOSTUNREACH/i,
  /ENETUNREACH/i,
  /socket hang up/i,
  /fetch failed/i,
  /network error/i,
  /net::ERR_(?:CONNECTION|NAME_NOT_RESOLVED|INTERNET_DISCONNECTED|ADDRESS_UNREACHABLE)/i,
  /Too Many Requests/i,
  /HTTP 5\d\d/i,
];

/** True when the error is worth another try. */
export function isTransientError(error) {
  const message = String(error?.message || error || '');
  return TRANSIENT.some((pattern) => pattern.test(message));
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Runs an action and repeats it while it fails for a temporary reason.
 *
 * @param {(attempt: number) => Promise<any>} action
 * @param {{attempts?: number, delayMs?: number, factor?: number,
 *          onRetry?: (error: Error, attempt: number) => void}} options
 */
export async function withRetry(action, { attempts = 3, delayMs = 1000, factor = 2, onRetry } = {}) {
  let lastError;

  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      // eslint-disable-next-line no-await-in-loop
      return await action(attempt);
    } catch (error) {
      lastError = error;
      if (attempt >= attempts || !isTransientError(error)) throw error;
      if (onRetry) onRetry(error, attempt);
      // eslint-disable-next-line no-await-in-loop
      await sleep(delayMs * factor ** (attempt - 1));
    }
  }

  throw lastError;
}
