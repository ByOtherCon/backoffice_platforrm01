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

When you untick **Active** on a project (this closes it), a window named **Quantities Installed** opens when a trade our own crew worked on has no quantity yet. It asks for the real quantity installed for each trade. Fill it in and click **Save Quantities**, or click **Skip For Now** and fill it in later on the project's **Labor** tab. How to fill it out is under **Quantities installed** below.

### Inside a project

Under the project name you see its contract code (C plus a number), and its GC, client and address. Under the address is one row of links: **Open The Project Folder**, **Contract** (when a contract is saved) and **Bid Set Plans** (when the plans the bid was priced from are found; it appears a moment after the page opens). A summary shows **Contract Value**, **Billed To Date**, **Billed, Not Paid**, **Still To Bill**, **Total Cost** and **Projected Profit** with a margin ring: Strong is 20% or more, Fair 10% to 20%, Thin under 10%, Loss below zero. **Where Each $1.00 Of The Contract Goes** splits the contract into subcontractors, vendors, labor and profit. **What Stands Out** points out unpaid invoices, cost running ahead of billing, cost not tied to a trade, and trades losing money.

The project has these tabs:

- **Trade Overview** — each trade, with its description in small print under the name, its original contract, approved change orders, billing, cost and profit. Trades, change orders and proposals can be added from here.
- **Change Orders** — change orders and the proposals we write on the change order template.
- **Labor** — the labor budget in hours for each trade, the quantities installed on a closed project, hours from the time clock and the jobsite location.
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
- **Added Hours (Labor Budget)** — optional, office only. The crew hours this change order adds to its trade's labor budget. They count only while the **Status** is Approved. A Project Manager does not see this box and cannot change the hours. A Project Manager on the project can still approve, reject, move to another trade or delete the change order, and its Added Hours follow it.

To read a change order with AI, click **From A Document** (on **Change Orders** or **Trade Overview**), then **Upload Change Order PDF** or **Choose From SharePoint**. Check **CO #**, **Status**, **Approved Date** and **What Changed**. Then, for every line:

- **Line** — what the line covers. Change it if needed.
- **Trade** — the trade it is for.
- **Add As** — **Change Order** adds it to that trade as a change order. **New Trade** adds the trade to the project: the amount is its original contract, and the line with the CO # is its description (for example CO 1 – New ACT ceiling at the lobby). A trade not on the project yet starts as New Trade when the **Status** is Approved. Only an approved change order can be added as a new trade; while it is Pending, add the line as a change order, and it counts in the contract once it is approved. A trade already on the project must be a change order.
- **Amount** — the price. Use a minus sign for a deduct (a change order only).

Click **Add To Project**. Each trade kept as a change order gets its own change order. If the AI cannot read the file, type the lines in by hand; the file is still kept. Use **Add File**, **Replace** or **Remove** in the **File** column for the paper copy.

#### How long a change order has been waiting

Under the **Status** of every **Pending** change order the list shows its age, for example **12 Days Since Sent**. The days are counted from the day its file was first sent with **Send For Signature**. A change order that was never sent is counted from the day it was added (**20 Days Since Added**). A change order added before the platform kept that day is counted from the day its file was saved, and shows no age when it has no file. The list of proposals shows the same under **Draft** and **Sent**: the days since **Mark Sent** or **Send For Signature**, whichever came first, or since the proposal was written.

#### When a change order comes back signed

When everyone has signed a change order sent with **Send For Signature**, and it is not approved yet, the owner, every Sub Admin and the Exec Assistant get the alert **Change order signed** with the project and the CO #. It is listed in each person's daily alert email the next business morning. Nothing is approved by the platform. On **Change Orders** the row shows **Signed** with the date, and **Mark Approved** with the **Approved Date** already filled in with the day it was signed.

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

Click **Open** on a line to see everything: the request, who asked, whether it was night or after-hours work, whether it was a return trip to the job, crew hours by trade, materials, the photos, the signature with the printed name and the time, and **Open The Ticket As A PDF**. A ticket and its PDF never show a price. Once a ticket has its change order, the office also sees **How The Price Was Suggested** on the ticket.

When a ticket is signed or saved as Not Signed, the owner, every Sub Admin, the Exec Assistant and the project managers on the project get the alert **Extra work ticket signed** (or **not signed**) with the project name, the ticket, who asked and the crew hours. It also says when the ticket is night work or a return trip. It never gives a price. It is listed in each person's daily alert email the next business morning.

#### Start a ticket from the office

1. On **Change Orders**, click **+ Extra Work Ticket**.
2. Fill in **Date Of The Work**, **What The GC Asked For**, **Who Asked (Name)**, **Who Asked (Company)**, **Crew Hours By Trade** and, if any, **Materials Used**. Tick **Night Or After-Hours Work** only when the work was done at night or after hours. Tick **Return Trip To The Job** when we came back to the job for this work: an add-on, or to fix something that is not our fault or not part of our scope. Click **Save Ticket**.
3. On the ticket, add photos with **+ Add Photo**, then click **Get GC Signature** or **Save As Not Signed**.

The fields and limits are the same as on the Time Clock. The office is not held to 14 days back; the date still cannot be in the future.

#### Create the change order

1. Open a ticket that is **Signed** or **Not Signed** and click **Create Change Order**.
2. The **Add Change Order** form opens, filled in from the ticket. Check it and change anything.
3. Click **Create Change Order**.

- **CO #** — required and unique on the project. It starts empty.
- **Trade** — starts on the ticket's trade with the most hours, when the project has that trade. When the project has none of the ticket's trades, it starts on **Choose the trade…** and a note says so: choose the trade yourself before saving.
- **Description** — starts with the ticket number and date, the request, who asked, the hours by trade, the materials, night work or a return trip when the ticket says so, and who signed. Up to 1,000 characters. A long request is shortened, ending in three dots, so that who asked, the hours, the materials and who signed still fit. The full request stays on the ticket and its PDF.
- **Materials** — optional, in dollars, with at most two decimals. It starts empty. Type the price of the materials yourself; the materials written on the ticket are listed under the box. What you type is added to the suggested price as its own line.
- **Add Trip Charge** — a tick box. It starts ticked when the ticket says **Return Trip To The Job**, and you can change it. When ticked, the trade's **Trip Charge** is added as its own line on top of labor and materials. When no amount is set for the ticket's trade, the box cannot be ticked and says so: the owner sets the amount in Admin, **AI Estimating**, **Minimum Ticket And Trip Charge**. On a ticket saved **Not Signed**, the line under the box says the return trip is the supervisor's word only.
- **How The Suggested Price Was Worked Out** — a box you read, not one you fill in. It shows the estimating sheet the labor came from with the date the sheet was last changed, each line of the working, then **Labor**, **Materials**, **Trip Charge** and the total. It is worked out again on the screen as you type **Materials** or change **Add Trip Charge**.
- **Revenue Change** — required. It starts at the suggested price and follows it as you type **Materials** or change **Add Trip Charge**. It starts empty, with the reason, when the crew hours could not be priced. It is a suggestion: change it to the price agreed with the GC. Once you type your own figure there, it stays, also when the suggestion later comes to the same number; the box above still shows the suggestion. Empty **Revenue Change** and it follows the suggestion again.

#### The suggested price

The suggested price is **Labor** plus **Materials** plus the **Trip Charge** when **Add Trip Charge** is ticked. It never starts below the **Minimum Ticket**.

Labor follows the pricing rules of the estimating sheet in use, the same sheet and rules as the **Price Calculator**. The platform holds no rate of its own. Each line of the working is shown:

1. The trade's crew day rate from its tab on the sheet, divided by the people and the hours the sheet writes beside that rate. That gives the price per hour.
2. Each line of crew hours on the ticket: people times hours each, times that price per hour.
3. The night/after-hours differential from OVERALL RULES, on labor only, when the ticket says **Night Or After-Hours Work**.
4. Overhead & Insurance from OVERALL RULES, unless the sheet prices that trade at cost. The box says which.
5. The trade's total, rounded up to whole dollars as the Price Calculator does.

Labor is not priced, and the box gives the exact reason after **Not Priced**, when:

- The trade's tab prices labor by the amount of work (per square foot, linear foot or item) and has no price by the hour or the day.
- The tab gives a crew day rate but does not say how many people or how many hours make that day. Write the crew size and the hours in a day beside that rate on the sheet and the hours are priced from then on.
- The cell with the crew day rate can be read two ways: it writes more than one crew size or more than one number of hours, the day rate is not the first number in it, or it writes a price per hour that is not the day rate divided by the crew's hours. Correct the cell on the sheet.
- The sheet has no tab for the trade, or a percent the price needs is not on OVERALL RULES.
- The estimating sheet cannot be read, for example when SharePoint is not connected or its folder could not be opened. The box gives the reason SharePoint gave.
- SharePoint took too long to answer. The form does not wait for it: open the ticket again in a minute.
- The ticket has several trades and one of them cannot be priced. The working for the others is shown.

What **Revenue Change** starts at then depends on why:

- The sheet does not price the trade by the hour at all (for example Framing & Drywall and Painting), or has no tab for it. **Revenue Change** starts at a starting figure: **Materials** plus the **Trip Charge**, plus any hours of another trade the sheet could price, raised to the **Minimum Ticket**. The box says it is a starting figure and lists the hours on the ticket. Price that labor yourself and add it. Night work adds nothing for the hours the sheet does not price. When the trade has no amount set and no materials are typed, **Revenue Change** starts empty.
- Hours that the sheet does price could not be priced this time (the sheet could not be read, SharePoint was slow, a rate cell is unclear). **Revenue Change** stays empty whatever you type in **Materials**, and a note names the **Minimum Ticket / Trip Charge**. Price the hours, add the materials and the trip charge, and charge at least the minimum.

After **Not In The Price** the box says what the suggestion leaves out. Until you type a price in **Materials**, the materials written on the ticket are listed there, because the sheet holds no price for them. Lifts, rentals, hotel nights and the estimating sheet's own minimum charge for a trade are never in it.

#### The Trip Charge And The Minimum Ticket

The owner sets one amount for each trade in Admin, **AI Estimating**, **Minimum Ticket And Trip Charge**. The same amount is used two ways.

- **Trip Charge** — added to labor and materials when we return to a job for an add-on ticket or to fix something that is not our fault or not part of our scope. It is its own line in the box, with the trade and the amount. It is added when **Add Trip Charge** is ticked, which starts ticked on a ticket that says **Return Trip To The Job**.
- **Minimum Ticket** — the least any ticket in that trade starts at. When labor, materials and the trip charge together come to less, **Revenue Change** starts at the minimum. The box shows the lines above it, then the line **Minimum Ticket** with the trade and the amount.

More on how the two work:

- On a return trip the trip charge alone already meets the minimum, so the minimum adds nothing on top. The amount is never counted twice.
- When the total comes to the minimum or more, it stands, and the box says the minimum did not raise it.
- A ticket with several trades uses one amount for the whole ticket: the highest among its trades that have one. That is one trip charge and one minimum. Two trades never add two.
- A trade with no amount set has no trip charge and no minimum. **Add Trip Charge** cannot be ticked, and the form says where the owner sets the amount.
- When you untick **Add Trip Charge** on a ticket that says **Return Trip To The Job**, or tick it on one that does not, the box says so.

The suggested price is still a suggestion. Change **Revenue Change** to the price agreed with the GC.

The box also carries notes for you to read before you send a price:

- When the trade's tab on the sheet has its own minimum charge (Demolition: a number of crew-days) and the hours come to less, the note gives that minimum and its amount and says it is not applied. It is only a note. The minimum that counts on a ticket is the owner's **Minimum Ticket**.
- When the ticket was saved **Not Signed** and says **Night Or After-Hours Work**, the note says the night work is the supervisor's word only. The differential is in the suggestion; confirm the night work before you charge it.
- When the ticket was saved **Not Signed** and says **Return Trip To The Job**, the note says the return trip is the supervisor's word only. The trip charge is in the suggestion; confirm the return trip before you charge it.

When the change order is created, the platform keeps how the price was suggested with the ticket: the sheet and its date, each line, the labor, the materials you typed, the trip charge, whether the **Minimum Ticket** raised the total, the suggested price, the amount the change order was created at and who created it. The total is worked out again by the platform when the change order is created, from the materials and the tick you sent. Open the ticket to read it under **How The Price Was Suggested**. The change order itself has no notes box, so the record is kept on the ticket. It is never shown on the Time Clock or on the ticket's PDF.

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

### Pay applications

A pay application is the monthly request for payment sent to the GC: a summary page and a continuation sheet with one line per item of work. It is made on **Progress Billing**, in the **Pay Applications** card, and it becomes the invoice. The office makes and submits them; a project manager on the project can open them and their PDF.

#### The schedule of values

The schedule of values is the list of lines every application bills against. It starts with one line for each trade (its contract amount) and one for each approved change order. A trade or change order with no amount has no line. A change order that takes money off is a line with a minus amount.

1. Click **Edit Schedule Of Values**.
2. Change a **Description Of Work** to rename a line.
3. Click **Split** to break a line into two, then type each **Scheduled Value**. Click **Remove** to take a split line out.
4. Click **Save Schedule**.

- The lines of a trade must add up to that trade's contract amount, and the lines of a change order to its amount. The form shows what is still to place.
- The total always equals the contract plus approved change orders.
- After the first pay application is started, the schedule is locked. Lines can still be renamed. They cannot be split, removed or given another value.
- A change order approved later gets its own line when the next application is started. Until then the card says it is waiting. A trade added to the project later gets its line the same way.
- If a change order that was already billed is deleted or is no longer approved, its line stays and is marked. The card says the schedule no longer adds up to the contract.
- A line nothing was billed on leaves by itself when the next application is started, if its change order was deleted or is no longer approved. If its change order was moved to another trade, the line moves with it.

#### When the schedule no longer adds up

After the first application the schedule does not follow a change to a trade's contract amount, or to a change order's amount. The card marks the line and says how far apart the schedule and the contract are. Until they agree, **+ New Pay Application** and **Mark Submitted** are refused, because the form would show a contract sum the platform does not hold.

To put it right:

1. Put the trade's contract amount or the change order back as it was. A change order that was un-approved is approved again. A change order that was deleted is added again for the same trade and the same amount; it takes its line back when the next application is started.
2. Enter the real change as a new change order and approve it. It gets its own line.
3. If a draft is open and a line nothing was billed on is still marked, click **Delete Draft** and start the application again.

#### Start an application

1. Click **+ New Pay Application**.
2. Pick **Period To**, the last day of the work the application covers. Click **Start Application**.

It gets the next number for the project (1, 2, 3). **From Previous Application** is filled in from the earlier applications, and from any invoice on the project that was not made by an application. Only one application can be a draft at a time.

#### Fill in the lines

- **Percent Complete** — how far the line is to date, 0 to 100. **This Period** is worked out.
- **This Period** — the dollars of work done this period. **Percent Complete** is worked out. Type one or the other.
- **Stored Materials** — materials on site now that are not installed yet. Next month, when they are installed, clear this and count them in **This Period**.
- **Total Completed And Stored**, **Balance To Finish** and **Retainage** are worked out as you type.

A line cannot go past its **Scheduled Value**. The row turns red and the application is not saved; extra work goes in as a change order. A line also cannot go below what was already billed on it.

**Retainage** is the project's **GC retainage %** on what each application bills, line by line, rounded to the cent on each line. The retainage to date on a line is the sum of what each application held on it. So it can be a cent or two away from the percent of **Total Completed And Stored**, and further when the percent was changed between applications. The summary, the continuation sheet and the retainage logged on the invoice always agree with each other. Changing the percent later changes the applications made after that, not the ones already sent.

The box under the lines shows the nine figures of the summary page: **Original Contract Sum**, **Net Change By Change Orders**, **Contract Sum To Date**, **Total Completed And Stored To Date**, **Retainage**, **Total Earned Less Retainage**, **Less Previous Certificates For Payment**, **Current Payment Due** and **Balance To Finish, Including Retainage**. Each one is the sum of the lines, to the cent.

Click **Save Draft** to keep it. Click **Save And Open PDF** to see the form. A draft changes nothing in billing, and its PDF is marked as a draft. **Delete Draft** removes it.

#### The PDF

The PDF is titled **Application For Payment**. Page 1 is the summary: the GC, our company name, the project, the application number, **Period To**, the contract date when the project has one, the nine figures, and blank lines for the signature, the notary and the GC's certificate. The next pages are the **Continuation Sheet** with columns A to I. A long schedule runs over several pages, each ending with **Total To Here**, and the last with the **Grand Total**. It is our own layout. If the GC requires a published form, copy the figures onto that form.

The company name on the form comes from **Company Name On Forms** in the card. The owner clicks **Change** to set it. When it is not set, the name of the connected QuickBooks company is used, or the line is left blank.

#### Mark it submitted

1. Open the draft and click **Mark Submitted**.
2. Fill **Invoice #**, **Invoice Date** and, if needed, **Due Date**. Click **Mark Submitted** again.

- **Invoice #** must be free on the project. Type the number the invoice has in QuickBooks, so the two are matched later.
- If the QuickBooks invoice with that number was already imported to the project, submitting is refused, because that invoice is counted as billed before. On the **QuickBooks** tab click **Update From QuickBooks** on it, which takes it off the project. Then mark the application submitted with that number and import the QuickBooks invoice again. It is matched to the application and counted once.

Submitting makes the invoice in **Invoices To The GC** for the **Current Payment Due**, one line per trade billed, with the retainage logged beside it. From there it works like any invoice: payments, Money Owed To Us, the Billing Matrix and the alerts. The application is then locked. A mistake is corrected on the next application.

The invoice shows **Pay Application** and its number. Only its **Due Date** can be changed in the list. It cannot be edited or deleted there, and **Review And Update** for retainage leaves it alone. Its **Invoice #** belongs to it: no other invoice, and no retainage invoice, can be added or renumbered under that number.

A payment typed in on this invoice and the same payment coming from QuickBooks are never both counted. If both are there, the QuickBooks payment is not added and the message says to remove the one typed in by hand.

#### Reopen (owner only)

The owner can click **Reopen** on the latest submitted application. This removes the invoice it made and turns the application back into a draft with what was typed. It is refused when the invoice has a payment on it, when it is matched to a QuickBooks invoice, or when a later application was started.

If a lien waiver was already produced for that invoice, the platform says so and asks again before reopening, because the waiver may already be with the GC. The waiver stays in the list, marked **For An Earlier Version Of This Invoice**. Produce a new waiver after the application is submitted again.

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

**Billing By Trade** shows each trade's contract, work billed, retainage held, received, owed and balance to finish. The **Billing Matrix** shows each trade's contract and every invoice by trade, colored by paid, partly paid, unpaid or past due (by the same due date as the list). Click an amount to edit that invoice. **QuickBooks Invoices That May Belong Here** lists invoices waiting to be matched; click **Review And Import**. Type in **Billing Notes** and click **Add Note** to keep pay app dates or what the GC said.

### Lien waivers to the GC

A lien waiver is our signed statement to the GC that we give up our lien for the work a payment covers. The GC usually asks for one with each invoice. The platform fills in the Florida form for a progress payment and keeps it with the invoice.

There are two kinds:

- **Conditional** — given before we are paid. It is for the amount the invoice asks for, and it only takes effect when that payment is received.
- **Unconditional** — given after we are paid. It can be produced only once the payment for the whole invoice is recorded in **Invoices To The GC**.

To produce one:

1. On **Progress Billing**, find the invoice in **Invoices To The GC** and click **Lien Waiver**. For an invoice made by a pay application, you can also click **Lien Waivers** on the application's row in **Pay Applications**.
2. Check the fields.
3. Click **Produce Conditional Waiver** or **Produce Unconditional Waiver**. The PDF opens.
4. Print it, have it signed by hand, and send it to the GC.

- **Owner Of The Property** — filled in with the project's **Client**. Change it if the owner of the property is someone else. If you clear it, the form prints a line to write on.
- **Work Furnished Through** — filled in with the pay application's **Period To**, or the invoice date for an invoice typed by hand. The waiver covers work up to this date.
- **Date On The Waiver** — today is filled in.

The rest is filled in for you: our company as lienor (the **Company Name On Forms** in the Pay Applications card), the GC as customer, the amount the invoice asks for, and the project name and address as the property.

Every waiver produced is kept in the project's **Documents** under the type **Lien Waiver**, and in the project's SharePoint folder when SharePoint is connected. Under the invoice number a link such as **Lien Waivers: Conditional** opens the list: which waiver, the amount, the dates, when it was produced, by whom, and **Open PDF**. If the file is later deleted from Documents, the row stays and shows **File Removed**.

A waiver is a record of what was produced that day. When something changed afterwards, the list and the link say so in red:

- **For An Earlier Version Of This Invoice** — the invoice was removed after the waiver was produced (a reopened pay application, or a deleted invoice). The waiver does not belong to the invoice that has the number now.
- **Invoice Changed** — the invoice now asks for a different amount than the waiver says.
- **Payment No Longer Recorded In Full** — on an unconditional waiver: a payment was removed and money is owed on the invoice again.

Check with the GC which waiver they hold, and produce a new one if needed.

A pay application must be marked **Submitted** before a waiver can be produced for it, because the waiver is for the invoice it makes. No progress-payment waiver is produced for a retainage invoice. Final-payment waivers are not produced here.

The unconditional waiver is the form in section 713.20(4) of the Florida Statutes, word for word. The conditional waiver is that form with the word CONDITIONAL in the title and a short paragraph of our own saying it depends on the payment being received. That paragraph is not the statute's wording, so the bottom line of the conditional PDF says it is based on the statutory form with a condition added, not that it is the statutory form. Have your attorney confirm both forms before the first use.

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
- **Lien Waiver Form** — the blank waiver to send them. See below.

#### Lien waivers from subcontractors

Each payment to a subcontractor should have their signed lien waiver on file. Under the subcontractor's bills, a second table lists every payment with **Payment Date**, **Bill #**, **Paid** and **Lien Waiver**:

- **Missing** — nothing is on file for that payment.
- **On File** — the signed waiver was uploaded. **Open** shows it. Under it you see who filed it and when. A project manager on the project sees this table too and can open the waiver, the same as the other documents of their project.
- **Not Required** — someone marked that no waiver is needed, with the reason.

On each payment:

- **Upload Signed Waiver** — choose the waiver the subcontractor signed and sent back. PDF, PNG or JPG. It is kept in the project's **Documents** under **Lien Waiver**. **Replace** puts a new file in its place. If the same file is already in the project's Documents as a **Lien Waiver**, that entry is used and not saved twice. One of our own waivers to the GC cannot be uploaded here.
- **Not Required** — type the **Reason (Required)**, up to 300 characters, and click **Mark Not Required**. Use it for a credit where no money was paid, for example.
- **Form** — opens the blank waiver for that payment, to send to the subcontractor.
- **Remove** takes the waiver or the Not Required mark off the payment again. The file that was uploaded for it is removed from Documents. A file that was already in Documents before it was attached to the payment stays there.

To send a subcontractor the form before a payment, click **Lien Waiver Form** under their name:

1. Choose **Waiver**: **Conditional (Before They Are Paid)** or **Unconditional (After They Are Paid)**.
2. Type the **Amount** of the payment and choose **Work Furnished Through**.
3. Check **Owner Of The Property** (filled in with the project's **Client**).
4. Click **Open PDF**, then save or print it and send it to them.

The form is the same Florida form, with the subcontractor as lienor and our company as their customer. The conditional version adds the same paragraph of our own; have your attorney confirm the forms before the first use. The date and the signature are left for them. The blank form is not kept; the signed one they send back is what you upload.

When the waiver for a subcontractor's last payment on the project is missing, a yellow note under their name says so. It names the payment, its date and its bill. The same note shows in **Request Payment**, **Pay Now** and **Pay Without Invoice**, and on the Compliance page where the payment is approved and recorded. It is a reminder only. The payment is never stopped.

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
- Lien waivers produced for the GC, and the signed waivers uploaded for subcontractor payments, are listed here under the type **Lien Waiver**.
- Files go into the project's numbered SharePoint folder (contracts in 04. Documents, approved change orders in 03. Change Orders), named with the contract code.
- **Send For Signature** emails a PDF through DocuSign to up to three signers in order. The signed PDF comes back into the list. When the PDF is a change order that is not approved yet, the office gets the **Change order signed** alert.

### Labor budget

The **Labor** tab starts with **Labor Budget**: one line for each trade, in hours. It shows no pay rates and no labor cost, so everyone who can open the project can read it. The owner, Sub Admins and the Exec Assistant type the numbers; a Project Manager reads them.

- **Budget Hours** — the hours of our own crew the trade should take on this job. Click **Edit** on the trade and type it. Leave it empty for no budget. Added Hours of the trade's approved change orders are added on top, and the line shows both parts.
- **Hours Worked** — the Time Clock days costed to this project and trade, the same hours the list below adds up. A day counts once the person has clocked out. A supervisor's day (**Whole Job (Supervisors)**) and hours with no trade (**Project-Level (No Trade)**) are shown on their own lines and count against no trade's budget.
- **Percent Of Budget Used** — Hours Worked divided by the budget. The bar is green, turns amber at 80% and red at 100%. A trade with hours and no Budget Hours says **No Budget**.
- **Hours Left** — the budget minus Hours Worked. The last line, **Trades With A Budget**, adds the trades up. It says how many hours are left or over across them, and how many trades are over their own budget, so one trade's spare hours never hide another trade's overrun.
- **Percent Complete** — how far along the trade is, 0 to 100. Click **Edit** and type it; it is dated the day you save it. When a pay application is submitted after you typed it, the trade's percent on the latest submitted application is used instead and the line says **From Pay Application** with its number. That percent is the trade's completed and stored to date divided by its scheduled value, over all the trade's lines, change order lines included. To use your own number again, type it again; it holds until the next pay application is submitted. A pay application that bills nothing on a trade yet does not replace the number you typed for that trade. After a change order is approved, type a new **Percent Complete** for its trade: the last pay application does not include the change order, so its percent is too high until the next application is submitted.
- **Projected Hours At Finish** — Hours Worked divided by Percent Complete. It is shown once the trade is at least 10% complete.
- **Over Or Under Budget** — the projected hours compared with the budget, in hours and as a percent. It is red when the projected hours are more than 10% over the budget, and amber when they are over by less.

A project made from a lead starts with every **Budget Hours** empty. The estimate holds prices, and for some trades crew days, but no labor hours, so there is nothing to fill in from. Type the budget for each trade when the job starts.

The owner and the Project Managers on the project get three alerts for a trade, in the bell and in their daily alert email, each one once:

1. **Labor at 80% of budget** — Hours Worked reached 80% of the budget.
2. **Labor budget used up** — Hours Worked reached the whole budget.
3. **Labor projected over budget** — the projected hours are more than 10% over the budget.

The platform checks every hour. A trade with no budget, and an inactive project, raise nothing. A trade that jumps past 100% in one step raises only the second alert. An alert can come again only after the budget was raised (typed higher, or a change order with Added Hours was approved) and the trade is back under the line. This is looked at right when the budget is saved, so hours posted soon after still raise the alert for the new budget. Hours moved to another trade, or a **Percent Complete** corrected, do not bring an alert back: after a correction like that, watch the bar on this tab.

### Quantities installed

When a project is closed, the office types how much of each trade was really installed. With the Time Clock hours this gives the real hours per unit, which the company uses to check future estimates. The card **Quantities Installed** is on the **Labor** tab of a closed project, under the labor budget. It shows hours and quantities only, no pay and no cost, so everyone who can open the project can read it. The owner, Sub Admins and the Exec Assistant type the numbers.

1. Untick **Active** on the project in the **Projects** list. The window **Quantities Installed** opens by itself when a trade with Time Clock hours has no quantity yet. It does not open for a job with no Time Clock hours, or when every quantity is already typed. Later, open the project's **Labor** tab and click **Type Quantities** or **Edit Quantities**.
2. For each trade, type **Quantity Installed** and choose its **Unit**, for example 1,200 LF of wall or 3,500 SF of ceiling. The first units offered are the ones the Price Calculator uses for that trade. After them come **LF**, **SF**, **SY**, **EA** and **HR**. You may choose any unit on the list.
3. Leave a quantity empty when it is not known. Click **Save Quantities**.

- **Quantities Missing** — shown on the card of a closed project while a trade our own crew worked on has no quantity.
- **Time Clock Hours** — the same hours the labor budget counts: the days costed to the trade. A supervisor's whole-job days are not in them.
- **Hours Per Unit** and **Units Per Hour** — the Time Clock hours divided by the quantity, and the other way round. Hours per unit are shown to four significant digits, so very fast work (a small part of an hour per square foot) is not rounded away.
- **No Time Clock Hours: No Rate** — a trade done only by subcontractors. A quantity is optional for it and it is never counted as missing.
- **Company Average** — **Counted** when the trade is in the company average shown in Admin, AI Estimating. **Left Out** shows the owner's reason.
- **Leave Out** and **Put Back** — owner only. **Leave Out** asks for a **Reason** (an unusual job) and takes this job's trade out of the company average. The quantity and the hours stay, and **Put Back** returns it.

Quantities can be corrected at any time with **Edit Quantities**. A project that is made active again is not counted in the company average until it is closed again; its quantities are kept.

### Labor and jobsite location

Below the labor budget, the **Labor** tab lists time clock entries. A supervisor's hours show as **Whole Job**. They count in the project's labor cost and profit, are shown as **Whole Job (Supervisors)** in the cost summary by trade, and are not counted in the warning about cost not tied to a trade. The office can **Edit** or delete one; labor cost updates everywhere. Under **Jobsite Location For The Time Clock**, click **Set From Project Address** (it finds the address on the map; if the map service cannot be reached it says so, try again shortly), or fill **Latitude**, **Longitude** and **Radius (Miles)**, tick **Require Location To Clock In**, and click **Save Location**.

## Rules And Why

- Billing on a trade cannot be more than its original contract plus approved change orders. Why: you cannot bill for work that is not in the contract; add the change order first.
- An approved change order needs an approved date, and each CO # is used once per project. Why: the date and number tie it to the GC's paperwork.
- Only approved change orders change the contract. Why: pending ones may never be signed, so they are shown apart.
- A signed change order is not approved by the platform. It raises one alert and offers **Mark Approved** with the signed date; a person clicks it. Why: approving changes the contract, and the GC's approval date is not always the day of the last signature.
- **Mark Approved** on a signed proposal asks you to confirm first; on a signed change order it does not. Why: approving a proposal adds change orders to the contract, one per trade, and that should not happen on a slip of the mouse.
- The signed alert goes to the owner, Sub Admins and the Exec Assistant, once for each signature request. Why: they are the roles that approve change orders, and the same news must not arrive twice.
- A pay application line cannot be billed past its scheduled value or below what was already billed. Why: the GC rejects an application that bills more than the line, and money already billed cannot be un-billed on a later one.
- The schedule of values always adds up to the contract plus approved change orders, and it is locked once the first pay application is started. Why: every application must bill against the same lines, or previous billing no longer lines up.
- No pay application is started or submitted while the schedule does not add up to the contract plus approved change orders. Why: the form would print a contract sum different from the one the platform holds.
- The invoice number of a pay application is used by no other invoice on the project. Why: a second invoice under that number would change what the locked invoice asks for, and the amount on its lien waiver.
- A submitted pay application is locked and its invoice cannot be edited or deleted in Progress Billing. Only the owner reopens it, and only while the invoice has no payment and is not matched to QuickBooks. Why: the invoice must stay equal to the form the GC received.
- Retainage on a pay application is the project percent on what that application bills, rounded to the cent on each line, and it is logged beside the invoice like on every other invoice. Why: the same retainage rule everywhere, so the figures agree.
- An unconditional lien waiver is produced only after the payment for the whole invoice is recorded. Before that, only the conditional waiver is produced. Why: an unconditional waiver gives up our lien whether or not we are paid, so it must never go out before the money is in.
- A lien waiver to the GC is for the amount the invoice asks for, and uses the wording of the Florida form for a progress payment. Why: Florida law says a GC cannot require a different form, and the amount must match the invoice it is given for.
- No progress-payment waiver is produced for a retainage invoice. Why: the Florida progress form says it does not cover retention; retainage is released with the final-payment waiver.
- A lien waiver stays listed after its invoice is removed or changed, marked with what changed. Why: the paper may already be with the GC, and it must never be taken for the waiver of a newer invoice.
- Taking a subcontractor's waiver off a payment removes only the file that upload saved. Why: a file filed on Documents by someone else, or one of our own waivers, is not this payment's to delete.
- Lien waivers are signed by hand. Why: the owner decided no electronic signature is used for them yet.
- A missing lien waiver from a subcontractor warns and never stops a payment. The warning is about their last payment on the project. Why: the owner decided the reminder is enough, and a payment must not be held up by paperwork that is on its way.
- Marking a subcontractor payment **Not Required** needs a reason. Why: later, someone must be able to see why no waiver was asked for.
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
- An extra work ticket has no price, and neither has its PDF. The suggested price is shown only in the office, on the change order form and on the ticket in the project. Why: the GC signs that the work was asked for and done; the price follows by change order.
- A ticket that is signed, or saved as Not Signed, can no longer be changed by anyone; the office can only add an **Office Note**. Why: it must stay exactly what the GC signed and what the office was told.
- A signed ticket is never deleted. The office marks it **Void** with a reason instead. A voided ticket raises no alerts and cannot become a change order. Why: a signed paper is a record, even when it turns out not to be needed.
- A ticket is signed, or saved as Not Signed, only as it was read. If it was changed after the signing screen was opened, the platform shows it again first. Why: the GC must sign what is really on the ticket.
- A photo on a ticket must be a sound JPG or PNG. A damaged picture is refused. Why: a damaged picture cannot be printed on the ticket's PDF.
- One ticket makes at most one change order, always **Pending**. Why: the same extra work must not be billed twice, and only approved change orders change the contract, which a person decides.
- **Revenue Change** on a change order made from a ticket starts at a suggested price worked out from the estimating sheet, and the office can change it. Why: extra work should follow the same pricing rules as a proposal. Employees' pay is a cost and not a price, and is never used.
- The suggested price uses only what the estimating sheet says: the trade's crew day rate with the people and hours written beside it, the night/after-hours differential and Overhead & Insurance from OVERALL RULES. When the sheet does not give one of these, **Revenue Change** starts empty with the reason. Why: the sheet is the only pricing authority; a guessed rate would put a wrong price in front of the GC.
- Materials on a ticket are never priced by the platform. The office types their price in **Materials** on the change order form, and it is added to the suggested price. Why: the sheet holds no price for materials written by hand on a ticket.
- **Night Or After-Hours Work** is part of what the GC signs, and it alone adds the night/after-hours differential to the suggested price. On a ticket saved **Not Signed** the differential is still suggested, with a note for the office to confirm the night work first. Why: the differential is charged only when the work really was at night; the signed ticket is the proof, and a ticket the GC did not sign is only the supervisor's word.
- The **Trip Charge** is added on top of labor and materials when we return to a job, as its own line. Why: returning to a job for an add-on, or to fix something that is not our fault or not part of our scope, costs a trip whatever the hours are.
- **Return Trip To The Job** is a fact written on the ticket, locked with it when it is signed or saved as Not Signed. It starts the **Add Trip Charge** tick on the change order form, and the office can change the tick. On a ticket saved **Not Signed** a note asks the office to confirm the return trip first. Why: the crew knows whether it came back; the office decides the price; a ticket the GC did not sign is only the supervisor's word.
- A ticket never starts below the **Minimum Ticket** the owner set for its trade: when labor, materials and the trip charge come to less, **Revenue Change** starts at the minimum; when they come to more, the total stands. Why: a small job still costs a crew, a truck and the office's time.
- The trip charge and the minimum are the same amount and never stack: a ticket with a trip charge already meets the minimum. Why: the owner set one amount for both; charging it twice would double it.
- A ticket with several trades uses one trip charge and one minimum, at the highest amount among its trades. Why: it is one trip.
- A trade the sheet does not price by the hour starts at a starting figure (materials and the trip charge, raised to the minimum), and the office prices the hours. When hours the sheet does price could not be priced, the box stays empty and the amount is only named. Why: the minimum is the least to charge, and a real price may be far above it.
- The amount of the trip charge and minimum is typed by the owner in Admin and is not part of the platform. Why: the company's prices belong to the owner and change over time.
- The estimating sheet's own minimum charge for a trade (Demolition: a number of crew-days) is not applied to a ticket; hours that come to less carry a note with its amount. Why: that minimum is written for a whole estimate. The minimum for a ticket is the owner's **Minimum Ticket**.
- How the price was suggested is kept with the ticket when its change order is created. Why: so the price can be explained later, even after the sheet has changed.
- A ticket that has been **Signed** or **Not Signed** for more than 7 days with no change order raises one alert to the owner, once for that ticket. Why: extra work that is not priced and sent is not paid.
- A trade's labor budget is its **Budget Hours** plus the **Added Hours** of its approved change orders. Pending and rejected change orders add nothing. Why: only approved change orders change the contract, and the budget follows the contract.
- A trade with no **Budget Hours** has no budget, even when a change order carries Added Hours. Why: hours for the original work would be measured against the change order's hours alone and look far over.
- A supervisor's whole-job hours and hours with no trade count against no trade's budget. Why: they were never costed to a trade, and guessing a trade would make a budget look used when it is not.
- A pay application's percent replaces the typed **Percent Complete** only when it was submitted after the percent was typed, and only when it bills something on that trade. Why: the newer of the two is the better picture of the job, and an application that bills only other trades says nothing about this one.
- **Projected Hours At Finish** is shown only from 10% complete. Why: early on, a few hours divided by a small percent gives a number that means nothing.
- Each labor budget alert is sent once and comes again only after the budget was raised and the trade is back under the line. This is checked right when the budget is saved. Why: a trade sitting at the line must not send the same alert every hour, and hours corrected up and down must not either.
- Only the owner, Sub Admins and the Exec Assistant type **Budget Hours**, **Percent Complete** and **Added Hours**. Why: they are the roles that edit a project's trades, and the budget is part of the trade.
- A Project Manager on the project still approves, rejects, moves or deletes a change order, and its **Added Hours** follow it. Why: those were the Project Manager's change order tasks before, and approving a change order is what makes its hours count.
- The quantity installed is asked for when a project is closed and a trade our own crew worked on has no quantity, and it can be skipped. Why: the real quantity is only known at the end, and closing a project must never wait for a number.
- A real rate is the Time Clock hours costed to the trade divided by the quantity installed. A trade with no Time Clock hours has no rate. Why: subcontractors' hours are not on our clock, so there is nothing true to divide.
- Only a closed project is counted in the company average. Why: on an open job the hours are still growing and the quantity is not final.
- Only the owner leaves a job out of the company average, with a reason, and nothing is deleted. Why: one unusual job should not move the rate every estimate is checked against, and the reason must stay readable.
