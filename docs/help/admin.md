# Admin

Admin holds the lists every other tab picks from, the company settings, the outside connections, what the estimating AI uses, what the AI costs, and these help pages. The Super Admin and Sub Admins see it, and so does anyone with the Admin Lists area (Exec Assistants have it by default).

## How It Works

Admin has six groups. Click a name under the **Admin** heading to switch.

- **Lists**: vendors, subcontractors, employees, trades and GCs.
- **Company**: people and access, deleted projects, past records brought in from QuickBooks, time clock rules, lead clean-up rules, company overhead and login time.
- **Connections**: Google sign-in, the Gmail bid feed, SharePoint, QuickBooks, DocuSign and text messages. Only the Super Admin and Sub Admins see this group.
- **AI Estimating**: the one place to choose what Estimate With AI uses: the estimating sheet version, the Claude model and effort, the estimating instructions, the proposal template and the change order template. Only the Super Admin and Sub Admins see this group, and only the owner changes it.
- **AI**: what the AI costs, as it is used and as Anthropic bills it, and who has used how much.
- **Help**: a page for each tab on how it works and how to fill it out, then the monthly release notes (what changed and why).

Each section folds away under its own title. Click the title to open or close it. **Open All** and **Close All** do every section at once, and the **Find a section…** box hides the ones whose title does not match what you type. This browser remembers which sections you left open.

### Who Sees What

- **Lists**: everyone who can open Admin. Only the owner sees an employee's pay type and rate.
- **Company**: the owner sees every card. Sub Admins see **Time Clock Rules**, **Lead Clean-Up Rules**, **Company Overhead** and **Login Time**. Everyone else sees **Time Clock Rules**, read only.
- **Connections**: the owner sees every card. Sub Admins see **Bid Invitations From Gmail** only.
- **AI Estimating**: the owner and Sub Admins see every card. Only the owner changes them; Sub Admins see what is in use.
- **AI**: everyone sees **AI Reading (Receipts, Invoices, Plans)**. Only the owner sees **AI Usage And Spending**.
- **Help**: everyone who can open Admin.

### The Buttons In Every List

Projects, estimating, receipts, compliance and the time clock all pick from the lists. Each list has the same buttons.

- **+ Add** (for example **+ Add Vendor**): opens the form for a new record.
- **Edit**: opens the same form for that record.
- **Archive** and **Restore** (for employees, **Deactivate** and **Activate**): hides the record from new choices but keeps it and its history. Archived rows show in grey.
- The trash can (**Delete**): removes the record for good. It is refused when the record is used anywhere.

### Help

One card for each tab's help page, then the release notes, newest month first. Open the card you need, or type its name in the **Find a section…** box.

## How To Fill It Out

Every list form works the same way.

1. Go to **Admin**, **Lists** and open the list.
2. Click **+ Add** (or **Edit** on a row).
3. Fill in the form and click **Add** (or **Save**).

### Trades

The trades the company works. Projects pick their trades from this list, and the crew picks trades at clock-out.

- **Name**: required. Up to 100 characters. No two trades can have the same name.
- **Order**: a whole number. Lists show the trades in this order, then by name.

### GCs

The general contractors the company works for. Projects and leads pick the GC from this list.

- **Name**: required. Up to 200 characters.
- **Contact Person**: optional. The usual contact there.
- **Email** and **Phone**: optional.
- **Address (Optional)**: street, city, state and ZIP. Click **Verify Address** and pick the match with **Use This Address**. A green check shows once it is verified. **Change** opens the fields again.

### Subcontractors (Labor, Vetted)

Labor companies and people the company hires. A subcontractor must be verified before they can be paid. Saving a new subcontractor also makes their folder in SharePoint, under ByOther, Subcontractors, their name.

- **Name**, **Contact Person**, **Email**, **Phone** and **Address (Optional)**: the same as for a GC.
- **W-9**: choose their W-9 file (PDF or picture). It is read right away. The address on it is compared with the address above, and filled in when the address is empty. You are told if the name on it differs.
- **Insurance**: **Certificate Of Insurance (COI)** or **Workers Comp Exemption**. Leave it on **Add the insurance later** (or **Leave as it is** when editing) if you have no file.
- **Insurance File**: the certificate or exemption. It is read right away and fills in the type and the expiration date. With several coverages, the earliest date is used.
- **Insurance Expires**: required for a certificate of insurance. Check the date that was read.

Choose one file at a time and wait for it to finish reading before you click **Save**. After saving you see whether they are verified and, if not, what is missing. The **Verification** column shows **Verified** or **Unverified** with the reasons, and a link to their **SharePoint Folder**.

The owner sees **Verify** on an unverified subcontractor. It marks them verified by hand, without complete papers. **Remove The Override** in their form takes it back.

### Vendors (Materials, Lodging, Equipment, Purchases)

Suppliers, hotels, rental yards and stores. Receipts, supplier invoices and vendor payments pick from this list.

- **Name**: required. Up to 200 characters.
- **Type**: Materials, Hotel / Lodging, Equipment or Other purchase.
- **Credit Limit**: optional. The vendor's credit limit. Compliance shows a vendor whose balance is over it.
- **Statement day (day of the month it closes)**: optional, 1 to 31. Fill it in for a vendor that sends a monthly statement. Two days after that day, the Exec Assistant (or the owner, when there is none) gets an alert to upload the statement, repeated each week until it is in.
- **Website**: optional. Type it like www.example.com.
- **Email**, **Phone** and **Address (Optional)**: optional.

A vendor typed in on a receipt or vendor invoice without saving it to the list is a one-time vendor, kept off the vendor choices. Tick **Show … one-time vendors** to see them, and click **Save As Vendor** to add one to the list.

### Employees (1099 Crew, Time Clock)

The crew who use the time clock. They are paid as 1099 workers.

- **Name**: required. Up to 200 characters.
- **Position**: optional. Skilled Labor, Carpenter, Carpenter Helper, Foreman or Supervisor. A Supervisor does not pick trades on the time clock; their hours go to the whole job.
- **Pay Type**: owner only. hourly or daily.
- **Rate ($/Hr Or $/Day)**: owner only. The rate per hour, or per day for daily pay.
- **Phone** and **Email**: optional. The phone is used for the automatic PIN and for text messages.
- **Address (Optional)**: the address for the 1099. It must match the W-9.
- **W-9 File**: their W-9 (PDF or picture). It is kept private in the platform, not copied to SharePoint, and only the owner and Sub Admins can open it.
- **Time Clock PIN**: only when adding. Optional, 4 to 8 digits.

The **1099 Info** column shows **Ready** or **Not Ready** with what is missing. If the address could not be matched to the W-9 automatically, compare them yourself and click **The W-9 Shows This Address**.

To change a PIN, click **Change PIN** (or **PIN: Automatic** when the employee uses the automatic one). Type a new one in **Choose A PIN** and click **Save PIN**, or click **Use The Automatic PIN Instead**. Setting a PIN also clears a lockout.

### Users & Access (Company, Owner Only)

Everyone who signs in to the office platform. The table shows **Email**, **Name**, **Title**, **Access**, **Areas** and **Active**.

1. Click **+ Add User**, or **Edit** on a person.
2. Fill in the form and click **Add User** (or **Save**).

- **Company Email**: required. Their company email. It cannot be changed later.
- **Name**, **Title** and **Phone**: optional. The phone is used in follow-up emails and for text messages.
- **Time Clock (Link To An Employee)**: link the login to an active employee to give them a **Time Clock** tab. One login per employee.
- **Access Level**: Sub Admin, Exec Assistant, Estimator or Project Manager.
- **Password** (**New Password** when editing): at least 10 characters. Hidden when the company signs in with Google only.
- **Where This Person Can Work**: tick **Choose by hand** to pick the areas yourself. Otherwise the access level decides.
- **What Shows On Their Dashboard**: tick **Choose the cards by hand** to pick their dashboard cards. Otherwise they get every card their access allows.

**Deactivate** stops a person signing in; **Activate** lets them back.

### Deleted Projects (Company, Owner Only)

Projects deleted from the platform, with who deleted them and when. Their files are still in SharePoint.

1. Find the project.
2. Click **Restore** and confirm. It comes back as inactive.

### 2026 Jobs From QuickBooks (Company, Owner Only)

Finished 2026 jobs that were never on the platform, so 2026 revenue is complete. Jobs started in 2025 are left out. The **Status** column shows **Not Added**, **Added** (with any invoices still missing), or **Check** with the name of a project that looks like the same job.

1. Find the job.
2. Click the button in its row. A message says what was added.

- **Add**: puts the job on the platform as an inactive project with its trades, approved change orders, invoices and payments. If a project with a close name exists, you are asked first.
- **Add Missing**: brings in invoices that are still missing.
- **Pay Out**: records what is still open as paid, for a job the GC paid in full.

Costs and subcontractors are not brought in.

### Past Vendor Bills (Company, Owner Only)

Vendor bills from before the platform (Sunbelt, Home Depot, L&W and FBM), so Compliance shows what is owed to each vendor today.

1. In **Jobs**, check the **Project** for each job. Pick one where it says **Not picked: General** or is wrong.
2. In **Vendors**, click **Add** (or **Add Missing**).
3. If a bill went to General and its job now has a project, click **Move To Jobs**.

### Time Clock Rules (Company)

Only the Super Admin and Sub Admins can change these. **Copy Link** copies the time clock page address to send to the crew.

1. Change the rules.
2. Click **Save Rules**. New punches use them.
3. To re-cost past weeks with today's rules and rates, click **Recalculate Past Labor** and confirm.

- **Pay Overtime**: tick to pay overtime to hourly crew. On unless changed.
- **Overtime After (Hours/Week)**: 0 to 168. Default 40.
- **Overtime Multiplier**: 1 to 3. Default 1.5.
- **Daily-rate: Full Day At (Hours)**: 1 to 24. Default 6. A shorter day pays half the day rate.
- **Auto Lunch (Minutes, 0 = Off)**: 0 to 180. Taken off each clocked day long enough to need it.
- **Lunch Applies After (Hours)**: 0 to 24. Default 6.
- **Workday Starts**: the start of the day. Default 7:00 AM.
- **Late Grace (Minutes)**: 0 to 120. Default 5. A clock-in after the start plus these minutes is marked Late.
- **Round Hours To (Minutes, 0 = Exact)**: 0 to 60. Clocked hours are rounded to the nearest step.

### Lead Clean-Up Rules (Company, Super Admin And Sub Admin)

The rules that move leads by themselves, checked every hour and at each Gmail refresh. The same card is on Estimating, Insights. Each rule has an **On** box.

1. Tick or untick **On** and change the numbers.
2. Click **Save Rules**. The next check uses them.

- New lead past its bid date: declined this many days after the bid due date, 0 to 30.
- Reviewing lead past its bid date: the same switch, with its own days, 0 to 30.
- New lead nobody took up: declined after this many working days (Monday to Friday), 1 to 60.
- Far-away New lead: a lead of this tier and up (1 to 4) is declined when the week it arrived in is over.
- Accepted or Started, nothing submitted: shows "Lead is expiring" this many days after the bid due date (0 to 30), then becomes Decided Not To Submit after this many days (1 to 60).

### Company Overhead (Company, Super Admin And Sub Admin)

Costs that are not one project's (insurance, office, software), spread over active projects by revenue so each project shows profit after its share. Only the owner can add or change items.

1. Click **+ Add Overhead** (or **Edit** on an item).
2. Fill in the form and click **Save**.

- **Name**: what the cost is.
- **How It Is Figured**: Percent of revenue, or Fixed amount per year.
- **Percent (E.g. 2.5) Or Yearly $**: the percent, or the yearly dollar amount.
- **Policy Date (Start / Renewal)**: optional. With a date, the cost is shared only by the contracts logged in that policy year. Blank shares it across active projects.

**Pause** stops an item counting; **Resume** turns it back on. **Spread By** (owner only) chooses Contract value or Billed to date. The table below shows each project's share and its profit after overhead.

### Login Time (Company, Super Admin And Sub Admin)

**Signed In Now** lists who was active in the last 15 minutes. **Today** lists each person's active hours, first and last activity, and sign-ins. **Open Login Time Report** opens the full report in Reports. The time clock is not counted.

### Sign In With Google (Connections, Owner Only)

Lets people sign in with their company Google account instead of a password. Click **Copy** next to the redirect address and add it in the Google Cloud console, as the card explains. Each person still needs an active login in **Users & Access**. Only company Google accounts are accepted.

### Bid Invitations From Gmail (Connections)

Reads bid invitations from the company Gmail into Estimating. Only the owner can **Connect Gmail**, **Disconnect** or **Look Back 30 Days**. Sub Admins can use the rest.

1. Type in one of the boxes below.
2. Click **Save** next to that box. The next refresh uses it.

- **Refresh Now**: reads new mail now.
- **GCs That Email Invitations Directly**: domains or addresses, separated by commas, like powerhousenow.com.
- **Estimating Inbox (Every Email Is Read)**: addresses like estimates@byother.net. The AI turns real requests to bid into leads.
- **Gmail Label To Read**: optional. Blank reads everything from BuildingConnected.

The table shows each past read: how many emails were read, new, updated, skipped (not in Florida) and auto-declined.

Under **Region Tiers (Ranking)**, click **+ Add City**, type the **City**, pick the **Region Tier** (1 to 4) and click **Save**. **Change Tier** changes one. Cities not listed are Tier 3. Leads are ranked by tier.

### SharePoint, QuickBooks And DocuSign (Connections, Owner Only)

- **SharePoint (Shared Project Folders)**: shows whether the shared folders are connected. **Test Connection** checks again.
- **QuickBooks (Invoices And Expenses)**: **Connect QuickBooks** or **Disconnect**, and the steps to go live with the real company (**Go Live With Your Real Company**, closed once the real company is connected and no test rows are left; click it to open). See the QuickBooks help page.
- **DocuSign (E-Signatures)**: **Connect DocuSign** or **Disconnect**. Documents are sent from a project's Documents.

### Text Messages (Connections, Owner Only)

Texts are sent only once the text service is set up on the server.

1. Tick the alerts you want and set their times.
2. Click **Save**.

- The follow-ups box: texts each estimator their due follow-ups on weekday mornings, at the time you set (default 8:30 AM).
- The time clock box: texts anyone still clocked in, every evening at the time you set (default 7:00 PM).

Times are Eastern. To check, type a 10-digit U.S. mobile number and click **Send A Test Text**. **Last Texts** lists recent texts and whether they were sent.

### Estimating Sheet Version (AI Estimating, Owner Changes It)

Chooses which file in the Estimating Sheet folder in SharePoint (ByOther, Estimating Sheet) is the estimating sheet. The AI, the Price Calculator and the math check all price from that one file.

1. Put the new version of the sheet (for example Estimating v3.1) in the Estimating Sheet folder in SharePoint. Keep the version number in the file name, for example v3.1 or 3.1; the **Version** column reads it from there.
2. Open this card. Every file in the folder is listed, the highest version number first (files with no version number last), with when it was last changed. The one in use has an **In Use** label.
3. Click **Use This Version** on the new file. From the next answer on, every conversation prices from it, and an open conversation is told the sheet changed.
4. To go back, click **Use This Version** on the earlier file. **Read Every File Instead** stops using one chosen file and reads every file in the folder, as the platform did before.

- Once a version is chosen, it stays in use until you choose another, even with a newer file in the folder.
- Until a version is chosen (the first time, and after **Read Every File Instead**), the AI reads every file in the folder and the Price Calculator uses the highest version. So after this was added, open the card once and press **Use This Version** on the current sheet (Estimating v3.1).
- If the chosen file is deleted from the folder, every file is read again and the **Estimate With AI** page says so in red until you choose another.
- The Price Calculator needs an Excel file. Choosing a Word or text file leaves the calculator without rates.

### Claude Model For Estimating (AI Estimating, Owner Changes It)

The model and effort every Estimate With AI conversation runs on.

1. Pick the **Model**. The line under the list says what it is good at and what it costs per million tokens.
2. Pick the **Effort**: **Medium** is quicker and cheaper, **High** is the starting setting, **Extra High** and **Max** think longer and cost more.
3. Click **Save Model**. The next answer in every conversation uses it. What each answer costs is in Admin, AI.

### Estimating Instructions (AI Estimating, Owner Changes It)

The scope rules and writing guide the AI follows. The card shows the version name in use, when it was updated and by whom.

1. Click **Edit Instructions**.
2. Click **Replace With A File** or **Add A File To The End** to load the new instructions (Excel, Word, text or Markdown), or paste them in the box.
3. Type the **Version name** (for example Estimating 2.42) and click **Save Instructions**. **Back To The Original** returns to the instructions the platform started with.

A conversation keeps the instructions it started with and is told once when they change. Prices come from the estimating sheet, not from this text.

### Proposal Template (AI Estimating, Owner Changes It)

The Word file the proposals made in Estimate With AI (**Create Final Proposal**) are made from, as Word and PDF. The original is the byOther proposal template: a cover page with the logo, the project name, the trades, the GC, the site and the company block, then the **Scope of work** pages with one row per trade.

1. Click **Download** to get the template in use, and make your changes in Word.
2. Keep the blanks in square brackets. The platform fills them in:
- **[PXXXXX]** — the P number (left out until the lead has one).
- **[Month D, YYYY]** — the date of the proposal.
- **[Project Name]**, **[GC Name]**, **[Street Address]** and **[City, FL ZIP]** — from the lead.
- **[Project Location]** — the city and state, for example Hernando, FL.
- **[Trade] / [Trade] / [Trade]** — the trades of the proposal, and the revision number on a revision.
3. Keep the table row with **[TRADE]**, the bullet lines under it and **$[Amount]** in its Total column. That row is copied once for each trade: the trade name, its scope lines as bullets (second and third levels further in), and its price in whole dollars.
4. Click **Load A New Template** and pick the file. A file without that row is refused and the message says what is missing. **Back To The Original** returns to the byOther template.

A blank with nothing to put in it is left out, or shows a dash when it sits under a label such as **General contractor**. The PDF is drawn from the same file: its logo, fonts, colors, header, footer and the note under the table. Proposals already saved are not changed. The older template (the **GC Name: Project Name – Project Location** line, the **Scope:** line and the trade row with **$**) can still be loaded and works as before.

### Change Order Template (AI Estimating, Owner Changes It)

The Word file for the proposals and change orders written on a project (the Change Orders tab, and **+ Proposal** on Trade Overview). The original is the byOther change order template, with its own look: the change order number and date at the top, the GC, the project and its site, the original proposal (the project's P number), one row per trade, the contract sums and the signature lines.

- It uses the same blanks and the same **[TRADE]** row as the proposal template, plus **[CO-XX]** for the change order number.
- The contract sums are filled in from the project: **Original contract amount** (the original amounts of its trades), **Previously approved change orders** (the approved change orders, not counting the ones made from this proposal), **This change order** (the total of the trades) and **Revised contract amount** (the three added up). A sum that is not known shows $_____. A deduct shows with a minus sign.
- **Load A New Template** loads one. **Back To The Original** goes back to the byOther change order template.

### AI Reading (AI)

Shows whether AI reading is connected, the tokens used this month and the documents read. There is no monthly limit on AI use.

### Monthly AI Bill (AI, Owner Only)

One month at a time: what the platform worked out next to what Anthropic actually billed.

1. Pick the month at the top right. This month is shown first.
2. **Platform Figure** is the total of every AI call that month, priced the moment each call finished.
3. **Billed By Anthropic** is Anthropic's own number, with the time it is current through, and **Difference** is the gap. The table below shows each day both ways.

- Anthropic's numbers arrive 4 to 24 hours after the calls, so today and yesterday usually show less than the platform figure. The gap closes on its own.
- Days and months are UTC, as Anthropic bills.
- Credits and auto-reload charges are not part of this report. They are in the Anthropic Console under Billing.
- To turn on **Billed By Anthropic**, the owner creates an Admin API key in the Anthropic Console (Settings, Admin Keys) and adds it on Render as **ANTHROPIC_ADMIN_KEY**. Never paste the key anywhere else. The bill counts the whole Anthropic account, unless **ANTHROPIC_WORKSPACE_ID** is set on Render; then only that workspace is counted.
- Leave **ANTHROPIC_WORKSPACE_ID** off unless Anthropic asks for it. Every AI request carries it, so a wrong value stops all AI reading and the estimating chat ("Workspace ... not found"). If it is set, it must be the ID of the workspace the **ANTHROPIC_API_KEY** was made in: it starts with wrkspc_ and is shown in the Anthropic Console under Settings, Workspaces.

### AI Usage And Spending (AI, Owner Only)

Calls, tokens and dollars by person, by task, by person and task, by day, by month, and the latest calls with the model used. Pick 7 days, 30 days, 90 days or 1 year at the top. **This Month So Far** is the running total for the month, updated with every call.

- Each call is priced from Anthropic's list prices when it finishes. Plan pages the AI already has in its short-term memory (the cache) are counted at the lower cache price. **Prices Used** at the bottom lists them.
- A call to a model with no price on file is counted in calls and tokens but not in dollars, and the page says how many.

## Rules And Why

- Lists can be changed by the Super Admin, Sub Admins, Exec Assistants and anyone given the Admin Lists area. Why: the office keeps these records up to date.
- Archive a record once it has history instead of deleting it. A record in use cannot be deleted. Why: projects, costs and payments still point to it.
- Two records in one list cannot share a name. Why: people pick from these lists by name.
- Only the owner sees and sets pay type and rate. Why: pay is private.
- A subcontractor is verified only with a W-9 and a certificate of insurance that has not expired, or a workers comp exemption. An unverified one cannot be paid. Why: the company must not pay uninsured labor.
- Only the owner can verify a subcontractor by hand. Why: paying without full papers is the owner's risk to take.
- An employee is ready for the 1099 only with a W-9 and a verified address that matches it. When the W-9 name differs, the 1099 uses the W-9 name. Why: the forms must match what the IRS has.
- The W-9 of an employee stays private in the platform. Why: it holds a tax number.
- A deactivated employee drops off the time clock sign-in list. Why: only current crew should be able to clock in.
- Every new employee gets an automatic PIN: the last 4 digits of their phone, or 0000. It follows the phone number until a PIN is chosen. Why: the crew can clock in from day one.
- Only the owner manages users. There is one Super Admin, who cannot be demoted or deactivated. Why: someone must always hold full access.
- Deactivating a person or changing their password signs them out everywhere. Why: a lost or shared session stops at once.
- An area given by hand lets a person work there like an office assistant (or an estimator, for Estimating). It never lets them approve payments or change owner settings. Why: those stay with the owner and Sub Admins.
- An area switched off for a person closes everything inside it, not only its tab: Time & Pay, the time clock rules, e-signatures and **Choose From SharePoint** go with Job Costing; **1099 Information** goes with Compliance; the bid calendar link, the list of known GCs and estimate previews go with Estimating; package tracking closes when neither Job Costing nor Costs is left on; and that area's reports are no longer offered. Why: switching an area off must close every screen in it. Until now those screens still answered.
- An Employee ID or another private document can be renamed, filed under another type or deleted only by the owner and Sub Admins. Why: people who cannot open a private file must not be able to change what it is filed as, and so open it.
- A connection (the Gmail bid feed, QuickBooks, DocuSign) is finished by the same person who started it, signed in as themselves. Why: a sign-in link made for one connection cannot be used to make another.
- **Clear Test Data** for QuickBooks is switched off for good once the real company has been connected. Test rows left over after that are removed with **Remove Leftover Test Rows**, which takes only rows read before the real company was first connected. Why: after a disconnect, real invoices and costs look the same as test ones, and clearing them would lose their project matches and trade splits.
- Past bills and 2026 jobs are never added twice. Payments for those bills waiting on QuickBooks Costs are set aside, and you are told to remove any already in Job Costing. Why: the same cost must not count twice.
- Changing the overtime rules or a rate does not change labor cost already on projects until **Recalculate Past Labor** is clicked. Lunch and rounding apply only to days clocked out after the change. Why: past job costs should not move by surprise.
- Each text alert goes once a day per person, only to people with a phone number. Anyone can reply STOP. Why: texts must be wanted and few.
- There is no monthly limit on AI use; the owner watches the spending on **Monthly AI Bill** and **AI Usage And Spending** instead. Why: the owner asked for no limit, so AI work is never stopped part way.
- Each AI call keeps the dollar amount worked out when it was made, from Anthropic's list prices. A later price change does not change past calls. Why: the spending should be known as it happens and stay the same afterwards.
- Anthropic's billed amount is the real number. The platform figure is shown next to it so a gap is easy to see. Why: Anthropic can apply discounts or change a figure later.
- Connections is shown only to the Super Admin and Sub Admins. Why: these are company-wide settings.
- Only the owner chooses the estimating sheet version, the Claude model and effort, the estimating instructions and the two templates, all in Admin, AI Estimating. Sub Admins see them read only; the **Estimate With AI** page only shows what is in use. Why: one person sets what every estimate is priced and written from, in one place.
- When a version of the estimating sheet is chosen, only that file is read; the other files in the folder are ignored until one of them is chosen. If the chosen file is removed, every file is read again and everyone is told. Why: a new version can be put in the folder ahead of time, and an old copy left there can never change a price.
- Change orders are made on the change order template. Until the owner loads one, the byOther change order template is used, not the proposal template. Why: a change order has its own document (the contract sums and the signatures), and the byOther template is built in.
- A change order shows the original contract, the change orders approved before it, its own amount and the revised contract. Why: the GC signs for the new contract amount, so it must be on the page.
- A template must have the table row with **[TRADE]**, its bullet lines and **$[Amount]** (or be the older proposal template). Why: that row is where each trade and its price go; without it the document cannot be made.
