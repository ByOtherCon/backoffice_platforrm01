# Admin

Admin holds the lists every other tab picks from, the company settings, the outside connections, what the estimating AI uses, what the AI costs, and these help pages. The Super Admin and Sub Admins see it, and so does anyone with the Admin Lists area (Exec Assistants have it by default).

## How It Works

Admin has six groups. Click a name under the **Admin** heading to switch.

- **Lists**: vendors, subcontractors, employees, trades and GCs.
- **Company**: people and access, password resets (owner only), deleted projects, time clock rules, lead clean-up rules, company overhead and login time.
- **Connections**: Google sign-in, the Gmail bid feed, SharePoint, QuickBooks, DocuSign and text messages. Only the Super Admin and Sub Admins see this group.
- **AI Estimating**: the one place to choose what Estimate With AI uses: the estimating sheet version, the Claude model and effort, the estimating instructions, the proposal template and the change order template. Only the Super Admin and Sub Admins see this group, and only the owner changes it.
- **AI**: what the AI costs, as it is used and as Anthropic bills it, and who has used how much.
- **Help**: a page for each tab on how it works and how to fill it out, then the monthly release notes (what changed and why).

Each section folds away under its own title. Click the title to open or close it. **Open All** and **Close All** do every section at once, and the **Find a section…** box hides the ones whose title does not match what you type. This browser remembers which sections you left open.

### Who Sees What

- **Lists**: everyone who can open Admin. Only the owner sees an employee's pay type and rate.
- **Company**: the owner sees every card. Sub Admins see **Time Clock Rules**, **Lead Clean-Up Rules**, **Company Overhead** and **Login Time**. Everyone else sees **Time Clock Rules**, read only.
- **Connections**: the owner sees every card. Sub Admins see **Bid Invitations From Gmail** only.
- **AI Estimating**: the owner and Sub Admins see every card. Only the owner changes them; Sub Admins see what is in use. **Minimum Ticket And Trip Charge** is typed by the owner only. **Production Rates From Finished Jobs** is worked out by the platform; only the owner leaves a job out of it.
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
- **Statement day (day of the month it closes)**: optional, 1 to 31. Fill it in for a vendor that sends a monthly statement. Two days after that day, the Exec Assistants and the Sub Admins who have Compliance (or the owner, when there are none) get an alert to upload the statement, repeated each week until it is in.
- **Website**: optional. Type it like www.example.com.
- **Email**, **Phone** and **Address (Optional)**: optional.

A vendor typed in on a receipt or vendor invoice without saving it to the list is a one-time vendor, kept off the vendor choices. Tick **Show … one-time vendors** to see them, and click **Save As Vendor** to add one to the list.

### Employees (1099 Crew, Time Clock)

The crew who use the time clock. They are paid as 1099 workers.

- **Name**: required. Up to 200 characters.
- **Position**: optional. Skilled Labor, Carpenter, Carpenter Helper, Foreman or Supervisor. A Supervisor does not pick trades on the time clock; their hours go to the whole job.
- **Pay Type**: owner only. hourly or daily.
- **Rate ($/Hr Or $/Day)**: owner only. The rate per hour, or per day for daily pay.
- **Phone** and **Email**: optional. The phone is used for the starter PIN (its last 4 digits) and for text messages. With no phone number and no starter PIN, the employee is not on the Time Clock list.
- **Address (Optional)**: the address for the 1099. It must match the W-9.
- **W-9 File**: their W-9 (PDF or picture). It is kept private in the platform, not copied to SharePoint, and only the owner and Sub Admins can open it.
- **Starter PIN (Optional)**: only when adding. Leave it empty to use the last 4 digits of the phone. Or type 4 to 8 digits: not one digit repeated (such as 0000) and not digits in a row (such as 1234). A refused starter PIN is caught before the employee is saved.

The **1099 Info** column shows **Ready** or **Not Ready** with what is missing. If the address could not be matched to the W-9 automatically, compare them yourself and click **The W-9 Shows This Address**.

#### Time Clock PINs

Any PIN the office or the platform gives is a starter PIN. The employee signs in with it once, and the Time Clock asks them to choose their own PIN, which the office never sees. The button on each employee's row shows where they stand:

- **PIN: Starter**: they have a starter PIN and have not chosen their own yet.
- **PIN: Starter 0000**: they are still on an old easy PIN from before starter PINs: 0000 (no phone number on file) or digits such as 1111 from a phone number. It works one more time, only to choose their own PIN. Type a starter PIN so that nobody else can use the old one first.
- **Reset PIN**: they have their own PIN.
- **PIN: None**: no PIN, so their name is not on the Time Clock list. Add their phone number or type a starter PIN.

To give a starter PIN, or when an employee forgot their PIN:

1. Click the PIN button on the employee's row. The window **Time Clock PIN For** the employee opens.
2. Type 4 to 8 digits in **Starter PIN** and click **Save Starter PIN**, or click **Use The Last 4 Of The Phone**.
3. Tell the employee the starter PIN. They sign in with it on the Time Clock and choose their own.

A starter PIN cannot be one digit repeated or digits in a row. **Use The Last 4 Of The Phone** needs a phone number whose last 4 digits are not such a PIN; otherwise type a starter PIN. Saving a starter PIN also clears a lockout and signs the employee out of the Time Clock on every phone. An ordinary **Edit** save never removes a PIN and signs nobody out; for an employee still on the phone's last 4 digits, a changed phone number changes the starter PIN with it.

### Users & Access (Company, Owner Only)

Everyone who signs in to the office platform. The table shows **Email**, **Name**, **Title**, **Access**, **Areas** and **Active**.

1. Click **+ Add User**, or **Edit** on a person.
2. Fill in the form and click **Add User** (or **Save**).

- **Company Email**: required. Their company email. It cannot be changed later.
- **Name**, **Title** and **Phone**: optional. The phone is used in follow-up emails and for text messages.
- **Time Clock (Link To An Employee)**: link the login to an active employee to give them a **Time Clock** tab. One login per employee.
- **Access Level**: Sub Admin, Exec Assistant, Estimator or Project Manager.
- **Password** (**New Password** when editing): at least 10 characters. When the company signs in with Google it is only for someone who cannot sign in with Google: leave it blank on **+ Add User** and Google is their only way in; leave it blank on **Edit** to keep the current one.
- **New Password** and **Type It Again** (on your own row, the owner account): type the same new password in both. Leave both blank to keep the current one.
- **Where This Person Can Work**: tick **Choose by hand** to pick the areas yourself. Otherwise the access level decides.
- **What Shows On Their Dashboard**: tick **Choose the cards by hand** to pick their dashboard cards. Otherwise they get every card their access allows.

**Deactivate** stops a person signing in; **Activate** lets them back.

A person you add, switch back on with **Activate**, or give an email address during the day gets their first daily alert email the next business day, not one of their own that afternoon. Why: the daily alert email is one email in the morning.

#### When Someone Forgot Their Password

The platform does not email password reset links. You set the new password.

1. Click **Edit** on the person.
2. Type a password in **New Password** and click **Save**.
3. Tell the person the new password yourself, in person or by phone.

Saving signs that person out on every device, lifts a lock from too many wrong tries, and shows them the alert **Your password was set by the owner**.

#### Your Own Password

1. Click **Edit** on your own row (marked **Owner**).
2. Type the new password in **New Password** and again in **Type It Again**, then click **Save**.

You stay signed in on the device you are using. Your other devices are signed out. Do this even if you sign in with Google, and keep the password somewhere safe: it is your way in if Google sign-in is ever down.

#### If The Owner Is Locked Out

Use this only when you cannot sign in with Google and have forgotten your password.

1. In the hosting account (Render), open the platform's settings and add **OWNER_NEW_PASSWORD** with a new password of 10 or more characters. Save, and let the platform restart.
2. Open the platform address with **/?password** at the end and sign in with your login email and that password.
3. Go back to the hosting account and delete **OWNER_NEW_PASSWORD**.
4. In **Users & Access**, set a new password on your own row.

Each value works once. Every device signed in as the owner is signed out, and you find a security alert after signing in.

### Password Resets (Company, Owner Only)

A record of every password reset link that was ever asked for by email, newest first. You cannot change it.

- **Login**: the login the link was for.
- **Asked**: when the link was asked for.
- **Used**: when the link was used to set a password, or **Not Used**.

Reset links are switched off, so the list no longer grows. A used reset that the person did not make is a warning sign: set a new password for that login in **Users & Access**, which also signs out anyone still using it.

### Deleted Projects (Company, Owner Only)

Projects deleted from the platform, with who deleted them and when. Their files are still in SharePoint.

1. Find the project.
2. Click **Restore** and confirm. It comes back as inactive.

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

The day before any of these rules closes a lead that someone has taken up (Reviewing, Accepted or Started), the estimator on the lead and the owner get the alert **Lead Closes Tomorrow**. It is listed in their daily alert email. A lead that is still New raises no alert: it closes without a word to anyone. The alert follows the numbers saved here; a rule that is switched off sends none.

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

Lets people sign in with their company Google account instead of a password. Click **Copy** next to the redirect address and add it in the Google Cloud console, as the card explains. Each person still needs an active login in **Users & Access**. Only company Google accounts are accepted. A person who cannot sign in with Google uses a password that the owner sets in **Users & Access**.

### Bid Invitations From Gmail (Connections)

Reads bid invitations from the company Gmail into Estimating. The same mailbox sends the daily alert email (one email per person each business morning, with all of that person's alerts) and the injury report email. It no longer sends password reset emails. Only the owner can **Connect Gmail**, **Disconnect** or **Look Back 30 Days**. Sub Admins can use the rest.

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

### Minimum Ticket And Trip Charge (AI Estimating, Owner Changes It)

One amount for each trade, used two ways on a change order made from an extra work ticket. As the **Trip Charge**, it is added on top of labor and materials when we return to a job for an add-on ticket or to fix something that is not our fault or not part of our scope. As the **Minimum Ticket**, it is the least any ticket in that trade starts at. The owner types it; Sub Admins see it. Nobody else sees it, and the crew never does.

The platform comes with no amount. Until you type one, no trade has a trip charge or a minimum.

1. Open Admin, **AI Estimating**, **Minimum Ticket And Trip Charge**. Every trade on the **Trades** list is shown.
2. Type the dollar amount beside each trade that has one: **Demolition**, **Framing & Drywall** and **Painting**. If Framing and Drywall are two trades on your list, type it on both.
3. Leave a trade empty for no trip charge and no minimum. Typing 0 is the same as empty.
4. Click **Save Minimums**. The card shows when it was last changed and by whom.

- **Minimum Ticket / Trip Charge ($)** — 0 or more, with at most two decimals, and not above $100,000.
- An archived trade stays on the card only while it holds an amount. Clear the amount and it leaves the card.

What it does on **Create Change Order** from an extra work ticket:

- **Trip Charge**: when the ticket says **Return Trip To The Job**, **Add Trip Charge** starts ticked and the amount is added as its own line on top of labor and materials. The office can untick it, or tick it on another ticket.
- **Minimum Ticket**: when labor, materials and the trip charge together come to less than the amount, **Revenue Change** starts at the amount. When they come to more, the total stands.
- On a return trip the trip charge already meets the minimum, so the amount is never counted twice.
- A ticket with several trades uses the highest amount among them, once.
- A trade the estimating sheet does not price by the hour (Framing & Drywall and Painting today) starts at a starting figure: materials and the trip charge, raised to the minimum. The office prices the hours.
- A trade with no amount has no trip charge and no minimum. The form says so and points here.

The office can always change the price on the form. The full steps are on the **Projects** help page, under **The Trip Charge And The Minimum Ticket**.

A change takes effect on the next ticket opened. A change order already created keeps the price it was created at.

### Production Rates From Finished Jobs (AI Estimating)

The real hours of our own crew per unit installed, from closed projects. Nothing is typed here. The numbers come from the Time Clock hours costed to a trade and the **Quantity Installed** typed when the project was closed (project, **Labor** tab, **Quantities Installed**). The card shows hours and quantities only, no pay and no dollars. The owner and Sub Admins see it.

- **Trade** and **Unit** — one line for each trade and unit. The same trade measured in two units is two lines.
- **Real Average** — all the hours divided by all the quantity of the jobs counted, so a big job counts for more than a small one. Units per hour is shown under it. Hours per unit are shown to four significant digits, so a very small rate is not rounded away.
- **Jobs** — how many closed projects are in the average, and how many were left out.
- **Range (Best To Worst Job)** — the fewest and the most hours per unit on one job, with the project names.
- **Estimating Rate** — the estimating rate the platform holds in the same unit. Today it reads **No Estimating Rate In This Unit** on every line: the estimating sheet and the Price Calculator give labor as a price per unit or as crew-days, not as hours per unit.
- **Told To The AI** — **Yes** once the line has at least 3 finished jobs. Below that it reads **Not Yet**.
- **Show Jobs** — every closed project behind the line, with its quantity, hours and hours per unit. The owner can click **Leave Out** (it asks for a **Reason**) or **Put Back** here. The job's data stays on the project.

Estimate With AI is given the rates marked **Yes** as a check. For each of those trades it works out the labor hours per unit in its own estimate. When they are more than 15% away from the real rate, it adds a flagged item to the preview with both numbers. It never changes the estimating sheet in SharePoint and never changes a price because of a real rate. The estimator decides. A conversation that is already open is told once when the rates change, the same way as for the instructions. Trade names are given to the AI as plain labels on one line.

### AI Reading (AI)

Shows whether AI reading is connected, the tokens used this month and the documents read. There is no monthly limit on AI use.

### Monthly AI Bill (AI, Owner Only)

One month at a time: the platform's own count of every AI call, checked against Anthropic's reports. It answers two questions: was every load of the plans counted, and do the dollars agree.

1. Pick the month at the top right. This month is shown first. Every month since the first recorded AI call is in the list.
2. **Platform Figure** is the total of every AI call that month, priced at Anthropic's list prices the moment each call finished.
3. **Anthropic At List Price** is Anthropic's own total at list prices, with the time it is current through. **Billed By Anthropic** is what Anthropic charges after any discount, and says how much the discount is.
4. **Difference** is **Anthropic At List Price** less the **Platform Figure**, over the days Anthropic has reported in full. Zero means every dollar is accounted for. While some days are not in yet, the tile is named **Difference (Days That Are In)** and the small line under it shows the two amounts it compared, because the tiles beside it cover the whole month. When no day is in yet it shows a dash.
5. **Compared With** says what Anthropic's side covers: **This Platform's Workspace Only**, or **Your Whole Anthropic Account (anything else using the account is included)**.
6. The first table shows each day: **Platform Figure**, **Anthropic At List Price**, **Billed By Anthropic**, **Difference** and **Result**. The last line is the **Month Total**.
7. **Check Against Anthropic: Tokens By Day And Model** shows each day and model with five kinds of token. In each cell the platform's count is on top, Anthropic's is under it, and a third line shows the difference when they are not the same.

#### The Five Kinds Of Token

Every time the AI loads the plans, the tokens fall into one of the first four kinds. Together with the answer, these are everything Anthropic charges for.

- **Plain Input**: sent in full and read at the normal input price.
- **Saved To Memory 5 Minutes**: sent in full and kept in the AI service's memory for five minutes.
- **Saved To Memory 1 Hour**: sent in full and kept in memory for one hour. Estimate With AI uses this one.
- **Read From Memory**: not sent again, read from memory at a small part of the input price.
- **Output**: what the AI wrote, its working included.

#### What Result Says

- **Matches**: every kind of token is the same on both sides. A few cents either way in the dollars is rounding.
- **Not In Yet**: Anthropic has not reported the whole day yet. The day is left out of the **Difference** and of the **Month Total**. Where Anthropic has sent nothing at all for such a line, no Anthropic figure is shown under the platform's count.
- **Difference**: the line names each kind that differs, by how much, and the most likely reason.

The reasons the platform can give:

- Anthropic's figures are not in yet for this day: its data runs up to a day behind.
- Other use of the same Anthropic account that is not this platform.
- An answer that was cut short: its output was estimated.
- A model with no price on file: its calls count as $0 in the platform figure.
- Rounding.
- None of the usual reasons fits. Ask for this day to be looked at.

#### Good To Know

- Days and months are in UTC, the way Anthropic bills. A call made in the evening Eastern time can fall on the next day.
- Anthropic's figures arrive 4 to 24 hours after the calls and can still change later. Today and often yesterday show **Not In Yet**.
- Anthropic's reports start on January 1, 2026 and reach back 365 days. For an older month the card says so and shows only the platform's figures.
- A line under the tiles shows Anthropic's list price by model and by API key. The platform uses one key. Any other key, or **No API Key (Console And Sign-Ins)**, is other use of the account.
- When calls in the month had no price on file, a yellow note says how many. They count as $0 in the **Platform Figure**. Once a price for that model is added to the platform, those calls are priced from their stored tokens the next time the platform starts. A call that already has a dollar amount is never priced again.
- An answer that was cut short (a dropped connection, a restart) is still counted. The tokens sent and saved to memory are exact. The output is estimated from the text that arrived, never above the most the answer was allowed to write, and the call's line under **Latest Calls** ends with **(cut short, output estimated)**. A call that was still being written when the platform restarted ends with **(not finished, output not counted)**.
- Credits and auto-reload charges are not part of Anthropic's report. They are in the Anthropic Console under Billing.
- If Anthropic refuses the request, the card shows what Anthropic said. Only a refused key (error 401 or 403) means the Admin API key needs checking.
- To turn the check on, the owner creates an Admin API key in the Anthropic Console (Settings, Admin Keys) and adds it on Render as **ANTHROPIC_ADMIN_KEY**. Never paste the key anywhere else.
- To compare this platform only, set **ANTHROPIC_WORKSPACE_ID** on Render to the ID of the workspace the platform's API key was made in. It starts with wrkspc_ and is shown in the Anthropic Console under Settings, Workspaces. Without it the whole Anthropic account is compared. The setting only filters Anthropic's reports. It is never sent with a call to the AI, so a wrong value cannot stop AI reading or the estimating chat. Anthropic answers a workspace ID it does not know with empty reports, not with an error. When that happens the card says **Anthropic reports nothing for the workspace in ANTHROPIC_WORKSPACE_ID** and compares nothing, so a wrong ID is not shown as a month of differences. Correct the ID on Render.
- A workspace ID is short and starts with wrkspc_. It is not an API key: a value that starts with sk-ant is a key and must never go in this setting. If the setting holds something that is not a workspace ID, the card says so and Anthropic is not asked. Spaces and quote marks pasted by mistake are ignored.
- The platform's API key must be one made for a single workspace. Anthropic refuses AI calls from a key made for the whole organization unless each call names a workspace, and the platform does not name one. If that happens, AI reading and the estimating chat say the key is made for the whole organization. Replace **ANTHROPIC_API_KEY** on Render with a key made for one workspace (Anthropic Console, API Keys, Create Key, Scope).
- A newer version of a model is not priced at an older version's price. Until its own price is added to the platform, its calls show under the yellow no-price note.
- A document read is recorded under the model name Anthropic says it ran, so the line carries the same name as Anthropic's report.
- If Anthropic's report fails, the card keeps that answer for one minute (two minutes when Anthropic asks for fewer requests) before it asks again. Changing the month or the days in that time shows the same message.

### AI Usage And Spending (AI, Owner Only)

Calls, tokens and dollars by person, by task, by person and task, by day, by month, and the latest calls with the model used. Pick 7 days, 30 days, 90 days or 1 year at the top. **This Month So Far** is the running total for the month, updated with every call. **By Month (UTC)** lists every month since the first recorded call.

- Days and months are in UTC, the way Anthropic bills. A call made in the evening Eastern time can fall on the next day. **Latest Calls** shows the clock time in Eastern.

- Each call is priced from Anthropic's list prices when it finishes. Plan pages and conversation the AI reads from its memory are counted at the lower **Read From Memory** price. What Estimate With AI saves to memory is kept one hour and counted at the **Saved To Memory (1 Hour)** price, which is twice the input price; **Saved To Memory (5 Minutes)** is one and a quarter times the input price and applies to calls made before Dec 31, 2026. **Prices Used** at the bottom lists them.
- A call to a model with no price on file is counted in calls and tokens but not in dollars, and the page says how many.

#### Memory Figures

Estimate With AI keeps the plans, the instructions and the conversation in the AI service's memory for one hour after each message. The **By Person** and **By Day** tables show four figures for it, and **Memory Saved** is also at the top with the number of cold starts.

- **Read From Memory**: tokens the AI read from its memory instead of reading them again. These cost a small part of the input price.
- **Saved To Memory**: tokens the AI put in its memory. These cost more than plain input, once.
- **Cold Starts**: how many times the plans had to be read and paid for again in a conversation that was already going. A call is counted when it is for a message after the first in its estimating conversation and it saved more to memory than it read from memory. A message counts as after the first once the conversation has a finished answer. A few cold starts are normal (a break longer than an hour, newly added plans, or a change of model in Admin). A re-read is missed only when the instructions still in memory are larger than the plan set. Many in one day mean estimators are coming back to conversations after the hour is over.
- **Memory Saved**: what the tokens read from memory would have cost at the input price, less what they did cost at the **Read From Memory** price. It does not take off the extra cost of saving to memory.

- Cold starts are counted from Dec 31, 2026. Earlier calls did not record whether a message was the first of its conversation, so earlier days show none.
- The first message of a conversation is never a cold start: the plans have to be read once.
- Only the estimating chat uses memory. People who do not use it show zero.

## Rules And Why

- Lists can be changed by the Super Admin, Sub Admins, Exec Assistants and anyone given the Admin Lists area. Why: the office keeps these records up to date.
- Archive a record once it has history instead of deleting it. A record in use cannot be deleted. Why: projects, costs and payments still point to it.
- Two records in one list cannot share a name. Why: people pick from these lists by name.
- Only the owner sees and sets pay type and rate. Why: pay is private.
- Only the owner sets the **Minimum Ticket / Trip Charge**, and the platform comes with none. Why: it is a company price; prices belong to the owner and are not built into the platform.
- The one amount is added as a trip charge on a return trip and is the least any ticket in that trade starts at; the two never stack. Why: the owner set one amount for both, and a ticket that already carries the trip charge has met the minimum.
- A subcontractor is verified only with a W-9 and a certificate of insurance that has not expired, or a workers comp exemption. An unverified one cannot be paid. Why: the company must not pay uninsured labor.
- Only the owner can verify a subcontractor by hand. Why: paying without full papers is the owner's risk to take.
- An employee is ready for the 1099 only with a W-9 and a verified address that matches it. When the W-9 name differs, the 1099 uses the W-9 name. Why: the forms must match what the IRS has.
- The W-9 of an employee stays private in the platform. Why: it holds a tax number.
- A deactivated employee drops off the time clock sign-in list. Why: only current crew should be able to clock in.
- Every new employee with a phone number on file gets a starter PIN: the last 4 digits of their phone. It follows the phone number until the employee chooses their own PIN. Why: the crew can clock in from day one. Before Dec 31, 2026 an employee with no phone number got 0000; now they get no PIN and are not on the Time Clock list until the office adds a phone number or types a starter PIN. Why: anyone could sign in with 0000.
- A PIN the office or the platform gives is only a starter PIN: the employee must choose their own at the next sign-in, and the office never sees it. Why: the last 4 digits of a phone and a PIN said out loud are known to other people, so they must not stay a way into someone's hours and pay.
- Starter PINs and chosen PINs cannot be one digit repeated or digits in a row; a chosen PIN also cannot be the end of the employee's phone number or the starter PIN just used. Why: those are the first PINs anyone would guess.
- Resetting a PIN signs that employee out of the Time Clock on every phone. Why: a reset is for a forgotten PIN, a lost phone or a name someone else used.
- PINs the office typed before Dec 31, 2026 keep working and those employees are not asked to choose. Why: they were given on purpose, and nobody should be stopped in the middle of a work day.
- Only the owner manages users. There is one Super Admin, who cannot be demoted or deactivated. Why: someone must always hold full access.
- Deactivating a person or changing their password signs them out everywhere. Why: a lost or shared session stops at once. The owner changing their own password stays signed in on the device in use only. Why: signing the owner out on a mistyped password could lock the owner out.
- The platform does not email password reset links, and old links are refused. Only the owner sets a new password for someone. Why: the links went out through the shared estimating mailbox, so anyone who could read that mailbox could take over any login, the owner's included.
- The owner setting a password for someone lifts a too-many-wrong-tries lock and raises an alert for that person, in the platform only. Why: the person can sign in at once, and a password change nobody expected is seen. An emailed notice would again sit in the shared mailbox.
- On the owner's own row the new password is typed twice. Why: one mistyped hidden box would leave the owner with a password nobody knows.
- With Google sign-in on, a new person gets no password unless the owner types one. Why: they sign in with Google; a typed one is for a person whose email is not a company Google account, who could otherwise never sign in.
- The record in **Password Resets** is never deleted and only the owner sees it. Why: it is the only lasting record of who had a reset and when it was used.
- The owner's last way back in is the setting OWNER_NEW_PASSWORD in the hosting account. Each value works once, and it is deleted after use. Why: without emailed links, a locked-out owner needs a way in that only the person holding the hosting account has; working once means a forgotten setting cannot sign the owner out again or undo a password chosen later.
- An area given by hand lets a person work there like an office assistant (or an estimator, for Estimating). It never lets them approve payments or change owner settings. Why: approving payments stays with the owner, and the other settings with the owner and Sub Admins.
- An area switched off for a person closes everything inside it, not only its tab: Time & Pay, the time clock rules, e-signatures and **Choose From SharePoint** go with Job Costing; **1099 Information** goes with Compliance; the bid calendar link, the list of known GCs and estimate previews go with Estimating; package tracking closes when neither Job Costing nor Costs is left on; and that area's reports are no longer offered. Why: switching an area off must close every screen in it. Until now those screens still answered.
- An Employee ID or another private document can be renamed, filed under another type or deleted only by the owner and Sub Admins. Why: people who cannot open a private file must not be able to change what it is filed as, and so open it.
- A connection (the Gmail bid feed, QuickBooks, DocuSign) is finished by the same person who started it, signed in as themselves. Why: a sign-in link made for one connection cannot be used to make another.
- **Clear Test Data** for QuickBooks is switched off for good once the real company has been connected. Test rows left over after that are removed with **Remove Leftover Test Rows**, which takes only rows read before the real company was first connected. Why: after a disconnect, real invoices and costs look the same as test ones, and clearing them would lose their project matches and trade splits.
- **Clear Test Data** and **Remove Leftover Test Rows** keep an invoice that a pay application made. They only take off its match to the test QuickBooks invoice and the QuickBooks payments on it. Why: the invoice came from the pay application, which stays submitted and counts it as billed.
- Changing the overtime rules or a rate does not change labor cost already on projects until **Recalculate Past Labor** is clicked. Lunch and rounding apply only to days clocked out after the change. Why: past job costs should not move by surprise.
- Each text alert goes once a day per person, only to people with a phone number. Anyone can reply STOP. Why: texts must be wanted and few.
- There is no monthly limit on AI use; the owner watches the spending on **Monthly AI Bill** and **AI Usage And Spending** instead. Why: the owner asked for no limit, so AI work is never stopped part way.
- Each AI call keeps the dollar amount worked out when it was made, from Anthropic's list prices. A later price change does not change past calls. Why: the spending should be known as it happens and stay the same afterwards.
- Anthropic's billed amount is the real number. The platform figure is shown next to it so a gap is easy to see. Why: Anthropic can apply discounts or change a figure later.
- The **Difference** on **Monthly AI Bill** compares the platform figure with Anthropic's amount at list prices, not with the billed amount. Why: the platform prices every call at list price, so a discount would look like missing calls.
- Every day and month on the AI pages is cut in UTC. Why: Anthropic bills in UTC, and the platform's figures can only be checked against Anthropic's when both cover the same hours.
- A day Anthropic has not reported in full is marked **Not In Yet** and left out of the **Difference**. Why: Anthropic's figures run up to a day behind, and comparing a full day with half a day would show a gap that is not real.
- Every AI call that Anthropic charges for has a row, also when the answer was cut short, a second try failed or the platform restarted. An estimated output is always marked as estimated. Why: the platform's figures must match Anthropic's, and a guess must never pass for a count.
- **ANTHROPIC_WORKSPACE_ID** only filters Anthropic's reports and is never sent with a call to the AI. Why: sent with every call, a wrong value stopped all AI reading and the estimating chat.
- A call stored with no price is priced once a price for its model is on file; a call that has a dollar amount is never priced again. Why: past spending must not change, and a call must not stay at $0 for good.
- Connections is shown only to the Super Admin and Sub Admins. Why: these are company-wide settings.
- Only the owner chooses the estimating sheet version, the Claude model and effort, the estimating instructions and the two templates, all in Admin, AI Estimating. Sub Admins see them read only; the **Estimate With AI** page only shows what is in use. Why: one person sets what every estimate is priced and written from, in one place.
- The company's real rate for a trade and unit is all the hours divided by all the quantity of the closed jobs counted, not the plain average of the jobs' rates. Why: a small job with an odd rate should not weigh as much as a large one.
- Estimate With AI is told a real rate only when at least 3 finished jobs are behind it, and uses it only as a check: it flags a trade whose estimated labor hours per unit are more than 15% away, with both numbers. Why: one or two jobs are not a rate, and a price comes from the estimating sheet, which only the owner changes.
- The real rates hold hours and quantities only, never pay rates or dollars. Why: they are read by estimators and sent to the AI, and pay is for the owner.
- When a version of the estimating sheet is chosen, only that file is read; the other files in the folder are ignored until one of them is chosen. If the chosen file is removed, every file is read again and everyone is told. Why: a new version can be put in the folder ahead of time, and an old copy left there can never change a price.
- Change orders are made on the change order template. Until the owner loads one, the byOther change order template is used, not the proposal template. Why: a change order has its own document (the contract sums and the signatures), and the byOther template is built in.
- A change order shows the original contract, the change orders approved before it, its own amount and the revised contract. Why: the GC signs for the new contract amount, so it must be on the page.
- A template must have the table row with **[TRADE]**, its bullet lines and **$[Amount]** (or be the older proposal template). Why: that row is where each trade and its price go; without it the document cannot be made.
