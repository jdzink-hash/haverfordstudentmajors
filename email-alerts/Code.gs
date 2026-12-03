/**
 * FordFutures email alerts, run by Google Apps Script from a Google Sheet.
 *
 * - The site's "Email me new matches" button posts a student's email, majors
 *   and interests here. New subscribers get a confirmation email first.
 * - Once a day, sendNewMatches() checks the live site for listings it hasn't
 *   seen before and emails each confirmed subscriber the ones that match them.
 *
 * Setup steps are in SETUP.md next to this file.
 */

const SITE_URL = "https://jdzink-hash.github.io/haverfordstudentmajors/";
const SEND_HOUR = 8; // Daily digest goes out around this hour (the Sheet's time zone).

const SUBSCRIBERS = "Subscribers";
const SEEN = "Seen listings";
const HEADERS = ["Email", "Majors", "Interests", "Confirmed", "Token", "Updated"];
const COL = { email: 1, majors: 2, interests: 3, confirmed: 4, token: 5, updated: 6 };
const RESEND_MINUTES = 10; // Don't resend a confirmation email more often than this.

// ---------- One-time setup (run from the editor) ----------

function setup() {
  const ss = SpreadsheetApp.getActive();
  const subs = ss.getSheetByName(SUBSCRIBERS) || ss.insertSheet(SUBSCRIBERS);
  if (subs.getLastRow() === 0) subs.appendRow(HEADERS);
  const seen = ss.getSheetByName(SEEN) || ss.insertSheet(SEEN);
  if (seen.getLastRow() === 0) seen.appendRow(["Listing ID", "First seen"]);

  // Everything already on the site counts as seen, so the first digest only has new listings.
  markSeen(loadSite().OPPORTUNITIES.map((o) => o.id));

  ScriptApp.getProjectTriggers()
    .filter((t) => t.getHandlerFunction() === "sendNewMatches")
    .forEach((t) => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger("sendNewMatches").timeBased().everyDays(1).atHour(SEND_HOUR).create();
}

// ---------- Signups from the site ----------

function doPost(e) {
  rememberWebAppUrl();
  const p = e.parameter;
  const email = cleanEmail(p.email);
  if (!email) return text("Invalid email");

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const sheet = sheetNamed(SUBSCRIBERS);
    const sub = findSubscriber(email);

    if (p.action === "unsubscribe") {
      if (sub) sheet.deleteRow(sub.row);
      return text("ok");
    }
    if (p.action !== "subscribe") return text("Unknown action");

    const majors = cleanList(p.majors).join("; ");
    const interests = cleanList(p.interests).join("; ");
    const now = new Date();
    if (sub) {
      sheet.getRange(sub.row, COL.majors, 1, 2).setValues([[majors, interests]]);
      const recent = sub.updated instanceof Date && now - sub.updated < RESEND_MINUTES * 60000;
      if (!sub.confirmed && !recent) sendConfirmation(email, sub.token);
      sheet.getRange(sub.row, COL.updated).setValue(now);
    } else {
      const token = Utilities.getUuid();
      sheet.appendRow([email, majors, interests, false, token, now]);
      sendConfirmation(email, token);
    }
    return text("ok");
  } finally {
    lock.releaseLock();
  }
}

// ---------- Confirm / unsubscribe links in emails ----------

function doGet(e) {
  const p = e.parameter;
  const sub = findSubscriber(cleanEmail(p.email));
  if (!sub || !p.token || sub.token !== p.token) {
    return page("This link has expired", "Turn on email alerts again from My Profile on FordFutures.");
  }
  if (p.action === "confirm") {
    sheetNamed(SUBSCRIBERS).getRange(sub.row, COL.confirmed).setValue(true);
    return page("You're subscribed!", "You'll get an email when a new FordFutures listing matches your majors or interests.");
  }
  if (p.action === "unsubscribe") {
    sheetNamed(SUBSCRIBERS).deleteRow(sub.row);
    return page("You're unsubscribed", "You won't get any more FordFutures alerts. You can turn them back on anytime from My Profile.");
  }
  return page("FordFutures email alerts", "");
}

// ---------- Daily digest (runs on a timer) ----------

function sendNewMatches() {
  const site = loadSite();
  const seen = new Set(readSeen());
  const fresh = site.OPPORTUNITIES.filter((o) => !seen.has(o.id));
  if (!fresh.length) return;

  const today = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), "yyyy-MM-dd");
  const open = fresh.filter((o) => !/^\d{4}-\d{2}-\d{2}$/.test(o.deadline) || o.deadline >= today);
  const patterns = interestPatterns(site.INTERESTS);

  subscribers().filter((s) => s.confirmed).forEach((s) => {
    const matches = open
      .map((o) => ({ o, why: matchReason(o, s, patterns) }))
      .filter((m) => m.why);
    if (!matches.length) return;
    if (MailApp.getRemainingDailyQuota() < 1) {
      console.warn(`Daily email quota reached; ${s.email} was skipped.`);
      return;
    }
    sendDigest(s, matches);
  });

  markSeen(fresh.map((o) => o.id));
}

// Run from the editor to email yourself a sample digest of the newest open
// listings. It doesn't change the Sheet or affect real subscribers.
function sendTestDigest() {
  const site = loadSite();
  const today = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), "yyyy-MM-dd");
  const newest = site.OPPORTUNITIES
    .filter((o) => !/^\d{4}-\d{2}-\d{2}$/.test(o.deadline) || o.deadline >= today)
    .sort((a, b) => (b.added || "").localeCompare(a.added || ""))
    .slice(0, 3);
  const me = Session.getEffectiveUser().getEmail();
  sendDigest({ email: me, token: "test" }, newest.map((o) => ({ o, why: "Test email: newest listing on FordFutures" })));
  console.log(`Sent a test digest with ${newest.length} listings to ${me}.`);
}

// ---------- Matching (mirrors app.js on the site) ----------

function interestPatterns(interests) {
  const out = {};
  Object.keys(interests).forEach((interest) => {
    const escaped = interests[interest].map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
    out[interest] = new RegExp(`(^|[^a-z0-9])(${escaped.join("|")})(?![a-z0-9])`, "i");
  });
  return out;
}

function matchReason(o, sub, patterns) {
  const major = sub.majors.find((m) => o.majors.includes(m));
  if (major) return `Matches your major: ${major}`;
  const text = [o.title, o.organization, o.type, o.description].join(" ");
  const interest = sub.interests.find((i) => patterns[i] && patterns[i].test(text));
  return interest ? `Matches your interest: ${interest}` : "";
}

// ---------- Emails ----------

function sendConfirmation(email, token) {
  const link = linkFor("confirm", email, token);
  MailApp.sendEmail({
    to: email,
    name: "FordFutures",
    subject: "Confirm your FordFutures email alerts",
    htmlBody: shell(`
      <h1 style="${H1}">Confirm your email alerts</h1>
      <p>You asked FordFutures to email you when a new opportunity matches your majors or interests.</p>
      <p><a href="${link}" style="${BUTTON}">Confirm alerts</a></p>
      <p style="${MUTED}">If you didn't ask for this, ignore this email and you won't hear from us.</p>`),
  });
}

function sendDigest(sub, matches) {
  const items = matches.map(({ o, why }) => `
    <div style="border:1px solid #dcd7cf;border-left:5px solid #8b1e2b;padding:14px 16px;margin:0 0 12px;background:#fff">
      <div style="font-size:12px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:#6b1520">${esc(o.type)} · ${esc(deadlineText(o))}</div>
      <div style="font-family:Georgia,serif;font-size:18px;font-weight:700;margin:6px 0 2px">
        ${o.link ? `<a href="${esc(o.link)}" style="color:#1c1c1c">${esc(o.title)}</a>` : esc(o.title)}
      </div>
      <div style="color:#6b6b6b;font-weight:600">${esc(o.organization)}</div>
      <div style="margin-top:8px;font-size:14px;color:#2e6b3f;font-weight:700">${esc(why)}</div>
    </div>`).join("");

  MailApp.sendEmail({
    to: sub.email,
    name: "FordFutures",
    subject: matches.length === 1
      ? `New on FordFutures: ${matches[0].o.title}`
      : `${matches.length} new FordFutures opportunities for you`,
    htmlBody: shell(`
      <h1 style="${H1}">New opportunities for you</h1>
      <p>These were just added to FordFutures and match your profile.</p>
      ${items}
      <p><a href="${SITE_URL}" style="${BUTTON}">See all opportunities</a></p>
      <p style="${MUTED}">You're getting this because you turned on email alerts in My Profile.
        <a href="${linkFor("unsubscribe", sub.email, sub.token)}" style="color:#6b6b6b">Unsubscribe</a></p>`),
  });
}

const H1 = "font-family:Georgia,serif;font-size:24px;color:#1c1c1c;margin:0 0 12px";
const BUTTON = "display:inline-block;background:#8b1e2b;color:#fff;padding:10px 18px;font-weight:700;text-decoration:none;border-radius:4px";
const MUTED = "font-size:13px;color:#6b6b6b";

function shell(body) {
  return `<div style="background:#f7f4ee;padding:24px;font-family:Arial,Helvetica,sans-serif;color:#333;line-height:1.5">
    <div style="max-width:600px;margin:0 auto">
      <div style="font-family:Georgia,serif;font-size:24px;font-weight:700;color:#1c1c1c;border-bottom:4px solid #8b1e2b;padding-bottom:10px;margin-bottom:18px">
        Ford<span style="color:#8b1e2b">Futures</span>
      </div>
      ${body}
    </div>
  </div>`;
}

function deadlineText(o) {
  if (o.deadline === "rolling") return "Rolling deadline";
  if (o.deadline === "tbd") return "Deadline TBA";
  const [y, m, d] = o.deadline.split("-").map(Number);
  return "Deadline " + Utilities.formatDate(new Date(y, m - 1, d), Session.getScriptTimeZone(), "MMM d, yyyy");
}

function linkFor(action, email, token) {
  const base = PropertiesService.getScriptProperties().getProperty("WEB_APP_URL") || ScriptApp.getService().getUrl();
  return `${base}?action=${action}&email=${encodeURIComponent(email)}&token=${token}`;
}

// Inside a web app request, getUrl() is the public /exec address. Save it so
// emails sent later from the daily timer link to the same place.
function rememberWebAppUrl() {
  const url = ScriptApp.getService().getUrl();
  if (url && /\/exec$/.test(url)) PropertiesService.getScriptProperties().setProperty("WEB_APP_URL", url);
}

// ---------- Site data ----------

// The site's data files are plain JavaScript that define MAJORS, INTERESTS and
// OPPORTUNITIES, so run them and pick those out.
function loadSite() {
  const get = (path) => UrlFetchApp.fetch(`${SITE_URL}${path}?v=${Date.now()}`).getContentText();
  const code = `${get("data/majors.js")}\n${get("data/opportunities.js")}\nreturn { MAJORS, INTERESTS, OPPORTUNITIES };`;
  return new Function(code)();
}

// ---------- Sheet helpers ----------

function sheetNamed(name) {
  const sheet = SpreadsheetApp.getActive().getSheetByName(name);
  if (!sheet) throw new Error(`Missing "${name}" sheet. Run setup() first.`);
  return sheet;
}

function subscribers() {
  return sheetNamed(SUBSCRIBERS).getDataRange().getValues().slice(1).map((r, i) => ({
    row: i + 2,
    email: String(r[COL.email - 1]),
    majors: splitList(r[COL.majors - 1]),
    interests: splitList(r[COL.interests - 1]),
    confirmed: r[COL.confirmed - 1] === true,
    token: String(r[COL.token - 1]),
    updated: r[COL.updated - 1],
  }));
}

function findSubscriber(email) {
  return email ? subscribers().find((s) => s.email === email) : undefined;
}

function readSeen() {
  return sheetNamed(SEEN).getDataRange().getValues().slice(1).map((r) => String(r[0]));
}

function markSeen(ids) {
  const seen = new Set(readSeen());
  const now = new Date();
  const rows = ids.filter((id) => !seen.has(id)).map((id) => [id, now]);
  if (rows.length) {
    const sheet = sheetNamed(SEEN);
    sheet.getRange(sheet.getLastRow() + 1, 1, rows.length, 2).setValues(rows);
  }
}

function cleanEmail(value) {
  const email = String(value || "").trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 254 ? email : "";
}

function cleanList(value) {
  return String(value || "").split("|").map((s) => s.trim()).filter(Boolean).slice(0, 20).map((s) => s.slice(0, 80));
}

function splitList(value) {
  return String(value || "").split(";").map((s) => s.trim()).filter(Boolean);
}

function esc(value) {
  return String(value == null ? "" : value)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function text(message) {
  return ContentService.createTextOutput(message);
}

function page(title, message) {
  return HtmlService.createHtmlOutput(shell(`<h1 style="${H1}">${esc(title)}</h1><p>${esc(message)}</p>
    <p><a href="${SITE_URL}" style="${BUTTON}">Go to FordFutures</a></p>`)).setTitle(title);
}
