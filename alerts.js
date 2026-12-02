// Email alerts: signed-in students can ask to be emailed when a new listing
// matches their majors or interests. Signups go to a Google Apps Script web app
// (see email-alerts/SETUP.md), which keeps subscribers in a Google Sheet and
// sends a daily digest of new matches.

const Alerts = (function () {
  "use strict";

  // Paste the Apps Script web app URL here (Deploy > Manage deployments).
  // While it's empty, the profile shows that alerts are coming soon.
  const WEB_APP_URL = "https://script.google.com/macros/s/AKfycbzof3WsVaNTxmQLUWntLbqx2JlJ7eY3JYVOGjwaJ2G8gda30y026-oqPB5A6UKWx6gk/exec";

  async function send(action, profile) {
    const body = new URLSearchParams({
      action,
      email: profile.email,
      majors: profile.majors.join("|"),
      interests: profile.interests.join("|"),
    });
    // Apps Script doesn't allow cross-site reads, so the reply can't be read,
    // but a network failure still throws.
    await fetch(WEB_APP_URL, { method: "POST", mode: "no-cors", body });
  }

  return {
    enabled: !!WEB_APP_URL,
    subscribe: (profile) => send("subscribe", profile),
    unsubscribe: (profile) => send("unsubscribe", profile),
  };
})();
