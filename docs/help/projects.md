# Projects

The Projects tab is job costing: every job we won, what it is worth, what we billed and collected, and what it costs. The owner, Sub Admins and Exec Assistants see every project and can change them. Project Managers see only the projects they are assigned to and mostly read them.

## How It Works

The tab has two sub-tabs: **Projects** and **Receipts & Supplier Invoices**. You see each one only if you have that part of the system turned on.

### The projects page

At the top, pick the **Year**. The tiles show:

- **Active In** the year (for example **Active In 2026**), with how many are inactive, closed out, and inactive but still owing.
- **Active Contract Value** and how much of it is billed.
- **Invoiced, Not Paid** — invoiced to GCs and not paid yet, on every project, active or not.
- **Owed, Not Yet Invoiced** — retainage the GCs are holding, to invoice at the end.
- **Still To Bill** — contract not invoiced yet. Closed-out jobs are left out.
- **We Owe Subs And Vendors** — their bills we have not paid, plus subcontracts not billed to us yet.
- **Projected Profit** of the active projects.
- **Notices To Owner** — how many are needed, overdue and sent.

**Alerts & Deadlines** lists what needs a person, the serious ones first: a red dot is urgent, amber is soon, gray is for your information. You get alerts for:

- A Notice to Owner that is overdue, or due within 10 days.
- Change orders still pending.
- A project with no contract file.
- A project that starts within two weeks.
- A GC that owes us money, on any project.
- An invoice from the contract schedule that is expected soon or past its expected date.
- A package that was delivered, is out for delivery, is ready for pickup, or has a problem.

Click an alert to open the right project tab. **Clear** hides one alert for you only. It comes back only if it becomes more serious. **Clear All** hides all alerts shown. A button such as **Show 3 Cleared** brings cleared alerts back. Six alerts show at first; click **Show All** for the rest.

The **Projects** list shows active projects. Type in the search box to find a project by name, GC, client, address or code. Tick **Show Inactive** to see the rest. Each row shows the **Start** date, the **Notice To Owner** status, **Contract**, **Billed**, **Owed To Us** and an **Active** box. The office can change the start date, the notice status and the Active box right in the list.

### Active, Inactive and Closed Out

- **Active** — being worked and shown in the list.
- **Inactive** — off the list, but money is still owed to us or by us. It is still counted in every total.
- **Closed Out** — inactive with nothing owed either way.

### Inside a project

Under the project name you see its contract code (C plus a number), and its GC, client and address. Under the address is one row of links: **Open The Project Folder**, **Contract** (when a contract is saved) and **Bid Set Plans** (when the plans the bid was priced from are found; it appears a moment after the page opens). A summary shows **Contract Value**, **Billed To Date**, **Billed, Not Paid**, **Still To Bill**, **Total Cost** and **Projected Profit** with a margin ring: Strong is 20% or more, Fair 10% to 20%, Thin under 10%, Loss below zero. **Where Each $1.00 Of The Contract Goes** splits the contract into subcontractors, vendors, labor and profit. **What Stands Out** points out unpaid invoices, cost running ahead of billing, cost not tied to a trade, and trades losing money.

The project has these tabs:

- **Trade Overview** — each trade, with its description in small print under the name, its original contract, approved change orders, billing, cost and profit. Trades, change orders and proposals can be added from here.
- **Change Orders** — change orders and the proposals we write on the change order template.
- **Labor** — hours from the time clock and the jobsite location.
- **Costs & Payables** — subcontractors, vendor invoices, deliveries and labor cost.
- **Progress Billing** — invoices to the GC, payments, retainage and billing notes.
- **Documents** — the signed contract or work order (read by AI) with the tentative invoice schedule, the Notice to Owner, files from the lead, and all project documents.
- **Bid History** — the lead, proposal and notes from Estimating, if the job came from there.

Projected profit is the contract minus actual cost minus subcontract amounts not billed yet. Only approved change orders change the contract.

Project Managers can add billing notes, tracking numbers and change orders typed by hand on their own projects. The rest of the project is read only for them.

### Where projects come from

Most projects are made in Estimating when a lead is moved to Awarded. The office can also make one here with **+ New Project**. A new project gets its Notice to Owner record and, when its address is verified, a time clock fence of 3 miles around the jobsite.

## How To Fill It Out

### Create a project

1. On the projects page, click **+ New Project**.
2. Optional: under **Start From A Document (Optional)**, click **Upload Proposal Or Signed Contract** or **Choose From SharePoint**. AI reads it and fills in the form. Wait for it; it can take a minute.
3. Check or type every field.
4. Click **Create Project**.

- **Project Name** — the job name. Required.
- **GC** — pick the general contractor. Required.
- **Client** — the owner or tenant. Required.
- **Project Address (Florida)** — street, city and ZIP, then click **Verify Address** until you see the green check. Required.
- **GC Retainage %** — the percent the GC holds back, from 0 to 100. Use 0 if they hold none.
- **Trades And Contract Amounts** — pick each trade and type its contract amount. Click **+ Add Trade** for more. At least one trade is required.

The document you started from is kept as the project's contract file.

### Edit a project

1. Open the project and click **Edit Project**.
2. Change **Project Name**, **Client**, **GC Retainage %**, **Payment Terms (Days)** or the address, then click **Save**.

- **Payment Terms (Days)** — the days the GC has to pay an invoice on this project, a whole number from 0 to 180. Leave it blank for 30 days. An invoice with its own due date keeps that date.

### Close or delete a project

- To close a finished job, untick its **Active** box in the list. Nothing is deleted.
- To delete, the owner opens the project and clicks **Delete Project**. Type the project name exactly in **Type "name" To Confirm**, then click **Delete Project**.

A deleted project is no longer shown or counted anywhere. Its files stay in SharePoint. The owner can bring it back from Admin, Company, **Deleted Projects** with **Restore**; it comes back inactive.

### Add a signed document

1. On the projects page, click **Add Signed Document** and choose the signed PDF (for example, downloaded from DocuSign).
2. Check the suggested **Project**, the **Type** and **Save As** name.
3. For a contract, keep the box ticked if this is the project's signed contract.
4. Click **Save To Project**. It goes into the project's Documents and its SharePoint folder.

### Trades

On **Trade Overview**, each trade shows its description in small print under the name, so a broad trade like Framing can say what it covers on this job. When a trade came from a document, the file name is a link to it.

- Click a trade's original contract amount to change it.
- Click **Edit** on a trade to change its **Description** (one task per line) and **Original Contract**. Clear the description to remove it.
- Click **+ CO** on a trade to add a change order to that trade.
- Click **Remove** to remove a trade.

To add a trade by hand:

1. Click **+ Add Trade**.
2. Pick the **Trade**. If it is not in the list, the owner, a Sub Admin or the Exec Assistant can pick **+ New Trade Name…** and type it; it is added to the trade list for every project.
3. Fill **Original Contract** and the **Description** (for example the tasks, or CO 1 when a change order brought the trade in).
4. Click **Add Trade**.

To add a trade from a document, click **From A Document** (see Change Orders below) and choose **New Trade** on that line.

A change order that brings in a trade the job did not have should be added as a trade, not as a change order, once the GC has approved it. Its amount becomes the trade's original contract and the CO # its description (for example CO 1). The next change order for that trade is then the first one against it, never a change order on top of a change order.

The buttons at the top of **Trade Overview** are **+ Add Trade**, **From A Document**, **+ Change Order** and **+ Proposal**. **From A Document**, **+ Change Order** and **+ Proposal** open the same windows as on the **Change Orders** tab.

### Contract and invoice schedule

The contract is at the top of the **Documents** tab, under **Contract And Work Order**. It is one row of a table: **Type**, **File** (with an **In SharePoint** link when a copy is there), **Where It Stands** (**Not Read**, **Read, Not Applied**, or **Applied** with its number, date, total, retainage and net days), and the buttons. An old link to the Contract tab opens Documents.

1. Under **Contract And Work Order**, pick Contract or Work order in the list, then click **Upload And Read**. Use a PDF or a photo.
2. Check the review: **Contract / PO Number**, **Dated**, **Total Price**, **Retainage %**, **Payment Due (Net Days)** (0 to 365) and **Payment Terms**. Click **Save These Details**.
3. Under **Scope Lines**, tick **Use** for each line that counts, fix the wording, and pick a **Trade** and **Price** for every used line. **+ Add A Line** adds one.
4. Compare with the figures on the project, then click **Apply To Project**. Click **Discard** to drop the reading.

Applying sets the trades, amounts and retainage from the contract. Trades not on the contract stay as they are. In the contract row, use **Add File**, **Replace File** or **Remove File** for the kept copy without reading it.

**Tentative Invoice Schedule** lists what the contract says will be billed. Click **+ Add Line** and fill **What Is Being Billed**, **Amount** and **Expected Date**. Change an amount or date in the row, or click **Skip** or **Restore**. Nothing is invoiced from here; it feeds the alerts.

### Change orders

1. On **Change Orders**, click **+ Add Change Order**. On **Trade Overview**, click **+ Change Order**, or **+ CO** on the trade.
2. Fill the fields and click **Save**.

- **CO #** — the GC's change order number. Required and unique on the project.
- **Trade** — the trade it changes. Required.
- **Description** — what changed. Required.
- **Status** — Pending, Approved or Rejected.
- **Approved Date** — required when the status is Approved.
- **Revenue Change** — the amount. Use a minus sign for a deduct.

To read a change order with AI, click **From A Document** (on **Change Orders** or **Trade Overview**), then **Upload Change Order PDF** or **Choose From SharePoint**. Check **CO #**, **Status**, **Approved Date** and **What Changed**. Then, for every line:

- **Line** — what the line covers. Change it if needed.
- **Trade** — the trade it is for.
- **Add As** — **Change Order** adds it to that trade as a change order. **New Trade** adds the trade to the project: the amount is its original contract, and the line with the CO # is its description (for example CO 1 – New ACT ceiling at the lobby). A trade not on the project yet starts as New Trade when the **Status** is Approved. Only an approved change order can be added as a new trade; while it is Pending, add the line as a change order, and it counts in the contract once it is approved. A trade already on the project must be a change order.
- **Amount** — the price. Use a minus sign for a deduct (a change order only).

Click **Add To Project**. Each trade kept as a change order gets its own change order. If the AI cannot read the file, type the lines in by hand; the file is still kept. Use **Add File**, **Replace** or **Remove** in the **File** column for the paper copy.

#### How long a change order has been waiting

Under the **Status** of every **Pending** change order the list shows its age, for example **12 Days Since Sent**. The days are counted from the day its file was first sent with **Send For Signature**. A change order that was never sent is counted from the day it was added (**20 Days Since Added**). A change order added before the platform kept that day is counted from the day its file was saved, and shows no age when it has no file. The list of proposals shows the same under **Draft** and **Sent**: the days since **Mark Sent** or **Send For Signature**, whichever came first, or since the proposal was written.

#### When a change order comes back signed

When everyone has signed a change order sent with **Send For Signature**, and it is not approved yet, the owner, every Sub Admin and the Exec Assistant get the alert **Change order signed** with the project and the CO #, and the same by email. Nothing is approved by the platform. On **Change Orders** the row shows **Signed** with the date, and **Mark Approved** with the **Approved Date** already filled in with the day it was signed.

1. Check the date. Change it if the GC's approval has another date.
2. Click **Mark Approved**.

This works for a change order whose **File** was sent for signature, and for a proposal whose latest PDF was sent. A proposal approved this way adds its change orders, one per trade, as **Mark Approved** always does. Before it saves, a message says how many change orders it adds and the amount, and asks you to confirm. A change order row is approved with the one click.

### Extra work tickets

An extra work ticket is the record of work the GC asked for on site that is not in the contract. A supervisor writes it on the Time Clock and the GC's superintendent signs it on the supervisor's phone. The office then makes a change order from it. The card **Extra Work Tickets** is on **Change Orders**, under the change order list. The office and a project manager on the project can use it.

Each line shows the ticket number, the date of the work, what the GC asked for, who asked, who wrote it, the hours, and the **Status** with the age in days since the date of the work.

- **Open** — still being written.
- **Signed** — the GC signed it on the phone.
- **Not Signed** — saved without a signature, with the reason.
- **Change Order Created** — a change order was made from it; the CO # is shown beside it.
- **Void** — cancelled by the office, with the reason.

Click **Open** on a line to see everything: the request, who asked, crew hours by trade, materials, the photos, the signature with the printed name and the time, and **Open The Ticket As A PDF**. A ticket and its PDF never show a price.

When a ticket is signed or saved as Not Signed, the owner, every Sub Admin, the Exec Assistant and the project managers on the project get the alert **Extra work ticket signed** (or **not signed**) with the project name, and the same by email.

#### Start a ticket from the office

1. On **Change Orders**, click **+ Extra Work Ticket**.
2. Fill in **Date Of The Work**, **What The GC Asked For**, **Who Asked (Name)**, **Who Asked (Company)**, **Crew Hours By Trade** and, if any, **Materials Used**. Click **Save Ticket**.
3. On the ticket, add photos with **+ Add Photo**, then click **Get GC Signature** or **Save As Not Signed**.

The fields and limits are the same as on the Time Clock. The office is not held to 14 days back; the date still cannot be in the future.

#### Create the change order

1. Open a ticket that is **Signed** or **Not Signed** and click **Create Change Order**.
2. The **Add Change Order** form opens, filled in from the ticket. Check it and change anything.
3. Click **Create Change Order**.

- **CO #** — required and unique on the project. It starts empty.
- **Trade** — starts on the ticket's trade with the most hours, when the project has that trade. When the project has none of the ticket's trades, it starts on **Choose the trade…** and a note says so: choose the trade yourself before saving.
- **Description** — starts with the ticket number and date, the request, who asked, the hours by trade, the materials, and who signed. Up to 1,000 characters. A long request is shortened, ending in three dots, so that who asked, the hours, the materials and who signed still fit. The full request stays on the ticket and its PDF.
- **Revenue Change** — required. It starts empty. The platform holds no price per hour for extra work and no material prices, so the office types the price agreed with the GC.

The change order is added as **Pending**, with the ticket attached as a PDF in its **File** column. The ticket then shows **Change Order Created** with the change order number. Click the number to go to that change order's row in **Change Orders**; the row is marked for a moment. One ticket makes one change order. If that change order is deleted, the ticket goes back to **Signed** or **Not Signed** and a new one can be made.

#### Office note, Void and Delete

- **Office Note** — a note for the office on any ticket. Click **Save Note**. The crew does not see it and it is not on the PDF.
- **Mark Void** — for a ticket that is **Signed** or **Not Signed** and has no change order. Type **Why Is It Void?** (required). It stays on the list. It cannot be undone.
- **Delete Ticket** — only while the ticket is **Open**.

### Proposals and change order proposals

1. Click **New Proposal / Change Order** on **Change Orders**, or **+ Proposal** on **Trade Overview**.
2. Fill **Title**, **Number** and **Date**. For each trade, pick the **Trade** and fill **Price**, **Scope** (one line per bullet) and **Exclusions / Notes**. **+ Add Trade** adds another.
3. Click **Preview PDF** and check it. Then click **Save Proposal**.

The Word file and PDF are made on the **Change Order Template** in Admin, **AI Estimating** (the byOther change order template until the owner loads another one). The change order shows the number, the date, the GC, the project and its site, the project's P number as the original proposal, one row per trade, and the contract sums:

- **Original contract amount** — the original amounts of the project's trades.
- **Previously approved change orders** — the approved change orders, not counting the ones made from this proposal.
- **This change order** — the total of the trades on this proposal.
- **Revised contract amount** — the three added up.

A revision shows **Revision N** next to the number.

**Edit** saves a new revision; earlier files stay. Use **Mark Sent**, **Mark Rejected** or **Mark Approved**. Mark Approved asks for the **Approved Date** and adds one approved change order per trade. When the latest PDF came back signed by everyone, **Mark Approved** sits in the row with the signed date already filled in (see When A Change Order Comes Back Signed above).

### Invoices to the GC

1. On **Progress Billing**, click **+ New Invoice**.
2. Fill the fields and click **Add Invoice**.

- **Trade** — the trade billed.
- **Invoice #** and **Invoice Date** — as on the invoice you sent.
- **Due Date** — optional. It cannot be before the invoice date. When it is blank, the invoice is due by the project's **Payment Terms (Days)**, or 30 days after the invoice date when the project has none.
- **Invoice Amount (What Will Be Paid)** — the total on the invoice. Must be more than zero.
- **Retainage Held By GC (Logged, Not Deducted)** — filled in from the project percent. Change it only if the GC held a different amount.

Click **+ Payment** on an invoice to record a payment: **Date** and **Amount Received**, then **Record**. Use **Retainage Received** only when the GC paid retainage without a separate retainage invoice.

At the end of the job, click **+ Retainage Invoice** for one invoice covering the retainage held. Click **Change %** to change the project's retainage. If older invoices do not match the percent, click **Review And Update**, check the table, and click the Apply button. Nothing changes until you do.

In the **Invoices To The GC** list, **Due** shows the date the invoice is due (point at it to see where the date comes from) and **Status** shows how many days it is overdue. An invoice split over several trades is due on one day for all its lines: the earliest **Due Date** typed on any of them. An invoice that was chased shows a button such as **Chased 2 Times**; click it to read the chase log. Chasing is done in Compliance, **Money Owed To Us**. Deleting an invoice also deletes its chase log, once no line of that invoice number is left; to correct an invoice and keep its log, use **Edit**.

The **Billing Matrix** shows each trade's contract and every invoice by trade, colored by paid, partly paid, unpaid or past due (by the same due date as the list). Click an amount to edit that invoice. **QuickBooks Invoices That May Belong Here** lists invoices waiting to be matched; click **Review And Import**. Type in **Billing Notes** and click **Add Note** to keep pay app dates or what the GC said.

### Subcontractors

1. On **Costs & Payables**, click **+ Add Subcontractor**.
2. Fill the fields and click **Add Subcontractor**.

- **Trade** — the trade, or Project-level.
- **Subcontractor (From Admin)** — the sub must already be set up in Admin.
- **Scope Or Description** — what they are doing. Up to 300 characters.
- **Subcontract Amount** — their contract with us.
- **Final-Payment Hold** — an amount kept back until the end, such as 500 or 1000.
- **Hold Reason** — for example, inspection or punch list.
- **Materials Included** — tick if their price includes materials.

If the subcontractor you choose is unverified, a warning shows under the name as soon as you pick them. It says what is missing or expired and the date, for example "No W-9 on file" or "Certificate of insurance expired 2026-03-15". When you click **Add Subcontractor** you are asked **Add them to this project anyway?** Click **OK** to add them, or **Cancel** to go back. The warning does not stop you. They cannot be paid until their papers are fixed in **Admin**, **Lists**, **Subcontractors**.

Until then their row shows **Unverified: Cannot Pay** and, under the name, **Missing Or Expired** with the same reasons. Both go away by themselves when the papers are fixed.

Under each subcontractor:

- **+ Bill** — enter their bill: **Bill #**, **Bill Date**, **Amount Billed**.
- **Pay Now** — the owner only. Pick the **Bill**, **Payment Date** and **Amount**, then **Record Payment**. It is recorded at once.
- **Request Payment** — for everyone else, Sub Admins included. Pick the **Bill** and **Amount**, type a **Note For The Approver** if the owner should know something (optional, up to 500 characters), and click **Send For Approval**. The owner approves it on the Compliance page, where the note shows under the bill.
- **Pay Without Invoice** — for cash, Zelle, a check on site or a credit. Fill **How Was It Paid?**, **Payment Date**, **Amount** and **Explanation (Required)**. The owner records it at once. For anyone else, Sub Admins included, the form opens as **Request A Payment Without An Invoice** and **Send For Approval** sends it to the owner. The **Payment Date** you typed is kept and filled in when the payment is recorded after approval.
- **Release Hold** or **Re-Hold**, **Edit** and **Remove**.

### Vendor invoices

1. On **Costs & Payables**, click **+ Vendor Invoice**.
2. Pick the vendor in **Vendor (From Admin)**, or type a new one in the box below it. For a new vendor, choose **Save This Vendor For Future Purchases** or the one-time purchase option.
3. Fill **Invoice #** (required), **Invoice Date**, **Invoice Total** and **Description Of The Purchase**.
4. Optional: add **Tracking Numbers**, one per line.
5. Tick the already paid box for a website purchase or card charge, and set **Date Paid**.
6. Split the total across trades. Click **+ Split To Another Trade** for more lines. The lines must add up to the total.
7. Click **Add Invoice**.

The **2. Vendors (Materials, Lodging, Equipment, Purchases)** section folds. Closed, it shows only the totals: **Allocated**, **Paid** and **Balance**. Click the title to open it. The **+ Vendor Invoice** button works either way.

Open, the invoices are grouped by vendor, then by trade, with a total on every line:

- **Vendor line** — the vendor's name, how many invoices, and its allocated, paid and balance. Click it to show or hide that vendor's trades and invoices.
- **Trade line** — the trade's totals for that vendor. **Project-level** is an invoice not put on a trade.
- **Invoice lines** — under each trade, with the invoice number, description, date and amounts.
- **All Vendors** — the total for the project at the bottom.

An invoice split across trades shows under each trade with only the amount put on that trade, so the trade totals add up to the vendor total. The section and the vendors you open stay open the next time you come back on the same device.

On an invoice line, click **Pay** to record a payment, **Edit** to change it, **Tracking** for its packages, or the trash can to delete it from every project.

### Receipts & Supplier Invoices

1. Open the **Receipts & Supplier Invoices** sub-tab.
2. Click **Upload Receipt Or Invoice** and choose a PDF or photo. AI reads the vendor, number, date, tax and each item. Or click **Enter By Hand**.
3. Check **Vendor** (or type a new vendor), **Receipt / Invoice #** (optional), **Date** and **Tax**. Tick **Paid At Purchase** if it was paid at the store.
4. For each line, check the item and amount, pick Materials, Tools, Equipment or Other, and choose where it goes: a project, company overhead (Tools, Insurance, Vehicles & fuel, Office, Software or Other), or Personal (not a company cost). Only active projects are offered. For a project, pick the trade or leave Project-level.
5. Add lines with **+ Add Line**. Click **Save Receipt**.

The tax is shared across the lines by their amounts. If the AI suggests a project from the job name on the receipt, check it. When AI is not connected, the file is still saved and you enter it by hand.

### Tracking numbers

Add them when you enter a vendor invoice or receipt, or later with its **Tracking** button. For a package with no invoice yet, click **+ Tracking Number** in **Deliveries** on **Costs & Payables** and fill **Tracking Numbers** and **What Is Being Delivered**. Project Managers on the job can add them too. **Check Now** asks the carrier right away.

### Notice to Owner

1. On **Documents**, click **Update Notice**.
2. Fill the fields and click **Save**.

- **Status** — Needed, Sent or Not Required.
- **First Furnished Labor/Materials** — the first day we worked or delivered. If blank, the first time clock day on the project is used.
- **Date Sent** — required when the status is Sent.
- **How Sent** — for example, certified mail and its tracking number.
- **Sent To (Owner)**, **Year**, **Document Link** and **Notes**.

### Documents and SharePoint

On the **Documents** tab, the contract comes first (see Contract and invoice schedule above). Under **Notice to Owner**, **Bid Set** shows the plans the bid was priced from and the bid that was submitted:

- **Bid Set Plans** — the newest PDF with BID SET in its name in the job folder's 01. DL. If there is none, the plans uploaded on the lead, the newest one uploaded by the day the bid was submitted. Plans uploaded after the bid are never shown here.
- **Submitted Bid** — the last bid submitted on the lead (not a voided one): its version, date, price, how it was sent, and the proposal file.

- If the project has no folder, click **Create Folder In SharePoint**. Then use **Open The Project Folder**.
- **Open The Project Folder**, and **Open The Job Folder** on the From The Lead card and the Bid History tab, always open the folder where it is now, even after it was renamed or moved in SharePoint. The app looks the folder up each time and saves its new address.
- If the folder was deleted from SharePoint, the owner, a Sub Admin or the Exec Assistant can click **Open The Project Folder** to find it again or make a new one in the usual place. Anyone else sees a page saying who can do it.
- If SharePoint cannot be reached, a page says so. Try again shortly.
- Click **+ Add Document**, pick the **Type**, give an optional **Name**, and choose a **File** or paste a **Link**. Click **Add**.
- Files go into the project's numbered SharePoint folder (contracts in 04. Documents, approved change orders in 03. Change Orders), named with the contract code.
- **Send For Signature** emails a PDF through DocuSign to up to three signers in order. The signed PDF comes back into the list. When the PDF is a change order that is not approved yet, the office gets the **Change order signed** alert.

### Labor and jobsite location

The **Labor** tab lists time clock entries. A supervisor's hours show as **Whole Job**. They count in the project's labor cost and profit, are shown as **Whole Job (Supervisors)** in the cost summary by trade, and are not counted in the warning about cost not tied to a trade. The office can **Edit** or delete one; labor cost updates everywhere. Under **Jobsite Location For The Time Clock**, click **Set From Project Address** (it finds the address on the map; if the map service cannot be reached it says so, try again shortly), or fill **Latitude**, **Longitude** and **Radius (Miles)**, tick **Require Location To Clock In**, and click **Save Location**.

## Rules And Why

- Billing on a trade cannot be more than its original contract plus approved change orders. Why: you cannot bill for work that is not in the contract; add the change order first.
- An approved change order needs an approved date, and each CO # is used once per project. Why: the date and number tie it to the GC's paperwork.
- Only approved change orders change the contract. Why: pending ones may never be signed, so they are shown apart.
- A signed change order is not approved by the platform. It raises one alert and offers **Mark Approved** with the signed date; a person clicks it. Why: approving changes the contract, and the GC's approval date is not always the day of the last signature.
- **Mark Approved** on a signed proposal asks you to confirm first; on a signed change order it does not. Why: approving a proposal adds change orders to the contract, one per trade, and that should not happen on a slip of the mouse.
- The signed alert goes to the owner, Sub Admins and the Exec Assistant, once for each signature request. Why: they are the roles that approve change orders, and the same news must not arrive twice.
- The invoice amount is what will be paid; retainage is logged beside it and never taken off. Why: it matches the invoices we send, and retainage is billed once at the end on the retainage invoice.
- A due date cannot be before the invoice date, and payments cannot be more than the invoice. Why: it keeps what is owed to us right.
- Subcontractor bills cannot be more than the subcontract, and payments cannot be more than the bills. Why: raise the subcontract first, so the cost on the job is true.
- A held final payment is not paid until you click **Release Hold**. Why: it keeps money back until inspection or punch list is done.
- A subcontractor without a W-9 and valid insurance or exemption cannot be paid. Only the owner can go ahead, and the payment is marked as made while unverified. Why: it protects the company from uninsured work and 1099 problems.
- Adding an unverified subcontractor to a project warns and does not stop you. The warning uses the same check as payment and stays on their row until the papers are fixed. Why: the problem should be seen the day they are put on the job, not the day they are to be paid, but the owner decided the job must not be held up by it.
- Only the owner pays subcontractors directly. Every subcontractor payment entered by anyone but the owner waits for the owner's approval; only the owner approves or declines. Why: the owner asked to be the one approval for every payment that is not the owner's own. Before, the owner and Sub Admin both paid directly and a request needed someone other than the person who asked, so that two people saw every payment.
- Only the owner changes the amount of a recorded subcontractor payment. A Sub Admin can correct its date; in **Edit** on a bill the amount is shown but cannot be typed over. To pay more, send a new request. Why: otherwise a small approved payment could be changed into a large one by one person.
- Payments to vendors (suppliers) are not covered by an approval step. Why: the approval rule was made for subcontractors.
- Only the owner and Sub Admin delete a subcontractor payment, or a bill or subcontract that has a payment recorded under it. Deleting a payment that came from an approved request puts the request back to **Approved**, ready to be paid again; correcting a payment's date or amount keeps it tied to its request. Why: deleting a payment is as serious as making one, and a request must not stay Paid with no payment behind it.
- **Choose From SharePoint** starts in the company's own folder and shows nothing outside it. Why: the same SharePoint library can hold other files, and the platform's access must not be a way to open them.
- A bid set added to the job folder in SharePoint shows under **Bid Set Plans** within a minute. Why: the project page asks SharePoint once a minute at most, so the page opens faster.
- A payment without an invoice needs an explanation. Why: it still counts against the subcontract and on the 1099 totals.
- Vendor invoice lines must add up to the total, and every receipt line must go to a project or to company overhead. Why: every dollar spent lands somewhere.
- A vendor cannot have two invoices with the same number. Why: it stops the same bill being entered twice.
- A trade with change orders, costs or billing cannot be removed. Why: those records would lose their trade. Remove them first.
- An approved change order that brings in a trade the project did not have is added as that trade (its amount the original contract, its CO # the description), unless you choose Change Order on the line. Only an approved change order can become a new trade, because a trade's original contract counts in the contract at once; a pending one is added as a change order. A trade already on the project cannot be added again as a new trade, and a new trade cannot start below zero. Why: the next change order for that trade should be the first one against it, not a change order on top of a change order.
- A trade's description is up to 2,000 characters. Why: it is a short note on what the trade covers, shown small under the name.
- The project address must be in Florida and verified. Why: it is used for the time clock fence and the Notice to Owner.
- A Notice to Owner is due 45 days after labor or materials were first furnished. Why: that is the Florida deadline. Confirm the rule with your attorney.
- Tracking numbers are 8 to 40 letters and numbers, up to 20 at a time. Why: the carrier is worked out from the number.
- Files can be PDF, PNG, JPG, DOCX, XLSX, CSV or TXT, up to 25 MB. The same file is never saved twice. Why: it keeps files safe and the folder clean.
- Only the owner can delete a project, and the name must be typed. Why: it is removed from every total. If money is still owed, mark it inactive instead.
- Pay per crew member is shown to the owner only. Why: it would show each person's pay rate.
- An extra work ticket has no price, and neither has its PDF. Why: the GC signs that the work was asked for and done; the price follows by change order.
- A ticket that is signed, or saved as Not Signed, can no longer be changed by anyone; the office can only add an **Office Note**. Why: it must stay exactly what the GC signed and what the office was told.
- A signed ticket is never deleted. The office marks it **Void** with a reason instead. A voided ticket raises no alerts and cannot become a change order. Why: a signed paper is a record, even when it turns out not to be needed.
- A ticket is signed, or saved as Not Signed, only as it was read. If it was changed after the signing screen was opened, the platform shows it again first. Why: the GC must sign what is really on the ticket.
- A photo on a ticket must be a sound JPG or PNG. A damaged picture is refused. Why: a damaged picture cannot be printed on the ticket's PDF.
- One ticket makes at most one change order, always **Pending**. Why: the same extra work must not be billed twice, and only approved change orders change the contract, which a person decides.
- **Revenue Change** is never filled in from a ticket. Why: the platform holds no price for extra work; the only rates it holds are employees' pay, which is a cost and not a price.
- A ticket that has been **Signed** or **Not Signed** for more than 7 days with no change order raises one alert to the owner, once for that ticket. Why: extra work that is not priced and sent is not paid.
