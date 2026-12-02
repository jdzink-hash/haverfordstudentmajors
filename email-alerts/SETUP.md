# Setting up FordFutures email alerts

Students who turn on **Email me new matches** in My Profile get a daily email when a new listing matches their majors or interests. A Google Sheet stores who signed up, and a script attached to it sends the emails from your Google account.

This takes about 10 minutes and is free.

## Before you start

Use the Google account you want the emails to come **from**. A Haverford (Google Workspace) account can send about 1,500 emails a day. A personal Gmail account can send about 100 a day, which is enough for roughly 100 subscribers.

## 1. Create the Google Sheet

1. Go to [sheets.new](https://sheets.new) to make a new Google Sheet.
2. Name it something like **FordFutures Email Alerts**.

## 2. Add the script

1. In the Sheet, click **Extensions → Apps Script**.
2. Delete everything in the `Code.gs` editor.
3. Open [`email-alerts/Code.gs`](Code.gs) from this project, copy all of it, and paste it in.
4. Click the **Save** icon (💾).

## 3. Run setup once

1. In the function menu at the top (next to **Debug**), choose **setup**, then click **Run**.
2. Google asks for permission. Click **Review permissions**, choose your account, then **Advanced → Go to (project name) → Allow**. This lets the script read the Sheet, check the FordFutures site and send email as you.
3. Go back to the Sheet. You should see two new tabs: **Subscribers** and **Seen listings**. "Seen listings" is filled with every listing currently on the site, so nobody gets emailed about old listings.

Setup also schedules the daily check for around **8 AM**. To change the time, edit `SEND_HOUR` at the top of the script and run **setup** again.

## 4. Publish it as a web app

1. In Apps Script, click **Deploy → New deployment**.
2. Click the gear icon next to "Select type" and choose **Web app**.
3. Set:
   - **Execute as:** Me
   - **Who has access:** Anyone
4. Click **Deploy** and copy the **Web app URL**. It looks like `https://script.google.com/macros/s/…/exec`.

"Anyone" only lets the site send signups to the script. Subscriber emails stay private in your Sheet.

## 5. Connect the site

Paste the web app URL into `alerts.js`:

```js
const WEB_APP_URL = "https://script.google.com/macros/s/…/exec";
```

Then push to GitHub. You can also just send Claude the URL.

## 6. Test it

1. On FordFutures, sign in, pick a major or interests, and click **Save profile**.
2. Under **Email alerts**, click **Email me new matches**.
3. Check your inbox for **Confirm your FordFutures email alerts** and click **Confirm alerts**. In the Sheet, your row's **Confirmed** column turns `TRUE`.
4. The next time a matching listing is added to the site, you'll get it in the next morning's email. To try it right away, delete a matching listing's row from **Seen listings**, then in Apps Script choose **sendNewMatches** and click **Run**.

## Good to know

- **How matching works:** a listing matches if it's tagged with one of the student's majors, or if its title, organization or description mentions one of their interests. This is the same as the "For your interest" tags on the site. Listings whose deadline has already passed are skipped.
- **Only new listings are sent,** once each. A listing counts as new the first time the daily check sees it on the live site.
- **If you edit the script later,** click **Deploy → Manage deployments**, then the pencil icon, choose **Version: New version** and click **Deploy**. The URL stays the same.
- **To see or remove subscribers,** open the **Subscribers** tab. Deleting a row unsubscribes that person. Every email also has an **Unsubscribe** link.
- **New signups must confirm** by email before they get alerts, so nobody can sign up someone else's address.
