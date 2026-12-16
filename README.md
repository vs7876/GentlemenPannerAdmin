# Gentlemen Paneer admin

A phone and laptop page for the paneer orders. It shows active orders from Prestige Elysian, Prestige Notting Hill, and Sparkle Realty, and you mark each one delivered or paid. It also records expenses and shows what you collected and spent for a day, a month, or any date range.

The record lives in Google Sheets. The three resident pages already save orders there, and this page reads those same rows. A text file on one computer would not show up on your phone. When you want a file as well, Reports has Download orders and Download expenses.

Collected money is an order you marked **Paid**. A resident's own "I paid" tick is only a hint on the card. It does not count as income until you confirm it. An order stays under Active until you have marked both Delivered and Paid. Done keeps those completed orders.

## 1. Create the admin sheet

Use the same Google account that owns the three order sheets. Create a **new** sheet, for example "Gentlemen Paneer Admin". Do not paste this script into an order sheet.

1. Choose **Extensions → Apps Script**.
2. Replace the sample code with [`google-apps-script/Code.gs`](google-apps-script/Code.gs).
3. Save. Choose the function **setup** and press **Run**. Allow access to your spreadsheets.
4. Come back to the sheet. The script adds Societies, Expenses, and Settings tabs.

On **Societies**, paste each order sheet link into Spreadsheet ID, or paste only the long ID. In a sheet URL it is the text between `/d/` and `/edit`. You can paste the whole link. The three rows are Prestige Elysian, Prestige Notting Hill, and Sparkle Realty.

On **Settings**, replace `CHANGE-ME` with a private PIN of at least 4 characters. A short phrase is better than four digits.

The first time the page loads orders, it adds three columns on each order sheet: Delivered, Payment confirmed, and Status updated (IST). Resident ordering is unchanged.

## 2. Publish the script

1. Choose **Deploy → New deployment**.
2. Click the gear and choose **Web app**.
3. Set **Execute as** to **Me**, and **Who has access** to **Anyone**.
4. Deploy and allow access. Copy the URL that ends in `/exec`.

Opening that URL in a browser should show `{"ok":true,"service":"gentlemen-paneer-admin"}`. After you edit the script later, deploy a new version. The old URL keeps running the previous code until you do.

Anyone who has both this URL and the PIN can change orders and expenses. Keep the link private. The script still checks the Settings PIN before it reads or changes anything.

## 3. Open the admin page

The files in this folder are the page. No build step is required.

```bash
./scripts/start
./scripts/stop
./scripts/restart
```

`start` serves the page at http://127.0.0.1:8766/ . Paste the `/exec` URL, then enter the PIN.

Put that same PIN in [`js/config.js`](js/config.js) as `pin`. The page checks it immediately, so Open does not wait on Google. The script still checks the Settings tab, so the two PINs have to match. You can also paste the web app URL into `appsScriptUrl` in that file, so the phone does not ask for the link again.

To put the same page on GitHub Pages, push this folder and deploy from the branch root, the same way as the resident order pages. The PIN in `config.js` is visible to anyone who can view the page source.

Check the report maths with:

```bash
npm test
```

## Day to day

- **Orders.** Active orders across the three societies. Search by name, flat, mobile, or order number. Deliver and Mark paid save back to that society's order sheet. Tap again to undo.
- **Expenses.** Date, item, amount, and who paid. Delete removes that row from the Expenses tab.
- **Reports.** Today, this month, last month, the last 7 days, or any from and to dates. A month shows each day. A longer range shows each month. Left is collected minus spent. Still to collect is orders in that range you have not marked paid.
- **Refresh** after a resident places a new order. The page does not update by itself.
- **Lock** asks for the PIN again on this browser.
