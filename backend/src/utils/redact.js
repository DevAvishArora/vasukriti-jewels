/**
 * Removes secrets from text that goes into logs. A request URL can carry a one-time token
 * (GET /api/auth/verify-email/<token>, or ?token= on any route); logs keep the route, not the token.
 * Guest order links carry their token after '#', which no browser sends (utils/guestAccess.js).
 */
const redactUrl = (url) =>
  typeof url === 'string'
    ? url
        .replace(/(\/verify-email\/)[^/?#\s]+/gi, '$1[redacted]')
        .replace(/([?&](?:token|accessToken|refreshToken|credential|signature)=)[^&#\s]*/gi, '$1[redacted]')
    : url;

module.exports = { redactUrl };
