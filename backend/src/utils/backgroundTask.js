const logger = require('./logger');

/**
 * Runs a task without making the HTTP response wait for it (for example an email send).
 * A failure is logged under `label` and never reaches the caller.
 * @param {string} label
 * @param {() => Promise<unknown>} task
 * @returns {Promise<void>} settles when the task ends; request handlers do not await it
 */
const runInBackground = (label, task) =>
  Promise.resolve()
    .then(task)
    .then(
      () => undefined,
      (error) => {
        logger.error(`${label} failed: ${error?.message || error}`);
      }
    );

module.exports = { runInBackground };
