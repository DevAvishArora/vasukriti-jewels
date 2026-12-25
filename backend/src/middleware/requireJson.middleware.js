/**
 * Refuses a request whose body is not JSON (415), for routes that act without a login.
 *
 * A page on another site can make a browser send a form (urlencoded, multipart or text/plain) to
 * the API without asking first; it cannot send Content-Type: application/json without a CORS
 * preflight, which the allow-list (config/cors.js) refuses. Requiring JSON therefore keeps such
 * routes out of reach of cross-site forms, on top of the allow-list itself. Requests without a
 * body (GET, HEAD, OPTIONS) pass.
 */
const requireJson = (req, res, next) => {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  if (req.is('application/json')) return next();
  return res.status(415).json({ success: false, message: 'Send the request as JSON (Content-Type: application/json).' });
};

module.exports = { requireJson };
