# Estimating

The Estimating tab takes a Florida bid invitation from the first email to a submitted proposal and, when the job is won, to a project in Job Costing. The owner, Sub Admins and Estimators can work here. Exec Assistants can see everything but cannot change it. The owner can turn the tab on for another person; that person then works here as an Estimator.

## How It Works

Every job is one lead. A lead moves through these statuses: New, Reviewing, Accepted, Started, Submitted, and then Awarded, Not Awarded or No Communication From GC. A lead can also be Declined (before work starts) or Decided Not To Submit (after work starts).

The tab has five sub-tabs:

- **Bid Opportunities** — New leads waiting for a decision, grouped by the week their bid is due.
- **Proposal Tracker** — Leads in Reviewing, Accepted and Started.
- **Submittal Tracker** — Work that is accepted, started or submitted, as a list or a calendar.
- **Follow Ups** — One follow-up case for each submitted bid version.
- **Insights** — Win rates, margins by trade, and the lead clean-up rules.

Above the sub-tabs is the figures strip. It shows counts such as Accepted, Submitted, Awarded and Win Rate. Pick the period (This Month unless you change it), pick **Mine** or **All**, and use **Choose Figures** to pick which figures show. Click **Figures** to fold the strip to one line.

The search box at the top finds any lead by project, GC, client, contact, city or proposal number, whatever its status, declined ones too. Click **Clear** to go back to the list.

### Where leads come from

- The Gmail feed reads bid invitations at 8:00 AM and 1:00 PM Eastern. Click **Refresh Now** to read them right away. Only Florida jobs are kept.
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

- **Project Folder** — **Open The Project Folder** opens it in SharePoint, where it is now, even after it was renamed or moved. If it was deleted, an estimator's click makes it again.
- **Plans** — **Upload Plans** takes the ZIP from BuildingConnected or a PDF, up to 600 MB. A PDF with BID SET in its name saved in the 01. DL folder also counts as the plans.
- **Proposals** — **Upload Proposal** takes a PDF or Word file. Only the latest PDF and latest Word show; older ones are under **Earlier Files**. The trash can (**Remove**) takes a file off the lead and sends the SharePoint copy to the recycle bin. **Sync With SharePoint** makes the folder if it is missing and reads what is in it.
- **Notes And Activity** — Every status change and edit is logged here. Type a note and click **Add Note**.
- **Bid Versions** — Each submission. While the lead is Submitted, the trash can (**Remove**) voids a submission; you must give a reason. The PDF stays in the folder.
- **Pitched To More Than One GC** — For a bundled job. **Split Out** makes a GC its own lead again. **Not This Job** takes a GC's invitation off when it is a different job.
- **Join Another Lead** — Joins a lead that is the same job but was not joined on its own. The lead you opened is the one kept.

### Change a status

1. Pick the new status in the status box on the row or lead page. Only allowed moves are listed.
2. Fill in the window and click **Confirm**. For an award the button is **Award And Create Project**; for a reopen it is **Reopen**.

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

The **Send Bid Date** bookmark does the same in one click: drag it to your bookmarks bar once, then click it on an invitation page.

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

1. On the lead, click **Open The Estimating Chat**.
2. Tap the trades under **Trades To Estimate**. The AI estimates only those.
3. Type a question or ask for the proposal, and click **Send**. Use **Attach…** for a PlanSwift takeoff, photos or documents, a proposal to check, or revised plans.
4. Each proposal shows as a preview first. Check **How It Was Priced**, the flagged items and **Needs Update**. Click **Open Preview** to see the PDF.
   - **Math Check** under the prices is the platform's own check, with no AI: every line's quantity times its rate, the lines against each trade's price, and every rate the AI says came from the estimating sheet against the numbers on the sheet. What does not match is listed in yellow, and the AI is told so it can send a corrected preview.
   - **Past Jobs Check** under that compares each trade's price per square foot with byOther's past submitted proposals. A price lower than 9 in 10 of those jobs, or higher than 9 in 10 of them, is listed in yellow with what most of them were. Otherwise it names the trades that are in line. A trade it could not compare is listed under **Not compared** with the reason: not enough past jobs, not priced yet, or a title that is not one trade (for example DRYWALL & ACT priced together). It needs the lead's **Square Feet**.
5. Click **Create Final Proposal** to save the Word and PDF on the lead as the next version.

The proposal is made on the byOther proposal template (or the one the owner loaded in Admin, **AI Estimating**): a cover page with the project name, the trades, the GC and the site from the lead, then the **Scope of work** pages with one row per trade, its scope lines and its price. A revision shows **Revision N** after the trades on the cover.

- **New Conversation** starts a fresh chat; the old one stays on the lead.
- **Estimating Instructions**, **Needs Update List** and **What The AI Learned** show what the AI follows and has learned. The instructions are changed in Admin, AI Estimating; the owner still marks items **Updated** in the **Needs Update List** here.
- The lines under the title show what is in use: **Pricing from** names the estimating sheet version, and the **AI** line names the Claude model and effort and the instructions version. The owner chooses all of them, and the proposal template, in Admin, **AI Estimating**; the owner and Sub Admins get a link to it under those lines.
- The owner also sees what each answer cost, next to its time, and what the whole conversation has cost so far.
- A conversation keeps the instructions it started with: the estimating sheet, the **Estimating Instructions** and **What The AI Learned** as they were at its first message. If any of them changes while the conversation is going, the AI is given the new version once, with the next message, and says what changed and whether a price it already gave would change. It does not reprice on its own; ask it to.
- What an estimator types in the chat ("use $2.40 for drywall on this job") counts for that conversation only. To change a price for every job, put a new version of the estimating sheet in SharePoint and have the owner choose it in Admin, **AI Estimating**.
- **New Conversation** starts with the instructions as they are now.

### See past jobs and a rough price

Click **Past Jobs** in the estimating chat. It needs the lead's **Square Feet**.

- For each trade on the lead: how many past jobs there are to compare with, what most of them were per square foot, the middle one, the middle for this GC and for jobs we were awarded, and a **Rough Price** for this job with its range.
- The rough price is the middle price per square foot of the past jobs times this job's size. Use it to check a price or to answer a GC before the takeoff is done. It is not a price to send.
- Past jobs are each lead's latest submitted proposal from the last 24 months, on leads with **Square Feet** entered. A job split by GC counts once (the awarded GC's proposal when there is one), and a job is never compared with itself under another GC. Jobs of the same building type, in a mall or not, are used when there are at least 5; otherwise the same building type; otherwise every past job. A trade needs at least 5 past jobs.
- The window says how many submitted leads have no **Square Feet**. Entering it on those leads (open the lead, **Edit**) adds them.

### Price a takeoff with the Price Calculator

The **Price Calculator** prices a job by the estimating sheet with no AI and no AI cost. It reads every rate from the Excel estimating sheet in SharePoint (ByOther, Estimating Sheet): the version the owner chose in Admin, **AI Estimating**. A new version with new prices is used once it is chosen there. Until a version is chosen, the calculator uses the highest version in the folder. The AI still reads the plans and writes the scope.

1. In the estimating chat, click **Price Calculator**. The lead's trades are ticked to start with.
2. Tick **Enclosed Mall Or Night Work** and **More Than 60 Miles From Davenport, FL 33897** when they apply.
3. Enter the quantities for each trade, or click **Load PlanSwift Takeoff** and choose the Excel or CSV export.
   - Each takeoff line shows what it fills in. Change it in **Fills In** if it is wrong, or choose **Nothing**. Your choice is remembered for the whole company, so the next takeoff with the same names fills in by itself. A line marked **Guess** was matched by its words and unit and has not been kept yet: click **Keep** when the guess is right, so it is remembered like a choice. A takeoff can have up to 2,000 lines; export a bigger one by trade or by sheet.
   - Click **Fill In From The Takeoff** to put the quantities in the boxes. Check them.
4. For Framing & Drywall, add a row for each wall type on the partition schedule: length, height, what it goes to (deck, ceiling or free-standing), gauge, stud, spacing, openings, corners and ends, board sides, board and finish.
5. Enter the live prices the sheet asks for (ACT grid, plumbing fixtures and piping, liner panel). A live price left blank is flagged and not priced.
6. Click **Work Out Prices**. Each trade shows its lines, as on a preview: quantity, unit, rate, amount and the tab the rate came from, with what is flagged in yellow. The prices are saved on the lead. The **Past Jobs Check** is under the prices, as on a preview.
7. Click **Put In The Chat**. The prices go in the chat box; add anything else and click **Send**. The AI uses those prices as they are and writes the scope around them.

How it prices, by the sheet:

- **Demolition** is at cost, with no Overhead & Insurance: crew days (each task rounded up to whole days) times the crew day rate (carpet and base removal at its own day rate on the sheet), floor removal and walls per SF, fixtures and signs each, the floor scraper when tile or VCT is over 500 SF, and the lift by working week when there is any ACT removal or the deck is over 14 feet. No deck height means 20 feet, flagged.
- **Framing & Drywall**: studs by count (spacing, plus 2 per opening and 1 per corner or end) at the length bought (the next size up; a wall to the ceiling buys the size above the ceiling height), track in 10 foot pieces (slip track at the deck when the wall goes to deck; hat channel takes no track), labor per LF by height, the bridging allowance, board by sheets, mud, tape (cement board is not taped or finished), corner beads and screws, hang and finish, the lift by wall height and framing total (a soffit does not count as a tall wall), the extra material and the procurement add-on at the sheet's percentages, each on its own line. A list such as wall types takes up to 300 rows; more are flagged and the trade is not complete.
- Every trade but Demolition gets Overhead & Insurance at the end. The mall or night differential and the hotel (the rooms a day the sheet says, for the days you enter) are added per trade.
- A rate the platform cannot find on the sheet is listed as **Not Found On The Estimating Sheet**, and its line is not priced. Nothing is guessed.
- The same goes for the counts the sheet gives, such as SF per gallon of paint, LF per roll of tape or SF per FRP panel: if one is not on the sheet, that line is not priced and the trade is marked not complete.
- A percentage is read as written on the sheet: 1% is one percent.

### Bid dates on your calendar

1. Click **Calendar**.
2. Copy **Every Open Bid**, or the link for only the bids you estimate, and add it to Outlook or Google Calendar.
3. **Reset The Link** makes a new link and turns the old one off.

## Rules And Why

- Every lead needs a verified Florida project address. Why: this system is for Florida projects only, and the address carries over to the project.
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
- Only the owner and Sub Admins change the clean-up rules and the target margin. Only the owner changes the estimating sheet version, the Claude model, the AI instructions and the templates, in Admin, AI Estimating. Why: these affect every estimator's work.
- Keep your calendar link private. Why: anyone with the link can see the bid list.
- The estimating chat runs on the one Claude model and effort the owner chooses in Admin, AI Estimating, for every conversation, with no fallback model. A change reaches open conversations with their next answer; that answer sends the plans again without the saved copy (the cache belongs to one model) and without the earlier working out, so it costs more, and it is best to change the model between estimates. Why: the owner decides the trade-off between care and cost, and every estimate at a given time comes from the same model.
- Only the owner sees what an answer cost. Why: AI spending is the owner's to watch.
- A conversation keeps the instructions it started with, and a later change reaches it as a note with the next message. Why: the plans stay in the AI's short-term memory, which keeps each answer cheap, and the AI's earlier reasoning stays valid, so a price change in the middle of an estimate is announced, not missed.
- Every preview gets the Math Check, and it never changes a price by itself. Why: the AI can make an arithmetic slip or use a rate that is not on the sheet; the estimator decides, with the numbers in front of them.
- The AI, the Price Calculator and the Math Check price from the estimating sheet version the owner chose; once one is chosen, the other files in the folder are not read (until then every file is read, and the calculator uses the highest version). Why: a new version can wait in the folder until it is ready, and every estimate uses the same prices.
- The Price Calculator takes every rate from the Excel estimating sheet in SharePoint and never a number of its own. Why: the sheet is the only pricing authority; a rate it cannot find is flagged, not guessed.
- Takeoff matches are kept for the whole company. Why: PlanSwift names repeat from job to job, so each one is matched once.
- The Past Jobs Check compares prices per square foot with byOther's own submitted proposals and never changes a price. Why: a price far from what we usually send is worth a second look, but the job may really be different; the estimator decides.
- Square feet the AI read from the plans fills only an empty box, and the estimator's number always wins. Why: the AI's reading is a help, not a record; the estimator knows the job.
- Past jobs are the last 24 months, and a trade needs 5 of them to be compared. Why: older prices are out of date, and fewer jobs are not enough to say what is usual.
