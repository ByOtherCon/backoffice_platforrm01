# Estimating

The Estimating tab takes a Florida bid invitation from the first email to a submitted proposal and, when the job is won, to a project in Job Costing. The owner, Sub Admins and Estimators can work here. Exec Assistants can see everything but cannot change it. The owner can turn the tab on for another person; that person then works here as an Estimator.

## How It Works

Every job is one lead. A lead moves through these statuses: New, Reviewing, Accepted, Started, Submitted, and then Awarded, Not Awarded or No Communication From GC. A lead can also be Declined (before work starts) or Decided Not To Submit (after work starts).

The tab has five sub-tabs:

- **Bid Opportunities** — New leads waiting for a decision, grouped by the week their bid is due.
- **Proposal Tracker** — Leads in Reviewing, Accepted and Started. Under **Actions**, **Edit** opens the lead to change it, and **Estimate** (under **Edit**) opens **Estimate With AI** for that lead. **Estimate** shows once the lead is **Started**, and stays after it (Submitted, Awarded, Not Awarded, No Communication). It does not show while the lead is Reviewing or Accepted, or on a lead that was decided not to be submitted: the estimate starts when the work is started.
- **Submittal Tracker** — Work that is accepted, started or submitted, as a list or a calendar.
- **Follow Ups** — One follow-up case for each submitted bid version.
- **Insights** — Win rates, margins by trade, and the lead clean-up rules.

Above the sub-tabs is the figures strip. It shows counts such as Accepted, Submitted, Awarded and Win Rate. Pick the period (This Month unless you change it), pick **Mine** or **All**, and use **Choose Figures** to pick which figures show. Click **Figures** to fold the strip to one line.

The search box at the top finds any lead by project, GC, client, contact, city or proposal number, whatever its status, declined ones too. Click **Clear** to go back to the list.

### Where leads come from

- The Gmail feed reads bid invitations at 8:00 AM and 1:00 PM Eastern. Click **Refresh Now** to read them right away. Only Florida jobs are kept.
- When a later email moves the bid date of a lead that is New, Reviewing, Accepted, Started or Submitted, the lead's **Bid Due** date is changed and its notes say the old date, the new date, and the subject and date of the email. When an email brings an addendum, the notes name it the same way. The estimator on the lead gets an alert, listed in their daily alert email; the owner gets it when the lead has no estimator. For a lead that is still New the date is changed and the note is written, but nobody is alerted: a New lead never raises an alert. A date typed in by hand is not changed back when the same email is read again. An addendum with a number is counted once however it is worded; one with no number is counted once for the email that named it.
- Two days before and one day before a lead's **Bid Due** date, when no proposal has been submitted and the lead has been taken up (it is Reviewing, Accepted or Started), the estimator on the lead and the owner get an alert: **Bid Due In 2 Days** and **Bid Due Tomorrow**. The day before the clean-up closes a lead by itself they get **Lead Closes Tomorrow**, which says the status the lead moves to, why, and what keeps it open. Each alert is listed in the person's daily alert email the next business morning; none sends an email of its own. A lead that is still New gets none of these alerts, and none are sent later for the days it was New: once it is taken up, the alerts that are still ahead come as for any lead. Each comes once; when the bid date changes, by hand or from an email, the alerts come again for the new date. **Lead Closes Tomorrow** comes again when a lead that was taken up is about to close a second time. They are raised from 7:00 in the morning, Eastern time.
- Add one by hand with **+ Opportunity**.
- Import a CSV export with **Import Leads**.

If the bar at the top turns red, the Gmail feed has lost its connection. Click **Reconnect Gmail** and sign in with the mailbox named in the bar.

### Tiers and the order of the list

Each lead gets a tier from its city. Tier 1 is closest to Orlando, Tier 4 is farthest. A city that is not on the city list gets Tier 3; hover over the tier to see why. An awarded job is Tier 0. The city list is kept in Admin.

Within each week, leads are ordered by tier, then shopping-center jobs, then project type (Retail, Restaurant, Medical / Office, Other). Weeks run Monday to Sunday. A bid due on a Monday counts in the week before. Leads due this week show as too tight to bid. Leads with no date stay visible under no bid due date provided.

### Proposal numbers and folders

When a lead is Accepted it gets the next proposal number: P, then the month and day, then a running number (for example P10281). A project folder is made in SharePoint when the lead is Reviewed, Accepted or Started. It holds 01. DL (plans), 02. Proposal, 03. Change Orders, 04. Documents and 05. Material & Equipment Specs.

### One job from several GCs

The same job often comes from more than one GC. Bundled, it is one lead with one submission, and any of those GCs can award it. Each GC gets its own folder; plans are copied to all of them, proposals are not. When a bundled lead is Started, each GC becomes its own proposal (P11031, P11031-B, P11031-C) and is submitted on its own.

### Awarding a job

Moving a Submitted lead to **Awarded — Create Project in JC** creates the project in Job Costing with the lead, proposal and submittal details attached. The trade prices from the submission become the project's contract amounts, and the follow-up closes. The folder becomes the contract folder.

## How To Fill It Out

### Add an opportunity

1. Click **+ Opportunity**.
2. Fill in the form and click **Add Opportunity**.
3. If the same job is already on the list, choose **Bundle With This Job**, **Create Separately** or **Go Back**.

- **Project Name** — The job name as the invitation shows it. Required.
- **Client Name** — The store, brand or owner the work is for. Required.
- **GC Name** — The general contractor that invited us. Required. A GC we already work with fills in its address and contact. A name typed a little differently is offered as a match.
- **GC Address** — Optional. If you fill it in, it must be verified.
- **GC Estimating Contact** — **Name**, **Email** and **Phone** of the person at the GC. The email must be a valid address.
- **Project Address (Florida)** — Street, city and ZIP. Required. Click **Verify Address** until it shows a green check.
- **Source** — Where the lead came from: Building Connected, PlanHub, GC Bid Portal, Email, Website, In-Person or Referral. Required.
- **Invitation Link** (or **Bid Portal Link**) — The https link to the invitation. Required when the source is Building Connected or GC Bid Portal.
- **Estimator** — Who will price it. Required.
- **Bid Due Date** — Required on a new lead.
- **Due Time (ET)** — Optional, Eastern time, for example 17:00.
- **Planned Start** — The construction start, if known. It shortens the follow-up schedule.
- **Project Type** — Retail, Restaurant, Medical / Office or Other. Required.
- **In A Shopping Center / Mall** — Tick it for mall and plaza jobs. They rank higher.
- **Square Feet** — The size of the space, for example 2,400. Optional. It is used to compare prices with past jobs. If you leave it empty, the AI fills it in from the plans with its first preview; a number you enter is never replaced.
- **Trades Being Considered** — Click each trade we may price.
- **Note** — Optional. Your name and the time are added.

### Import bid invitations

1. Click **Import Leads**.
2. Paste the CSV into **CSV**, or choose it in **File**.
3. Click **Import**. The window says how many were added, already there, or skipped.

- The first row must be headings. Project and GC (or Company) are needed; City, State, Bid Due, Contact, Email, Phone and Link are read when present.
- Up to 500 rows at a time. Rows outside Florida are skipped.

### Open or edit a lead

1. Click **Open** on any row, or click the project name.
2. Click **Edit**, change the fields, and click **Save Changes**. **Cancel** leaves without saving.
3. Click **Close** to go back to the list at the same place.

On the lead page you also find:

- **GC Record** — What this platform knows about the GC, to help you decide whether to take the lead. It is read only, and a job pitched to several GCs shows one line for each. **Bids Sent** counts the leads for this GC that are Submitted, Awarded, Not Awarded or No Communication From GC. **Bids Won** counts the ones this GC awarded to us. **Win Rate** is Bids Won divided by Bids Sent; a bid still waiting for an answer counts as sent. **Average Days To Pay** is counted over the invoices of this GC's projects in Job Costing that are paid in full: the days from the invoice date to the payment that finished it, added up and divided by the number of invoices. A part-paid invoice is not counted until it is paid off, and retainage is left out. It is the same number as Compliance, **Days To Pay By GC**. It shows **No Paid Invoices On File** when no invoice of this GC is paid in full, and the whole line shows **No History Yet** for a GC we have never bid to or billed. The GC is found by its name, the same way leads are matched to a GC, so "LLC", "Inc" or "Construction" in the name makes no difference.
- **Project Folder** — **Open The Project Folder** opens it in SharePoint, where it is now, even after it was renamed or moved. If it was deleted, an estimator's click makes it again.
- **Plans** — **Upload Plans** takes the ZIP from BuildingConnected or a PDF, up to 600 MB. The file name must have BID SET in it (for example "Winter Garden BID SET.pdf"). A file without it is refused: rename it and upload it again. Bid Set, Bid_Set, Bid-Set and BidSet count everywhere (the AI, **Open Plans** and the project's **Bid Set Plans**). A PDF or ZIP with BID SET in its name saved in the 01. DL folder also counts as the plans. Other files in 01. DL (downloads, older sets, copies) are not the plans. Why: the folder holds more than the bid set, and the AI must read only the set the price is for.
- **Proposals** — **Upload Proposal** takes a PDF or Word file. Only the latest PDF and latest Word show; older ones are under **Earlier Files**. The trash can (**Remove**) takes a file off the lead and sends the SharePoint copy to the recycle bin. **Sync With SharePoint** makes the folder if it is missing and reads what is in it.
- **Notes And Activity** — Every status change and edit is logged here. Type a note and click **Add Note**.
- **Bid Versions** — Each submission. While the lead is Submitted, the trash can (**Remove**) voids a submission; you must give a reason. The PDF stays in the folder.
- **Pitched To More Than One GC** — For a bundled job. **Split Out** makes a GC its own lead again. **Not This Job** takes a GC's invitation off when it is a different job.
- **Join Another Lead** — Joins a lead that is the same job but was not joined on its own. The lead you opened is the one kept.

### Change a status

1. Pick the new status in the status box on the row or lead page. Only allowed moves are listed.
2. Fill in the window and click **Confirm**. For an award the button is **Award And Create Project**; for a reopen it is **Reopen**.

- **GC Record** — Shown in the window when you move a New or Reviewing lead to Reviewing, Accepted or Declined, so you see the GC's bids, wins and days to pay before you decide. It is the same panel as on the lead page.
- **Estimator** and **Bid Due Date** — Asked when you accept a lead. A lead cannot be accepted without a due date.
- **Reason** — Required for Declined, Decided Not To Submit and Not Awarded. Pick from the list.
- **Which GC awarded the job?** — Asked when a bundled job is awarded.
- **Note** — Optional.

A Declined lead comes back with **Reopen as New**. A Submitted lead can be reopened with **Reopen for revision**; the next proposal becomes a new bid version.

### Accept several leads at once

1. Click **Accept Several**.
2. Paste the job names, one on each line. A date in brackets, like (November 20th), is used as the bid date if the lead has none.
3. Click **Find These Leads** and check what each line matched.
4. Pick the estimator in **Assign To** and click **Accept And Assign**.
5. Read the **Result** column. Anything in red was not changed.

### Find missing bid due dates

1. Click **Find It** on a row with no date. The AI reads the invitation email and page.
2. If dates are still missing, click **Update Due Dates**.
3. For each lead, click **1. Open The Invitation** (sign in to BuildingConnected), then type **2. Bid Due Date** and **Time (Optional)** and click **Save**. Or paste the whole page and click **Read The Date From The Page**.

The **Send Bid Date** bookmark does the same in one click: drag it to your bookmarks bar once, then click it on an invitation page. The bookmark belongs to the browser it was dragged in. If the page says the date did not come from your bookmark, click **Save This Bid Date**, then drag the bookmark to your bookmarks bar again (in a new browser, or after this change, the old bookmark has to be replaced once).

### Submit a proposal

1. Click **Submit** on an Accepted or Started lead.
2. Fill in the window and click **Record Submission**.
3. If the app finds other leads that may be the same job, choose **Submit To** (GC name) **Too**, **Same Job: Join It In** or **Not The Same Job**, then **Done**.

- **Proposal PDF** — Upload the PDF that was sent, or pick one already on the lead. Required. The AI reads the prices from it.
- **Trades And Amounts** — One row per trade, each with an amount above zero. Check every amount the AI filled in. **+ Add Trade** adds a row.
- **Date Submitted** — The day it was really sent. Required. Cannot be in the future.
- **How It Was Sent** — Email, via BuildingConnected, PlanHub, GC Bid Portal or Other.
- **Known Project Start (Optional)** — Fills the planned start.
- **Note** — Optional.

### Log follow-up

1. Open the case from **Follow Ups**, or click **Follow Up** on the Submittal Tracker.
2. Use the drafts under **Messages** (**Copy**, or **Open in my email app**) and send or call yourself.
3. Under **Log What Happened**, pick **What**, the **Date**, the **Call Outcome** for a call, and a **Note**. Click **Log It**.
4. When the GC answers, use **What The GC Said**: **GC: Not Awarded Yet**, **GC: Selected Us**, **GC: Not Selected** or **Needs A Reply**.
5. Use **Pause** and **Resume** to stop and restart outreach. **Resume** asks for the **Next Action Date**.

- **Planned Project Start** — Change it and click **Save** to reset the schedule.
- **Next Check Date** — Asked for GC: Not Awarded Yet. The day the GC agreed to be checked again.

### Estimate with AI

1. On the lead, click **Open The Estimating Chat**, or click **Estimate** on the lead's row in the **Proposal Tracker** (once the lead is Started).
2. Tap the trades under **Trades To Estimate**. The AI estimates only those. **Send** stays off until at least one trade is ticked, and the page says **Tick at least one trade first.**
3. Type a question or ask for the proposal, and click **Send**. Use **Attach…** for a PlanSwift takeoff, photos or documents, a proposal to check, or revised plans.
4. Each proposal shows as a preview first. Check **How It Was Priced**, the flagged items and **Needs Update**. Click **Open Preview** to see the PDF.
   - **Math Check** under the prices is the platform's own check, with no AI: every line's quantity times its rate, the lines against each trade's price, and every rate the AI says came from the estimating sheet against the numbers on the sheet. What does not match is listed in yellow, and the AI is told so it can send a corrected preview.
   - **Past Jobs Check** under that compares each trade's price per square foot with byOther's past submitted proposals. A price lower than 9 in 10 of those jobs, or higher than 9 in 10 of them, is listed in yellow with what most of them were. Otherwise it names the trades that are in line. A trade it could not compare is listed under **Not compared** with the reason: not enough past jobs, not priced yet, or a title that is not one trade (for example DRYWALL & ACT priced together). It needs the lead's **Square Feet**.
   - A flagged item may compare labor with **Real Production Rates**: for a trade with at least 3 finished jobs, the AI is told byOther's real crew hours per unit and flags the trade when the labor hours per unit in its estimate are more than 15% away, with both numbers. It is a check only. The price still comes from the estimating sheet, and you decide what to do. The rates are listed in Admin, AI Estimating, **Production Rates From Finished Jobs**.
5. Click **Create Final Proposal** to save the Word and PDF on the lead as the next version.

The proposal is made on the byOther proposal template (or the one the owner loaded in Admin, **AI Estimating**): a cover page with the project name, the trades, the GC and the site from the lead, then the **Scope of work** pages with one row per trade, its scope lines and its price. A revision shows **Revision N** after the trades on the cover.

- **Plans The AI Reads** (on the right) lists the plans the AI reads: the files with BID SET in their name, uploaded on the lead or saved in the job folder's 01. DL. The same file saved twice (SharePoint shows the same content, for example a download saved again under another name; or the same size and the same name apart from a copy mark such as "(2)" or " 1") is listed and read once. Plan files without BID SET in their name are listed under **Not Read**. To have one read, add BID SET to its name in the 01. DL folder; one that is not in the job folder (kept only in the app) must be uploaded again with BID SET in its name. On the lead page, such a file is still listed under **Plans**, marked not read by the AI. **Upload Plans**, **Add Plans** and **Add Revised Plans** take only a file with BID SET in its name. An addendum is read only when its name has BID SET too (for example "Addendum 1 BID SET.pdf").
- Mechanical and electrical sheets are left out of what the AI reads when the platform can tell them for certain. A page is left out only when all of this is true: its sheet number starts with a single M or E (M-101, E-2.1); it comes after the last architectural or structural sheet in the file; and the page itself says mechanical or electrical (HVAC, Electrical, Lighting, Power Plan and the like). A page is sent when a title on it says demolition, removal, existing, elevations, plumbing, millwork or equipment plan, because those show work byOther prices or needs. (A page whose own sheet number starts with P or PL follows the Plumbing rule below.) In doubt the page is sent. The platform does this itself, at no AI cost, and the plans the AI reads get smaller. The AI is told which sheets were left out and says so once. When the estimate needs one (a slab to cut for a trench or a floor box, say), the AI can still look at it with **Sheet Zoom**, or you can ask: "zoom in on M-101".
- What is still sent: a sheet whose own number the platform does not know as M or E (MP-101, MEP-1, ED-101, EL-201, AE-101); every page of a file whose sheet numbers mostly cannot be read (a scan, for example); every page of a file with layers switched off. A file that is nothing but M and E sheets is not sent at all, and its sheets can still be zoomed. The same goes for a file that is nothing but Plumbing sheets while **Plumbing** is not selected; with **Plumbing** selected its sheets are sent as the (Plumbing sheets) file. A file whose sheet numbers mostly cannot be read, or with layers switched off, keeps its Plumbing sheets too. A large set (over 30 MB or 100 pages) follows its own rule as before: the cover through the last architectural or structural sheet is sent, and in a large set read from now on a sheet after that can be zoomed by its number. A conversation already under way keeps the plans it has; **New Conversation** gets the smaller set. A ZIP of plans read before this rule stays as it was.
- Plumbing sheets follow the trades selected on the lead, in every plan set, large or not. When **Plumbing** is one of the **Trades To Estimate** (or a priced trade under **Trades And Amounts**), the Plumbing sheets (sheet numbers starting with P or PL) are not left out. When **Plumbing** is not selected, they are left out, so the AI does not read sheets for a trade that is not being priced, and the AI can still zoom into one by its number.
- How the Plumbing sheets are kept: in a set that is not large, the platform takes the Plumbing sheets out of the file the AI reads and keeps them as a file of their own, named after the set with (Plumbing sheets) at the end. That file is given to the AI only while **Plumbing** is selected. In a large set they come after the last architectural or structural sheet, and are sent as extra parts of the set while **Plumbing** is selected.
- A Plumbing sheet is taken out only when the platform is sure, the same careful way as the mechanical and electrical sheets: its own sheet number starts with P or PL; it comes after the last architectural or structural sheet in the file; the title on the page says plumbing (Plumbing, Sanitary Piping, Domestic Water and the like; a note about plumbing somewhere on a sheet numbered P for something else does not count); and no title on it says demolition, removal, existing, elevations, millwork, equipment plan, partitions, wall types, finishes, paving, grading or site plan. In doubt the page stays in what the AI reads.
- When Plumbing sheets are left out, the AI is told to zoom into one if the estimate needs it, for example for fixtures or piping to take out, or a slab to saw-cut or trench for piping under it. If **Demolition** or **Concrete Cutting** is priced without **Plumbing** and the plans show that work on a Plumbing sheet, ask the AI to look: "zoom in on P-101".
- Plan files the AI read before this rule (Dec 31) are looked at once more, with the next message sent on the lead, and their Plumbing sheets are taken out the same way. A conversation already under way keeps the plans it has; **New Conversation** gets the smaller set. A ZIP of plans read before this rule stays as it was.
- When the trimming happens: when you send a message in the chat, before the AI gets the plans. It is done once for each plan file, the first time a message is sent after the file is on the lead, and what was worked out is kept. If you select **Plumbing** after that, the Plumbing sheets are added with your next message, and the AI is told. For a set that is not large nothing is worked out again: the Plumbing file is already there and is simply attached. If they cannot be added just then, the AI says so and they are tried again with the next message. For a large set, if the plans were read in an older form, or the file has changed since, the AI asks you to press **New Conversation**, which reads the plans again with the Plumbing sheets. If you take **Plumbing** off, a **New Conversation** no longer gets them; a conversation that already has them keeps them.
- **New Conversation** starts a fresh chat; the old one stays on the lead.
- **Estimating Instructions**, **Needs Update List** and **What The AI Learned** show what the AI follows and has learned. The instructions are changed in Admin, AI Estimating; the owner still marks items **Updated** in the **Needs Update List** here.
- The lines under the title show what is in use: **Pricing from** names the estimating sheet version, and the **AI** line names the Claude model and effort and the instructions version. The owner chooses all of them, and the proposal template, in Admin, **AI Estimating**; the owner and Sub Admins get a link to it under those lines.
- The owner also sees what each answer cost, next to its time, and what the whole conversation has cost so far.
- A conversation keeps the instructions it started with: the estimating sheet, the **Estimating Instructions** and **What The AI Learned** as they were at its first message. If any of them changes while the conversation is going, the AI is given the new version once, with the next message, and says what changed and whether a price it already gave would change. It does not reprice on its own; ask it to.
- What an estimator types in the chat ("use $2.40 for drywall on this job") counts for that conversation only. To change a price for every job, put a new version of the estimating sheet in SharePoint and have the owner choose it in Admin, **AI Estimating**.
- **New Conversation** starts with the instructions as they are now.

#### Sheet Zoom

The AI gets each plan page as its text and a small picture of the page. The picture is too small to read a dimension, a partition tag or a schedule cell off a drawing. So when the AI has to count or measure off a sheet, or cannot read something for certain, it zooms in: the platform draws that sheet sharply and gives it to the AI as up to 6 close-up pictures. It can also zoom into one part of a sheet, at up to twice the detail.

- It does this on its own. You can also ask: "zoom in on A-2.1" or "zoom in on the finish schedule".
- While it works, the answer says **Zooming in on…**. Under the answer, **Zoomed In** lists the sheets it looked at closely.
- What it costs: a zoomed sheet costs about as much as seven ordinary plan pages the first time it is read, and it stays in the conversation. So the AI zooms the sheets that decide the trades being estimated (floor plan, demolition plan, ceiling plan, finish plan, partition types, schedules), not the whole set.
- Limits: 36 close-ups in one answer (6 whole sheets) and 90 in one conversation (15 whole sheets). A conversation that is already nearly full of plans gets fewer. When an answer reaches its limit, ask the AI to go on. When a conversation reaches its limit, click **New Conversation**.
- Blank parts of a sheet are left out, so they cost nothing.
- If the AI names the wrong page for a sheet, the platform finds the sheet by the number in its title block. When that number is on more than one page, the AI is told which pages and picks one.
- A sheet too heavy for the server cannot be zoomed, and the AI says so. This happens with a plan file too large for the server to open, a very dense drawing, and most scanned sheets (a scan is one large picture). For a large file, upload the sheets you need as a smaller PDF with BID SET in its name. For a scan, a PDF saved straight from the drawing program can be zoomed.
- When the server is only busy, the AI says to ask again in a few minutes.
- A large photo or rendering placed on a drawn sheet may be left out of the close-ups. The lines and text are still shown, and the AI says a picture was left out.
- With more than one plan file on the lead (an addendum, or revised plans), every close-up says which file it is from.
- A sheet that was left out of the plans (a mechanical or electrical sheet, or a sheet after the last one kept in a large set) can be zoomed by its sheet number. The close-up comes from the plan file itself, and the AI is told the sheet was one of those left out.
- If a plan file is replaced in SharePoint after the conversation has read it, its sheets are not zoomed from the new file, because the pages would not match what the AI has. The AI says so. Your next message reads the new file, and **New Conversation** starts clean with it.
- A quantity measured from close-ups is still an estimate. A PlanSwift takeoff comes first.
- Photos you attach are sent to the AI at the size it reads them (a phone photo is made smaller first). Nothing is lost, and a conversation with many zoomed sheets keeps working.

### See past jobs and a rough price

Click **Past Jobs** in the estimating chat. It needs the lead's **Square Feet**.

- For each trade on the lead: how many past jobs there are to compare with, what most of them were per square foot, the middle one, the middle for this GC and for jobs we were awarded, and a **Rough Price** for this job with its range.
- The rough price is the middle price per square foot of the past jobs times this job's size. Use it to check a price or to answer a GC before the takeoff is done. It is not a price to send.
- Past jobs are each lead's latest submitted proposal from the last 24 months, on leads with **Square Feet** entered. A job split by GC counts once (the awarded GC's proposal when there is one), and a job is never compared with itself under another GC. Jobs of the same building type, in a mall or not, are used when there are at least 5; otherwise the same building type; otherwise every past job. A trade needs at least 5 past jobs.
- The window says how many submitted leads have no **Square Feet**. Entering it on those leads (open the lead, **Edit**) adds them.

### Price a takeoff with the Price Calculator

The **Price Calculator** prices a job by the estimating sheet with no AI and no AI cost. It reads every rate from the Excel estimating sheet in SharePoint (ByOther, Estimating Sheet): the version the owner chose in Admin, **AI Estimating**. A new version with new prices is used once it is chosen there. Until a version is chosen, the calculator uses the highest version in the folder. The AI still reads the plans and writes the scope. The calculator follows the rules of Estimating v3.1. An older version still prices where its wording can be read; a rate it does not have is listed as not found.

1. In the estimating chat, click **Price Calculator**. The lead's trades are ticked to start with.
2. Fill in the job boxes. Tick **Plan Notes Require Night / 3rd-Shift Work (Mall Or Open-Air Center)** only when the plan notes restrict the work to night or 3rd shift, and copy the note into **The Plan Note That Requires Night Work**; a mall alone is not enough. Tick the far-job box when the job is farther by road than OVERALL RULES says; it reads **More Than ... Driving Miles From ...**, with the distance and the place taken from the sheet. Tick **Phased Project** when the job is built in phases.
3. Enter the quantities for each trade, or click **Load PlanSwift Takeoff** and choose the Excel or CSV export.
   - Each takeoff line shows what it fills in. Change it in **Fills In** if it is wrong, or choose **Nothing**. Your choice is remembered for the whole company, so the next takeoff with the same names fills in by itself. A line marked **Guess** was matched by its words and unit and has not been kept yet: click **Keep** when the guess is right, so it is remembered like a choice. A takeoff can have up to 2,000 lines; export a bigger one by trade or by sheet.
   - Click **Fill In From The Takeoff** to put the quantities in the boxes. Check them.
4. For each trade, check **Night Work For This Trade**. **Same As The Job** (the default) follows the job box. Choose **Night / 3rd Shift** or **Standard Hours** when the plan notes treat this trade differently. On a far job, enter **Hotel Nights For This Trade**; Demolition can be left blank, because its nights are its crew-days.
5. For Framing & Drywall, add a row for each wall type on the partition schedule: length, height, what it goes to (deck, ceiling or free-standing), **Furring Wall**, **Ceiling Height**, **Board To** (**Ceiling + 6"** or **Deck**), gauge, stud, spacing, openings, corners and ends, board sides, board and finish. Enter the **Deck Height** for the kickers and the **Job (Store) SF** for patch and repair.
6. Enter the live prices the sheet asks for: ACT grid, plumbing fixtures, brand-name FRP, security mesh, liner panel, wallpaper we furnish, and piping only in a size the sheet has no rate for. A live price left blank is flagged and not priced.
7. Click **Work Out Prices**. Each trade shows its lines, as on a preview: quantity, unit, rate, amount and the tab the rate came from, with what is flagged in yellow. The prices are saved on the lead. The **Past Jobs Check** is under the prices, as on a preview.
8. Click **Put In The Chat**. The prices go in the chat box; add anything else and click **Send**. The AI uses those prices as they are and writes the scope around them. For each trade priced at standard hours, the chat asks the AI to add the proposal note that the labor rate may increase if the Landlord requires after-hours work.

#### How it prices on every trade

- Each trade's own lines come first. Then the shared lift, the Demolition minimum charge, the night differential and Overhead & Insurance. The hotel is the last line.
- **Overhead & Insurance** (5% on Estimating v3.1) goes on every trade except the ones OVERALL RULES names: Demolition and Concrete Cutting, which are at cost. It is taken on everything but the hotel. If the sheet ever names other trades, the calculator follows the sheet and flags the trade.
- **Night work** adds the sheet's night/after-hours differential on labor lines only, including labor priced per SF. Material, rentals, lifts and add-ons never get it. A rate that has labor and material in one (an all-in rate) gets it only on its labor share. The sheet does not give that share yet, so on a night job those lines show the differential as not priced, and the trade is not complete. A night trade with no plan note quoted is flagged.
- **Hotel**: per room per night, for the rooms the sheet says, on its own line with no Overhead & Insurance. Only on a far job, and only for a trade with at least the crew-days OVERALL RULES asks for. A trade that knows its crew-days (Demolition) gets no hotel below that minimum; the other trades are flagged to check it.
- **One shared lift**: when two or more trades have a lift, only the trade OVERALL RULES names (Framing) keeps it. The others are taken out, each with a flag. When Framing has no lift on the job, the first trade with one keeps it and is flagged. To have Framing carry it when its own walls are low, tick **Other Trades Work High: Framing Carries The One Shared Lift**. The exterior boom lift for Painting is not the shared lift.
- **Phased Project** flags every trade with labor to review the phasing differential. It is never priced by the calculator.
- No extra material (the old 10% buffer) and no material procurement add-on are priced on any trade. Estimating v3.0 removed them.
- A rate the platform cannot find on the sheet is listed as **Not Found On The Estimating Sheet**, and its line is not priced. Nothing is guessed. Most rates are listed only when their box is used.
- The same goes for the counts the sheet gives, such as SF per gallon of paint, LF per roll of tape or SF per FRP panel: if one is not on the sheet, that line is not priced and the trade is marked not complete.
- A percentage is read as written on the sheet: 1% is one percent.

#### Demolition

- At cost, with no Overhead & Insurance.
- Crew-day tasks (ceilings, wiring and conduit to the panel, walk-in coolers, kitchen hoods, restaurant miscellaneous, the strip-out allowance and other days) times the crew day rate. ACT ceilings round up; a drywall ceiling rounds down when it is within the sheet's few SF of a full day.
- Each floor by its material at the sheet's rate per SF: tile, VCT or ceramic, carpet and base, other floors, residue only, and adhesive grinding. Carpet is per SF, not crew-days.
- Per SF, LF or each: walls, wall tile and FRP, column finishes, CMU saw-cut and new openings, storefront (per LF), exterior curb and base, fixtures, interior and exterior signs, roll-up doors, awnings, and entry gates (per day).
- **Ductwork Removal, Quantity Not Known** and **Light Fixture / Low-Voltage Pull-Down** are priced per started block of **Store Area**, lift included.
- The haul adder when **The Dumpster Cannot Stage As Close To The Work As The Sheet Asks**: the sheet's hauling crew-days for each demo crew-day.
- Rentals on their own lines: the walk-behind scraper when tile or VCT is over the sheet's SF, the ride-on scraper when the plans call for it, and the lift by working week for any ACT removal or a deck over the sheet's height. Scraper and gate days must be entered; they are not assumed.
- The deck height assumed when it is blank, the scraper SF, the lift height and the conduit days are all read from the sheet.
- **Minimum charge**: the trade is never less than the sheet's minimum crew-days. It is checked after the shared lift is taken out, and not checked while a line is unpriced (flagged).
- **Exterior Doors To Remove** and **Electric Water Heater (EWH) To Remove** are flagged only; the sheet has no rate. With no wall tile entered, the sheet's note on existing wall finishes is flagged for the proposal.

#### Concrete Cutting

- At cost, with no Overhead & Insurance.
- Trenching per LF, all-inclusive (cutting, rebar, dowels, epoxy, prep, vapor barrier, termite re-treatment and pourback). **Trenching By Area** and **Slab Removal & Re-pour By Area** are turned into LF at the sheet's standard trench width.
- Also core drilling, trench where impact tools are prohibited, slab removal and re-pour, slab recess and remobilizations, at the sheet's rates.
- **GPR / Slab X-ray Scans** are an alternate, not included, unless **GPR / Slab X-ray Called Out On The Plans** is ticked.
- The excavation and backfill exclusion is flagged for the proposal, and a truck is flagged when the pourback is over the sheet's yards (the sheet has no truck rate). Other concrete work is flagged, not priced.

#### Framing & Drywall

- Studs by count at the lengths the sheet sells, track in 10 foot pieces (slip track only on the stud sizes the slip grid prices; furring walls get standard track), labor per LF by height.
- Kickers to the deck on every wall that does not go to deck, from the sheet's Kicker Calculator. A blank **Deck Height** uses the OVERALL RULES default, flagged.
- Board and hang go to 6 inches above the ceiling; finish, compound and tape go to the ceiling only. A wall with no height is priced at the OVERALL RULES default and flagged.
- The GWB ceiling is one all-in price per SF; a ceiling billed separately has its own box. Soffits use the sheet's soffit labor, a default run when blank (flagged) and the exposed faces.
- Screws and corner beads by LF of framing, bridging only when ticked (only when the plans require it), restroom and millwork blocking by the number of sheets the sheet gives, patch and repair by the job SF tier, safing, firestopping, and the new v3.0 lines (tile backer, lead-lined board, security mesh, CMU infill, mass-loaded vinyl, light-track pockets, hung framing, box posts, bucks, MDF panels, speaker openings, resilient channel, shaftwall labor).
- The lift is a monthly price for walls over the sheet's height, for the months OVERALL RULES gives unless **Lift Months** is filled in. Gauges 16, 14 and 12 are priced at 18 gauge with a value engineering flag; 12 inch studs have no rate and are flagged.

#### ACT

- Grid at a live price, tile, install, clips and wire.
- **Seismic Bracing** is a complete package per SF of ceiling, only when the plans or the AHJ call for it.
- **Tile Replacement Only** prices the tile by full cartons (enter **SF Per Tile Carton**) and the install, with no grid, clips or wire.
- **Patching An Existing Ceiling With Salvaged Tile/Grid** adds the sheet's patch allowance; it is not priced with tile replacement only (flagged).
- **Small Job** and **Specialty Clouds On The Plans** are flagged only.

#### Carpentry

- FRP by **FRP Panel Size** (4x8 or 4x9). Brand-name FRP on the plans is priced at live panel and trim prices with the brand-name labor rate.
- Doors per opening: **Single Doors With Frame** and **Double Doors (Pair) With Frame**. Solid surface per LF.
- **Project Gets VCT Flooring** leaves the rubber base out of Carpentry.
- Also complete casework units (set only), install-only lines (wainscot, chair rail, art panels, stainless channel and corner guards, splash guards, specialty trim, millwork panels), small installs and hardware on existing doors, perimeter fixture bays, equipment set and rental days, and the Carpentry lift.
- Other cabinetry and strip curtains are flagged only.

#### Painting

- Paint for the coats the sheet names (1 primer and 2 finish on v3.1).
- The return trip is on the material, labor and tape, not the lifts or the hotel.
- Open deck and dryfall get the sheet's surface factor; epoxy, primer and floor sealer have their own box with no factor.
- Also hollow metal frames with no door, stained doors and frames, and base and trim.
- With **Wallpaper Furnished By Us**, enter **Wallpaper Material, Live Price Per SF**; until then Painting is not complete. Intumescent coating is flagged only.
- The inside lift and the exterior boom lift can both be on one job.

#### Plumbing

- Every fixture at a live price with its rough-in 1:1, the fixture set on every fixture (water heaters too, flagged), a TMV on every lav or sink, P-traps, **Return Trips / Inspections** and the permit.
- Piping is one row per run: material (**DWV (Sanitary/Vent)** or **CPVC (Water)**), size and LF, at the sheet's rate for that size. A live price is used only for a size the sheet has no rate for.
- Copper, PEX and PVC for water are not on the sheet: they are flagged and priced only at a live price. A material taken from the row's name (such as "water" or "sanitary") is flagged to confirm.
- With fixtures and no piping, the trade is flagged: the sheet needs the LF of all piping.

#### Questions still open on the sheet

Some v3.1 rules wait on an answer on the sheet's v3.0 CHANGES tab. The calculator prices them as the tab reads now and flags each with its number, so you can check it. The flags stay until the calculator is updated.

- Demolition: other floors' rate (DM-14, DM-05), the scraper on top of the tile rate (DM-14, 05, 25, 23), ductwork and pull-down per started block (DM-15, the flag shows the pro-rata amount too), the CMU saw with no wall-saw rental (DM-08).
- Concrete Cutting: the night differential on its all-in rates (CC-09), slab area turned into LF (CC-06), what the slab recess LF is measured on (CC-10).
- Framing & Drywall: 1-5/8, 8 and 10 inch track prices (MF-34), dimensional blocking thickness (MF-01), patch tiers on a ground-up job (MF-27, 33), the CMU infill height (MF-14).
- Paint, ACT and Carpentry: the waste still added to paint, specialty grid and FRP (MF-26). Carpentry: casework once per job (CA-08), small installs per count (CA-15; enter 1 for a price per job). Paint: open deck and floor material (PT-02).
- Plumbing: no labor to run pipe (PL-05), pumps priced as fixtures (PL-06).
- Hotel nights for Framing, Carpentry and Paint (OR-08): enter them by hand.

#### Leads priced before Estimating v3.1

A saved lead opens with its old boxes moved into the new ones where that can be done. Check these before you work out the prices again:

- The old **Enclosed Mall Or Night Work** box comes back as **Plan Notes Require Night / 3rd-Shift Work**, so every trade is priced as night work. Untick it unless the plan notes require night work, or quote the note.
- Hotel days come back as hotel nights. Check them.
- Demolition: **Storefront Removal Crew Days** is gone and not carried over. Enter **Storefront To Remove** in LF, and enter the scraper and gate days.
- Framing & Drywall: the Level 1 finish box is gone. Fill in **Ceiling Height**, **Board To** and **Deck Height**, and untick **Bridging Allowance** unless the plans require it (older leads have it ticked).
- Carpentry: the old door count is now priced as **Single Doors With Frame**; split it into single and double openings. Solid surface entered in SF is not carried over: enter it in LF.
- Painting: epoxy, sealer or door frames entered under open deck should move to **Epoxy, Primer Or Floor Sealer** or **Hollow Metal (HM) Frames To Paint, No Door**, or they get the open deck surface factor.
- Concrete Cutting: core drilling or slab work written in **Other Concrete Work** now has its own boxes; move it there so it is priced.
- Plumbing: the old Sanitary and Water piping come back as piping rows at the old live price, flagged. Choose the material and size so the sheet's rate is used.

### Bid dates on your calendar

1. Click **Calendar**.
2. Copy **Every Open Bid**, or the link for only the bids you estimate, and add it to Outlook or Google Calendar.
3. **Reset The Link** makes a new link and turns the old one off.

## Rules And Why

- Every lead needs a verified Florida project address. Why: this system is for Florida projects only, and the address carries over to the project.
- A real production rate from finished jobs is only a check on the AI's labor. It never changes a price or the estimating sheet. Why: prices come from the one sheet the owner chose, and a rate from a few finished jobs is a reason to look, not a new price.
- An invitation link is required when the source is Building Connected or GC Bid Portal. Why: the estimator must be able to open the invitation.
- A lead must have a bid due date before it is accepted. Why: the trackers, clean-up and calendar all run on that date.
- Only accepting a lead makes someone its estimator. Why: reviewing or fixing a date should not hand the job to the person who did it.
- A submission needs the proposal PDF and a priced trade on every row. Why: the record must show exactly what was sent, and the project is built from those prices.
- A submission date cannot be in the future or before the lead was accepted. Only the owner can enter an earlier date. Why: some bids went out before they were entered here; the owner records those and the dates are moved back to match.
- A PDF used for one submission cannot be used again. Why: each bid version keeps its own file.
- A submitted PDF is never deleted. Removing a submission needs a reason. Why: the bid history must stay complete.
- Only a submitted proposal can be Awarded, Not Awarded or No Communication From GC. Awarding needs priced trades. Why: the project's contract amounts come from them.
- GC: Selected Us does not create the project. Why: the project is created only after the issued contract is confirmed; a to-do is made to get it.
- GC: Not Selected is only for an explicit rejection of all the submitted scope. Why: it records the bid as lost and stops outreach.
- Follow-up steps go in order: first email after 7 business days, Call 1 three days later, Call 2 at least two days after Call 1, final email four days later, then the case closes as No Response two days after. Why: this is the approved follow-up workflow. Waits count Monday to Friday, Eastern time.
- The first email cannot be logged without a GC contact email. A call needs an outcome, and an answered call needs a note. Why: nothing is invented, and an answered call usually changes the plan.
- Nothing can be logged for a future date or before the submission. Why: the log records only what really happened.
- With a planned start, the last contact is four business days before it. If the steps cannot fit, the case moves to Needs Schedule Review and outreach pauses. Why: chasing a GC after work starts is pointless.
- Closed as No Response is not a loss. Why: the GC never answered; the proposal and history are kept.
- The clean-up declines a New lead two days after its bid date, after 7 working days if nobody takes it up, and a Tier 3 or 4 lead when its week is over. Why: the Bid Opportunities list stays short and current. The numbers can be changed on Insights.
- Accepted or Started work with nothing submitted shows Lead is expiring three days after the bid date and becomes Decided Not To Submit five days after. Why: unfinished work should not sit on the trackers.
- The clean-up never moves a lead with no due date, a lead brought back or taken on by hand after its bid date, or anything submitted. Why: those were done on purpose.
- The estimator on a lead that has been taken up and the owner are alerted two days and one day before its bid date while nothing is submitted, and the day before the clean-up closes it. Each alert is sent once for a lead and a bid date; a changed bid date starts them again. Why: a lead used to close by itself after its bid date with no word to anyone, and a bid could be missed without anybody noticing.
- A bid email that moves the bid date or brings an addendum changes every open lead (New, Reviewing, Accepted, Started, Submitted) and writes a note. For every one of them except a New lead it alerts the estimator, or the owner when there is none. Why: a date that moves while the job is being priced is the one most likely to be missed.
- A lead that is still New raises no alert and no email of any kind: not for a changed bid date, an addendum, **Bid Due In 2 Days**, **Bid Due Tomorrow**, **Lead Closes Tomorrow** or a missing bid date, and nobody is told that a new lead arrived. Once the lead leaves New its alerts work like any other lead's, and nothing is sent for what happened while it was New. Why: the owner decided that new leads never alert anyone. This replaces the earlier rule that a New lead's alerts showed in the platform with no email; its reason (New leads arrive in numbers and would bury the ones that matter) is why they were already kept out of email.
- When an email moves the bid date ahead on a lead that was taken on after its bid date, the clean-up and its alerts apply to that lead again. Why: it was left alone only because its date had passed, and that is no longer true.
- A submitted lead also gets the new bid date, and its note says the proposal was already sent. Why: nothing is worked out from the bid date after a proposal is submitted, and a moved date or an addendum may mean pricing and sending it again.
- A Declined, Decided Not To Submit, Awarded, Not Awarded or No Communication From GC lead is never changed or reopened by an email. Why: a person closed it, and only a person brings it back.
- The same email never adds a second note or alert, and it does not change a date back that someone typed in after it. A **Bid Due** date typed on the lead stands until an email written after it was typed gives another date; an earlier email, or a reminder that repeats the old date from before, does not change it. A date typed before Dec 31, 2026 does not have this protection until it is typed again. Why: a thread is read again each time a message is added to it, and the person who typed the date knew something the earlier email did not.
- Only the owner and Sub Admins change the clean-up rules and the target margin. Only the owner changes the estimating sheet version, the Claude model, the AI instructions and the templates, in Admin, AI Estimating. Why: these affect every estimator's work.
- Keep your calendar link private. Why: anyone with the link can see the bid list.
- A calendar link stops working the day the person no longer has Estimating, and works again if it is given back. Why: the link shows the bid list without a sign-in, so it must follow the person's access.
- The **Send Bid Date** bookmark saves by itself only from the browser the bookmark was made in. A link to that page from anywhere else shows what it would save and waits for **Save This Bid Date**. Why: a link sent in an email or a message must not be able to change a bid date just by being opened.
- A link in an AI answer that goes outside the platform and SharePoint shows its website in brackets after it. Why: the words of a link can say anything; the website name cannot.
- An Excel or Word file given to the AI can hold up to 40 MB once opened, and a plan PDF inside a zip up to 480 MB. A larger one is refused with a message. Why: a small file can be made to open into something huge, which would stop the platform for everyone.
- The AI looks at a lead's invitation page for a missing bid date once in 12 hours, also when the page did not open, and reads only the first part of the page. Why: a page that hangs or never ends must not be tried again on every refresh.
- The estimating chat runs on the one Claude model and effort the owner chooses in Admin, AI Estimating, for every conversation, with no fallback model. A change reaches open conversations with their next answer; that answer sends the plans again without the saved copy (the cache belongs to one model) and without the earlier working out, so it costs more, and it is best to change the model between estimates. Why: the owner decides the trade-off between care and cost, and every estimate at a given time comes from the same model.
- Only the owner sees what an answer cost. Why: AI spending is the owner's to watch.
- A message is sent only when at least one trade is ticked under **Trades To Estimate**. Without one, **Send** is off and the platform refuses the message with **Tick at least one trade first.** before the plans go anywhere. Conversations already on the lead can still be opened and read. Why: with no trade the AI read the whole plan set only to ask which trades to price, and that reading was paid for.
- The AI service keeps the plans, the instructions and the conversation in its memory for one hour after each message (it was five minutes). A message sent within the hour reads them from memory at a small part of the price. After more than an hour with no message, the next message has the plans read again at full price. Why: an estimator who stops to measure, take a call or have lunch was paying for the whole plan set again on coming back; keeping them an hour costs more when they are saved (twice the input price where five minutes cost one and a quarter) and much less every time they are read.
- A conversation keeps the instructions it started with, and a later change reaches it as a note with the next message. Why: the plans stay in the AI's short-term memory, which keeps each answer cheap, and the AI's earlier reasoning stays valid, so a price change in the middle of an estimate is announced, not missed.
- Sheet Zoom gives the AI up to 6 close-ups for one sheet (or one part of a sheet), 36 in one answer and 90 in one conversation, fewer when the conversation is nearly full, and a quantity measured from close-ups is still an estimate. Why: a zoomed sheet costs about as much as seven ordinary plan pages and stays in the conversation, and a conversation that is too full stops answering; a drawing read by the AI is never as sure as a PlanSwift takeoff.
- Mechanical (M) and electrical (E) sheets are left out of the plans the AI reads, but only a page whose sheet number starts with a single M or E, that comes after the last architectural or structural sheet, and that itself says mechanical or electrical. A page with a title that says demolition, removal, existing, elevations, plumbing, millwork or equipment plan is sent, and in doubt a page is sent. The AI is told which sheets were left out and can zoom into one. Why: byOther does not price those trades, and every page sent is read and paid for in every answer; a page sent for nothing costs a little, but a page missing can cost an estimate, so the platform leaves a page out only when it is sure.
- In every plan set, large or not, the Plumbing sheets (sheet numbers starting with P or PL, after the last architectural or structural sheet) are sent to the AI only while **Plumbing** is one of the trades selected on the lead (**Trades To Estimate**, or a priced trade). A conversation that already has them keeps them; **New Conversation** gets the set without them. A Plumbing sheet is left out only when the platform is sure it is one; in doubt it stays. Why: the AI needs those sheets to estimate Plumbing, and on a lead without Plumbing they are pages read and paid for in every answer for nothing.
- One answer takes up to 12 steps (each round of zooming or making a preview is one). At the limit the answer says it stopped and asks you to tell it to go on. Why: an answer that never ends would keep spending.
- Every preview gets the Math Check, and it never changes a price by itself. Why: the AI can make an arithmetic slip or use a rate that is not on the sheet; the estimator decides, with the numbers in front of them.
- The AI, the Price Calculator and the Math Check price from the estimating sheet version the owner chose; once one is chosen, the other files in the folder are not read (until then every file is read, and the calculator uses the highest version). Why: a new version can wait in the folder until it is ready, and every estimate uses the same prices.
- The Price Calculator takes every rate from the Excel estimating sheet in SharePoint and never a number of its own. Why: the sheet is the only pricing authority; a rate it cannot find is flagged, not guessed.
- Overhead & Insurance goes on every trade except the ones OVERALL RULES names (Demolition and Concrete Cutting on v3.1), and never on the hotel. Why: those trades are priced at cost, and the hotel is a separate line with no Overhead & Insurance, as the sheet says; reading the list from the sheet means a new version is followed as written.
- The night/after-hours differential is decided per trade, only when the plan notes restrict that trade to night or 3rd shift, and it goes on labor only. A trade at standard hours gets the proposal note that the labor rate may increase if the Landlord requires after-hours work. Why: OVERALL RULES says so; material and rentals cost the same at night, and the GC must see the plan note the price rests on.
- The hotel is priced per night, only on a job past the sheet's driving distance and only for a trade with at least the sheet's minimum crew-days; Demolition's nights are its crew-days. Why: OVERALL RULES counts the hotel in nights and only for crews that stay.
- When several trades work high there is one shared lift, carried by Framing. Why: OVERALL RULES says so; a lift in every trade would charge for several lifts on one job.
- No extra material and no procurement add-on are priced. Why: Estimating v3.0 removed them.
- A phased project is flagged on every trade with labor, never priced. Why: OVERALL RULES leaves the phasing differential to the estimator.
- Demolition is never less than the sheet's minimum crew-days, checked after the shared lift is taken out. Why: a lift carried by Framing is not Demolition's work and must not count toward its minimum.
- Plumbing piping is priced at the sheet's rate for its material and size; a live price only for a size or material the sheet does not have. Why: v3.1 gives the piping rates by size.
- A rule still open on the sheet's v3.0 CHANGES tab is priced as the tab reads now and flagged with its number. Why: nothing is guessed, and the estimator sees each price that may change.
- Takeoff matches are kept for the whole company. Why: PlanSwift names repeat from job to job, so each one is matched once.
- The Past Jobs Check compares prices per square foot with byOther's own submitted proposals and never changes a price. Why: a price far from what we usually send is worth a second look, but the job may really be different; the estimator decides.
- Square feet the AI read from the plans fills only an empty box, and the estimator's number always wins. Why: the AI's reading is a help, not a record; the estimator knows the job.
- Past jobs are the last 24 months, and a trade needs 5 of them to be compared. Why: older prices are out of date, and fewer jobs are not enough to say what is usual.
