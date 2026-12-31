# Compliance

The Compliance tab is where the office approves and records subcontractor payments, keeps each subcontractor's W-9 and insurance on file, sees the money GCs owe us and chases it, tracks Notices to Owner, checks 1099 information and watches the insurance emails sent to subcontractors. The owner, Sub Admins and Exec Assistants see it; the owner can also turn it on for another person.

## How It Works

The page is titled **Compliance & Approvals**. It has these cards, top to bottom.

- **Subcontractor Payment Approvals**: payment requests to subcontractors, from request to paid.
- **Subcontractor W-9 And Insurance**: each subcontractor's documents and whether they can be paid.
- **Money Owed To Us**: every invoice to a GC that is not paid in full, with chasing, and **Days To Pay By GC**.
- **Vendor Balances**: what is owed to each vendor.
- **1099 Information**: who was paid as a 1099 in a year, and whether their information is complete.
- **Notices To Owner**: the Notice to Owner for each project, with its deadline.
- **Email To Subcontractors**: the insurance request emails waiting, sent or failed.

### Who Can Do What

- **Super Admin** (the owner) is the only one who can approve and decline payment requests, whoever asked for them.
- **Sub Admin** can record payments, cancel requests, send queued emails and retry failed ones. A Sub Admin cannot approve or decline, and asks for a payment the same way an Exec Assistant does.
- **Exec Assistant** can record payments, cancel their own requests, add documents, update Notices to Owner and run the expiry check. An Exec Assistant cannot approve or decline.
- On **Money Owed To Us**, the owner, Sub Admins and Exec Assistants see the list, open a reminder, copy its text and log a chase. Only the owner and Sub Admins see **Send**.
- A person who has Compliance turned on by the owner, but whose role does not normally have it, works here as an Exec Assistant does.
- Only the owner sees crew pay in **1099 Information**.

### Payment Requests

Every subcontractor payment entered by anyone but the owner waits for the owner's approval. It goes through three steps.

1. Someone asks for it from the project's **Costs & Payables** tab. The owner gets an alert under **Alerts** at once, and it is listed in the owner's daily alert email the next business morning. Nobody else is alerted.
2. The owner clicks **Approve** or **Decline**. The person who asked gets an alert either way.
3. Once it is paid, someone clicks **Record Payment** and enters the date and check number.

The owner's own payments do not go through these steps: the owner records them at once with **Pay Now** or **Pay Without Invoice** on the project.

Payments to vendors (suppliers) are not covered by an approval step. They are recorded by the office as before.

Each request shows the **Project**, **Subcontractor**, **Trade**, **Bill**, **Amount**, **Requested By** and **Status**. Under the bill you see the **Note For The Approver** the person typed, or, for a payment without an invoice, how it was paid and the explanation. Requests waiting for approval are at the top, then approved ones, then the rest, newest first.

When no lien waiver is on file for the subcontractor's last payment on that project, a yellow note shows under the subcontractor's name on requests that are **Requested** or **Approved**. It names that payment, its date and its bill. It is a reminder only: the request can still be approved and paid. The waiver is uploaded, or the payment is marked **Not Required**, on the project's **Costs & Payables** tab.

- **Requested**: waiting for the owner. Everyone but the owner sees **Waiting For The Owner** where the owner sees **Approve** and **Decline**.
- **Approved**: ready to pay.
- **Rejected**: declined. The reason shows under the status.
- **Paid**: recorded as paid. The check or reference number shows under the status.

A payment with no invoice (cash, Zelle, a credit and so on) shows **No invoice** in the **Bill** column, with how it was paid and the explanation under it. The bill marked "No invoice" is made when the payment is recorded.

### Verified Subcontractors

A subcontractor is **Verified** when both are on file:

- a W-9, and
- insurance: a certificate of insurance (COI) that has not expired, or a workers comp exemption that has not expired.

This updates by itself. When insurance expires the subcontractor becomes **Unverified**; when a new certificate is added they are verified again. An unverified subcontractor shows the reasons under the pill, for example "No W-9 on file" or "Certificate of insurance expired" with the date. The owner can also verify a subcontractor by hand in Admin; the row then says "Verified by the owner".

The **Status** column shows the insurance state.

- **Valid**: W-9 and insurance on file, with more than 30 days left (or an exemption with no end date).
- **Expiring**: 30 days or less left. The number of days shows beside it.
- **Expired**: the documents are on file but the insurance has run out.
- **Missing**: no W-9, or no certificate and no exemption.

**Jobs They Work On** lists the active projects the subcontractor is on, so you know which jobs an expiring insurance affects. The documents themselves are kept in the subcontractor's own folder, not on those projects. **SharePoint Folder** under the name opens that folder. Archived subcontractors are not listed.

### Expiry Alerts And Emails

The platform checks insurance and notices about every 6 hours. You can also click **Run Expiry Check Now** on the **Email To Subcontractors** card.

- It only looks at subcontractors who are on at least one active project.
- When insurance has 30 days or less left, the owner, Sub Admins and Exec Assistants get an alert. They get another at 7 days or less.
- When insurance has expired, the alert is repeated each week until a current certificate is on file.
- If the subcontractor has an email address, an email asking for an updated certificate of insurance is queued for them at the same points.

Queued emails go out through the company mail account. If it is not connected, a red note says so and the emails wait in the list. Each email shows **To**, **Subject**, **Status** (Queued, Sent or Failed, with the error under a failed one) and **When**. Alert emails to our own staff are not listed here.

### Notices To Owner

Every project has one Notice to Owner record. The deadline is 45 days after the **First Furnished** date.

- If no First Furnished date was entered, the first day anyone clocked in on the project with the Time Clock is used.
- **Days Left** counts down to the deadline. It is blank once the notice is **Sent**.
- A notice still **Needed** after its deadline shows **Overdue** in red.
- When a notice on an active project is 10 days or less from its deadline, or overdue, the owner, Sub Admins and Exec Assistants get an alert.

Pick a **Year** at the top of the card. Each year starts fresh. A project from an earlier year that is still open and still **Needed** is carried into later years and marked Rolled over.

### 1099 Information

Pick a **Year**. The list shows everyone paid as a 1099 in that year: **1099 Crew** (time clock pay) and **Subcontractor** (payments recorded as paid). Vendors who supply materials are not included.

A payee is **Ready** when all three are true:

- a W-9 is on file,
- their address on file has been verified, and
- the address on the W-9 matches it, either read from the W-9 or confirmed by a person.

**Not Ready** lists what is missing. The note above the table counts how many people were paid $600 or more and are not ready. If the name on the W-9 differs from the name on file, a note says so; the 1099 uses the W-9 name. The tax number itself is never stored in the platform; it stays on the W-9 file.

**Export For Excel** downloads the year's list as a file you can open in Excel.

## How To Fill It Out

### Approve Or Decline A Payment

Only the owner sees **Approve** and **Decline**.

1. Find the request with status **Requested** in **Subcontractor Payment Approvals**.
2. Click **Approve**, or click **Decline** to turn it down.
3. For **Decline**, fill in the form and click **Decline**.

- **Reason**: why it is declined. Required, up to 500 characters. The person who asked sees it.

If the subcontractor is unverified, approval stops with a message saying why. Only the owner is asked **Proceed anyway?** and can go ahead.

If a yellow note under the subcontractor says the lien waiver for their last payment is missing, you can still approve. Ask the office to get the signed waiver.

### Record A Payment

1. Find the request with status **Approved**.
2. Click **Record Payment**.
3. Fill in the form and click **Mark Paid**.

- **Payment Date**: the date the payment was made. Required. Today is filled in. For a payment without an invoice, the **Payment Date** typed on the request is filled in. Change it if the payment was made on another day.
- **Check / Reference #**: the check or ACH number. Optional, up to 100 characters.

The amount cannot be more than is left on the bill, or more than is free while part of the subcontract is held.

The form shows the same yellow note when the lien waiver for the subcontractor's last payment on the project is missing. The payment is still recorded. After recording, upload the signed waiver for the new payment on the project's **Costs & Payables** tab when it arrives.

### Cancel A Request

1. Find a request that is **Requested** or **Approved**.
2. Click **Cancel**.

The request is removed. Only the person who asked for it, the owner or a Sub Admin can cancel it, so **Cancel** shows only to them.

### Add Or Replace A Subcontractor Document

1. In **Subcontractor W-9 And Insurance**, click **Add / Update** on the subcontractor's row.
2. Fill in the form and click **Save Document**.

- **Document**: W-9, COI (certificate of insurance) or Workers comp exemption.
- **File**: the document as a PDF, PNG or JPG, up to 25 MB.
- **Link**: instead of a file, a link to the document that starts with https://. Use a file or a link; one of them is required. If you choose a file, the link is not used.
- **Expires**: the expiration date. Required for a COI. For an exemption it is optional; an exemption with no date does not expire. A W-9 does not need one.

A new document replaces the one on file for that type. An uploaded file is also copied into the subcontractor's SharePoint folder, and the name and address on it are read so they can be checked against the subcontractor's address.

To take a document off, click **×** beside it in the **W-9**, **COI** or **Exemption** column.

### Confirm A W-9 Address

The **The W-9 Shows This Address** button shows in **1099 Information** when the address on file is verified, a W-9 is on file, and the W-9 address could not be read or did not match.

1. Open the W-9 and compare its address with the one shown.
2. Click **The W-9 Shows This Address**.
3. If they are the same place, click **OK**.

The confirmation stands only while the address on file stays the same. The address must be verified first, in Admin, Lists, Subcontractors or Employees.

### Update A Notice To Owner

1. In **Notices To Owner**, pick the **Year**.
2. Click **Update** on the project's row.
3. Fill in the form and click **Save**.

- **Status**: Needed, Sent or Not Required.
- **First Furnished**: the first day labor or materials were furnished on the job. Leave it blank to use the first Time Clock day.
- **Date Sent**: the date the notice went out. Required when the status is Sent.
- **How Sent**: for example certified mail. Up to 100 characters.

### Send The Insurance Emails

1. On **Email To Subcontractors**, click **Run Expiry Check Now** to check insurance and notices right away. A message says how many alerts and emails were made. Emails already waiting are also sent, if the mail account is connected.
2. Click **Send Queued Emails** to send what is waiting. Only the owner and Sub Admins see this button.
3. For an email marked **Failed**, read the error, then click **Retry** to queue it again. Only the owner and Sub Admins see **Retry**.

### Money Owed To Us

The **Money Owed To Us** card lists every invoice to a GC that is not paid in full, grouped by GC, one row per GC, closed until you open it. **Total Open** and **Overdue** at the top add up every GC.

Each closed row shows the GC's name, **Open** (everything it still owes on invoices), **Overdue** (the part that is past its due date) and how many invoices are overdue.

A GC entered twice in Admin, GCs under two spellings (with and without LLC, for example) is one row here, named with both.

Open a GC to see its contact from Admin, GCs, and one line per invoice. Overdue invoices come first, the oldest at the top. Invoices that are not due yet follow, marked **Not Due Yet**.

- **Project** — click it to open the project's **Progress Billing**.
- **Invoice #** — one line per invoice, even when the invoice is split over several trades.
- **Amount Open** — the invoice as it was sent, less the payments received. It is the same number as **Still Owed** on the project. A part-paid invoice also shows the invoice total.
- **Invoice Date** and **Due Date** — the due date is the invoice's own due date when it has one (from QuickBooks or typed on the invoice). Otherwise it is the invoice date plus the project's **Payment Terms (Days)**, or plus 30 days when the project has none. Point at the date to see which.
- **Status** — the number of days overdue, or **Not Due Yet**. An invoice due today is not overdue yet.
- **Last Chased** — the date of the last chase and how many times the invoice was chased. Click it to open the chase log.
- **Check In QuickBooks** — shown under the status when QuickBooks shows the invoice as changed, voided or with nothing left to pay, while the platform still holds it open. Open the **QuickBooks** tab and click **Update From QuickBooks** on that invoice. Until then it has no **Chase** button and raises no reminder; **Log Chase** still works.

Retainage the GC is holding is not on this list. It is listed when it is billed on a retainage invoice, like any other invoice.

#### Chase An Overdue Invoice

1. Open the GC and click **Chase** on the overdue invoice. To cover every overdue invoice of that GC in one email, click **Chase All** (up to 50 invoices, the oldest first).
2. A reminder opens, already written: the project, invoice number, invoice date, amount open and days overdue, and a polite request. **To** is the GC's contact email from Admin, GCs.
3. Read it. Change **To**, **Subject** or **Message** if you want. **Note For The Chase Log** is optional and stays on the platform; it is not sent.
4. Click **Send**. The email goes out through the company mail account, and each invoice gets a chase on its log. If the email cannot be sent, nothing is logged.

Nothing is ever sent by itself. Opening the reminder sends nothing; only **Send** does.

- **Send** is shown to the owner and Sub Admins, when the company mail account is connected.
- **Copy Text** copies the address, subject and message so you can paste it into your own mail. Use it when you do not see **Send**, or when no mail account is connected (the window says so).
- **Log As Sent** writes the chase on the log as an email, with the address in **To**, without sending anything. Click it after you sent the reminder from your own mail.
- **Send** is refused when an email chase of the same invoice was sent or logged in the last two minutes. The message names who did it. Reload the page to see it.
- Replies to an email sent from the platform go to the person who pressed **Send**.

#### Log A Phone Call Or Another Chase

1. Click **Log Chase** on the invoice.
2. Choose **How**: Phone, Email or Other. **Date** is today unless you change it; it cannot be in the future.
3. Type what the GC said in **What The GC Said**, then click **Log Chase**.

The chase log shows the date, how, who chased, what the GC said and, for an email, the address it went to. The person who logged a chase, the owner or a Sub Admin can remove one that was entered by mistake. The same log shows on the invoice in the project's **Progress Billing**.

#### Reminders To Chase

When an invoice passes 7, 30 and 60 days overdue, the owner, the Sub Admins and the Exec Assistants get an alert on the platform. It is listed in each person's daily alert email the next business morning; no separate email is sent. A person whose Compliance area was switched off is not told. Each invoice is announced once for each step. An invoice paid in full is never announced, and neither is one marked **Check In QuickBooks**. The alert only tells our own people; nothing goes to the GC.

When one check finds more than 10 invoices, each person gets one alert for all of them, with the number of invoices and the total open. That one alert names every invoice.

#### Days To Pay By GC

Under the list, **Days To Pay By GC** has one line for every GC in Admin, GCs. A GC with nothing paid and nothing open shows 0 invoices, **No Paid Invoices On File** and $0.00. An archived GC is listed only while it has paid invoices or something open.

- **Invoices Paid** — invoices of the GC's projects that are paid in full. A part-paid invoice is not counted until it is paid off. An invoice split over several trades counts once.
- **Average Days To Pay** — for those invoices, the days from the invoice date to the payment that finished it, added up and divided by the number of invoices. It is the same number as **Average Days To Pay** on the **GC Record** of a lead.
- **Slowest Invoice (Days)** — the longest of them.
- **Amount Open Now** — what the GC owes on invoices today.

Retainage is left out: retainage held is not part of what the invoice asks for, and retainage received is not counted as a payment of it. An invoice closed by a December 2026 payout is left out too. A GC entered under two spellings is one line, the same as in the list above.

### Vendor Balances
The **Vendor Balances** card lists each vendor from Admin, Vendors (materials, lodging, equipment and purchases), one row each, closed until you open it. **Total Owed** at the top is the sum of what is owed to each vendor; a vendor holding a credit counts as zero.

Each closed row shows:

- **Credit Limit** — set in Admin, Vendors. **Not Set** when it is empty.
- **Current Balance** — the vendor's open bills less any payment not yet applied to a bill. Shown in red when it is over the credit limit.
- **Over Limit By** — shows when the current balance is more than the credit limit.
- **Statement Due** — this cycle's statement has not been uploaded yet.
- **Statement To Review** — an uploaded statement still has lines that are not matched, added or explained.

Open a vendor to see:

- **By Project** — for each project (active or inactive), General (company costs and anything not on a project) and Personal: what the vendor billed, what was paid and what is still owed. A payment on a bill is shared across its lines in proportion to their amounts.
- **Recent Payments** — the last 10 payments entered with **Record Payment**, and how much of each is not yet applied to a bill.
- **Statements** — the last 6 statements uploaded, with the statement balance and how many lines are still to review.

The full detail is in Reports. The **Detailed Report** buttons at the top of the card open it: **By Project**, **Every Bill Line**, **Payments** and **Statement Lines**.

#### Record A Payment

1. Open the vendor and click **Record Payment**.
2. Fill in the form and click **Record Payment**.

- **Payment Date** — the day the payment was made.
- **Amount** — the amount paid. Must be more than zero.
- **Paid By** — Check, ACH, Card, Cash or Other. Optional.
- **Check / Reference #** — the check number or confirmation number. Optional.
- **Note** — optional.
- **Receipt Or Check Copy** — optional. A PDF, PNG or JPG of the receipt or check.

The payment pays the vendor's oldest open bills first. Anything left over stays as a credit on the vendor's account and pays the next bills entered for that vendor. In a bill's Edit form, the part paid by such a payment is shown but cannot be changed there; to change it, delete the payment (Super Admin or Sub Admin) and enter it again.

When that payment later shows on **QuickBooks Costs** as a New cost, choose **Ignore** for it there. The bill is already in Job Costing, so importing the payment to a job would count the cost twice. This applies to the 2026 vendor bills from before the platform that were still open, and to any bill entered here by hand.

#### Add A Receipt

- **Upload Receipt** — choose the receipt or invoice file. The AI reads it and the receipt form opens with this vendor already picked. Check each line and put it on a project and trade, or General, then save.
- **Enter Receipt** — opens the same form, empty, with this vendor picked.

#### Upload And Reconcile A Statement

1. Open the vendor and click **Upload Statement**.
2. Choose the **Statement File**. **Statement Date** and **Statement Balance** are optional: leave them empty to use what the AI reads from the statement.
3. Click **Upload And Match**. The AI reads the statement date, balance and every line, and each line is matched to what is already entered. The **Reconcile Statement** window opens.
4. Work through every line marked **Not Matched**:
- **Add As Bill** — for a charge or finance charge not entered yet. Pick the project and trade, or General (and its category, or Personal), the kind and a description. The bill is entered with the statement line's number, date and amount.
- **Record Payment** — for a payment the vendor received that is not entered yet. It is applied to the oldest open bills first.
- **Match** — ties the line to a bill already entered under a different number, or a payment line to a payment already entered (for example a check the vendor posted more than a week later).
- **Explain** — say why nothing needs to be entered (for example, a return already netted into an invoice, or a late fee the vendor waived).
5. When **Lines To Review** shows 0, the statement is done. **Difference** compares the statement balance with what the platform shows the vendor was owed on the statement date.

- **Add Line** — type in a line by hand. Use it when the AI is not connected or missed a line.
- **Match Again** — runs the automatic matching again, for example after entering bills.
- **Edit Date And Balance** — corrects the statement date or balance.
- **Open Again** — undoes a match or an explanation on a line. A line that made a bill cannot be opened again until that bill is deleted. A line that recorded a payment opens again by itself when that payment is deleted (in **Recent Payments**).
- **Delete** — removes the statement and its lines (Super Admin and Sub Admin). Bills and payments added from it stay.

#### Statement Reminders

Set **Statement day** on the vendor in Admin, Vendors: the day of the month the vendor's statement closes. Two days after that day, the Exec Assistants and the Sub Admins who have the Compliance area get an alert to upload the statement. The alert repeats once a week until a statement for that cycle is uploaded. Someone whose Compliance area is switched off is not told. When no Exec Assistant or Sub Admin with Compliance is left, the Super Admin gets it.

## Rules And Why

- A subcontractor without a W-9 and current insurance or exemption cannot be paid. This is checked when a payment is requested, approved and recorded. Why: it protects the company from uninsured work and 1099 problems.
- Only the owner can go ahead with an unverified subcontractor, after answering **Proceed anyway?**. The payment notes that it was made while unverified. Why: the owner carries the risk, so the owner decides.
- Every subcontractor payment entered by anyone but the owner waits for the owner's approval. Only the owner approves or declines, whoever asked, and the owner may approve their own. A Sub Admin can no longer approve or decline. Why: the owner asked to be the one approval for every payment that is not the owner's own. Before, a request had to be approved by someone other than the person who asked, so that two people saw every payment.
- The owner's own payments are recorded directly, with no request. Why: the owner is the one who approves.
- Only the owner is alerted when a request is waiting, and it is in the owner's daily alert email. Why: nobody else can approve it, and the owner must know without opening the platform. It no longer sends an email of its own, because the owner asked for one daily email with all alerts.
- Payments to vendors (suppliers) have no approval step. Why: the approval rule was made for subcontractors; vendor payments are mostly records of bills and card charges already paid.
- A missing lien waiver for a subcontractor's last payment on the project shows a warning where the next payment is requested, approved and recorded. It never stops the payment. Why: the owner wants to see it before paying again, but decided a payment must not be held up by it.
- Only an approved request can be recorded as paid. Why: no money goes out before it is approved.
- A decline needs a reason. Why: the person who asked needs to know what to fix.
- Only the person who asked, the owner or a Sub Admin can cancel a request, and only before it is paid. Why: a paid request is part of the job's costs.
- A COI needs an expiration date. Why: without it the platform cannot tell when the insurance runs out.
- A new W-9, COI or exemption replaces the old one. Why: only the current document counts.
- W-9s, certificates and exemptions belong to the subcontractor, never to a project. They are filed in the subcontractor's own folder. Why: one subcontractor works on many jobs, and the same document covers all of them.
- Insurance alerts and emails only go out for subcontractors on an active project. Why: there is no need to chase a subcontractor who is not working for us.
- Expired insurance is flagged again every week. Why: they cannot be paid until a current certificate is on file.
- Insurance emails to subcontractors only go out through the company mail account. Until it is connected they wait in the list. Why: nothing is lost, and they send once it is set up.
- A Notice to Owner is due 45 days after labor or materials were first furnished. Why: that is the Florida deadline. Confirm the rule with your attorney.
- A notice marked Sent needs the date it was sent. Why: the date is the proof it went out on time.
- A notice that is still needed on an open project rolls into the next year. Why: it cannot be forgotten when the year changes.
- A 1099 payee needs a W-9, a verified address and a W-9 address that matches. Why: the 1099 must go to the right person at the right address.
- The tax number is never stored in the platform. Why: it stays on the W-9 file, which the office opens when the forms are prepared.
- Crew pay in 1099 Information is shown to the owner only. Why: pay is private.
- A reminder to a GC is sent only when a person presses **Send**. Why: a payment reminder goes to a customer, so someone reads it first.
- Only the owner and Sub Admins send email from the platform; an Exec Assistant copies the text and logs the chase. Why: it is the same rule as the queued emails to subcontractors.
- With no mail account connected, the reminder is not kept to send later. Why: an email that left days after it was written could reach a GC that has already paid.
- An invoice is due on its own due date, else on the project's **Payment Terms (Days)**, else 30 days after the invoice date. Why: the date on the invoice is what the GC agreed to; the project's terms cover invoices entered without one.
- Retainage held by the GC is never overdue. Why: it is held on purpose until it is billed on a retainage invoice.
- A chase can be logged on any open invoice, but a reminder email is only for overdue ones. Why: a call can happen any time; a past-due email on an invoice that is not due would be wrong.
- The reminders to chase come at 7, 30 and 60 days overdue, once each for an invoice. An invoice first seen when it is already past several steps is announced once, for the latest step. Why: one alert at each step is enough to act on.
- A vendor payment pays the oldest open bills first, and anything left over stays as a credit that pays the next bills. Why: vendors apply payments to the oldest invoices, so the platform's open bills match the vendor's statement.
- A statement line matches a bill with the same number (spaces, dashes and leading zeros ignored), or failing that a bill for the same amount dated within 7 days. Why: statements often print invoice numbers differently, and a bill entered from a receipt may have no number.
- A statement charge that is not on the platform is added as a bill only with a project and trade, or General; anything else needs an explanation. Why: every vendor charge must land on a job or be accounted for, so job costs and the vendor balance stay right.
- The statement reminder goes to the Exec Assistants and the Sub Admins who have Compliance, two days after the statement day, and repeats weekly until that cycle's statement is uploaded; the Super Admin gets it when none of them is left to tell. Someone whose Compliance area is switched off is not told, because the alert opens Compliance. Why: statements take a day or two to arrive, the reminder should not stop until the reconcile is done, and the person doing the executive assistant's work holds the Sub Admin role.
