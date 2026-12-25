// US0261: Minimal HTTP error used by the auth guards.
// Adapted from GridSight's HttpError (gridsight/src/http/router.mjs, US0095).

/**
 * An error carrying an HTTP status code.
 */
export class HttpError extends Error {
  /**
   * @param {number} status HTTP status code
   * @param {string} message human readable message
   */
  constructor(status, message) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
  }
}

export default HttpError;
