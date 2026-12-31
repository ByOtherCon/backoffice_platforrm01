# Reports

The Reports tab lets you report on any kind of record in the system: pick a source, choose what to show, filter, group and total, then export it for Excel. The Super Admin, Sub Admins, Exec Assistants, Estimators and Project Managers see it. Each role sees only the sources that fit its work.

## How It Works

A report always starts from one **source**, such as Projects or Payments received. Each source has its own columns. The numbers are worked out fresh each time you run the report, with the same costing rules as the rest of the platform.

You can run a report in two ways.

- **A list**: one line per record, with the columns you pick.
- **Grouped**: one line per value of a column (for example per GC or per trade), with a count of rows and the totals you pick.

Top right are two lists.

- **Quick reports…**: ready-made reports. Pick one and its settings are filled in. Then click **Run Report**.
- **My saved reports**: the reports you saved. Only you see them.

Some other pages have a button that opens Reports with a source already chosen, such as the detailed reports on Vendor Balances.

### Sources And Who Sees Them

The **Report On** list groups the sources. You see only the ones your role is allowed.

### Projects & Costing

For office staff and Project Managers. A Project Manager sees only the projects they are on.

- **Projects**: contract, billed, received, retainage, owed, costs, projected profit and margin for each project.
- **Project trades (profit by trade)**: the same, one line per trade on each project, with hours and vendor cost to finish.
- **Change orders**: each change order with its trade, status, approved date and revenue change.

### Billing & Receivables

For office staff.

- **Invoices to GCs**: each invoice with work billed, retainage, collected, outstanding, collectable now and aging. **Due** and **Aging** use the same due date as Compliance, **Money Owed To Us**: the invoice's own, else the project's **Payment Terms (Days)**, else 30 days.
- **Payments received**: each payment and retainage release.

### Subcontractors & Vendors

For office staff.

- **Subcontractor contracts**: subcontract, billed, paid, balance owed, final-payment hold and left to bill.
- **Subcontractor bills and payments**: each bill with paid and balance.
- **Vendor invoices and receipts (every line)**: every line, with project, trade or company overhead, and paid share.
- **Subcontractor payment approvals**: each request, who asked, who decided and when it was paid.
- **Subcontractors: W-9 and insurance status**: compliance, whether they can be paid, and what is missing.
- **Vendors (materials, lodging, equipment, purchases)**: type, credit limit and contact details.
- **Vendor balances by project**: for each vendor and project (or General, or Personal), the credit limit and what was billed, paid and is still owed.
- **Vendor payments**: every payment entered with **Record Payment** on Vendor Balances: date, amount, how it was paid, check or reference number, how much was applied to bills and which bills, and how much is not yet applied.
- **Vendor statement lines (reconciling)**: every line of every uploaded statement, with its result (Matched, Added, Explained or Not matched), the bill and project it went to, and the explanation.

### People & Time

- **Labor by employee, project and trade**: hours and cost. For office staff and Project Managers.
- **Time clock entries**: each clock-in with times, lunch, late and injury marks. For office staff and Project Managers.
- **Daily hours by employee, site and trade (for Excel)**: one line per employee, day, site and trade, with the Monday of the week. For office staff and Project Managers.
- **Employees**: position, pay type, rate and whether a clock PIN is set. Super Admin only.
- **Login time by user and day**: first sign-in, activity and active hours. Super Admin and Sub Admin only.

### Compliance & Records

- **1099 payees by year (crew and subcontractors)**: W-9 name and address, amount paid, and what is missing for the 1099. For office staff.
- **Notices to Owner**: status, deadline, days left and how each was sent. For office staff.
- **Documents on file**: type, project, expiry and who added it. For office staff. Employee ID documents and restricted documents are left out.
- **To-dos**: every to-do, who it is assigned to, dates and what it is attached to. For everyone who has Reports.

### Estimating

For office staff and Estimators.

- **Opportunities, proposals and results**: each lead with status, result, priced total and last submitted price.
- **Proposal prices by trade**: the price of each trade on each proposal.
- **Follow-up log**: each follow-up and note.
- **Time in each status (accepted leads)**: days each accepted lead spent in each status.
- **AI price vs submitted price by lead and trade**: the AI's price next to the price we submitted.

### Company

- **AI usage (tokens and cost)**: one line per AI call, with the cost worked out when it was made. Super Admin only.
- **Overhead spread by project**: overhead share and profit after overhead. Super Admin and Sub Admin only.

## How To Fill It Out

### Build And Run A Report

1. Pick the source in **Report On**.
2. Choose a list or a grouped report in **Group**.
3. Pick the columns (for a list) or the totals (for a grouped report).
4. Add filters and dates if you need them.
5. Set **Order** if you want.
6. Click **Run Report**.

- **Report On** — the source. Changing it clears the columns, filters, group, totals, order and dates.
- **Group** — **No grouping (list every row)**, or **Group by** a column. Money columns cannot be used to group.
- **Columns** — for a list. Tick the columns to show. All are ticked at first.
- **Totals To Show Per Group** — for a grouped report. Tick each number to show, and pick how it is combined: **Total**, **Average**, **Smallest** or **Largest**. Day counts start on Average. If you tick none, the first three money columns are totalled. A source with no numbers just counts rows.
- **Filters** — click **+ Add Filter**, then pick a column, a test and a value. Click **×** to remove a filter. The tests are is, is not, contains, greater or less than, is empty and is not empty.
- **Dates** — pick a date column, then the first and last day. Leave the column on Any for all dates.
- **Order** — **Sort by** a column, then **High to low** or **Low to high**. Sort: default keeps the source's own order.

**Start Over** clears everything.

### Read The Result

- The heading shows the source, "(grouped)" if it is grouped, and how many rows there are.
- A grouped report shows the group column, **Rows** (how many records are in the group), and each total. An average is labelled "Average", and so on. Records with a blank value are grouped under "(none)".
- The **Totals** line at the bottom adds up the money columns and most number columns. Averages, smallest, largest, day counts, percents and years are not added up.
- Yes/No columns show Yes or No.

### Use A Quick Report

1. Pick a name in **Quick reports…**.
2. Change anything you like.
3. Click **Run Report**.

The quick reports include profit by project, by trade and by GC, what each GC owes us, receivables aging, what we owe each vendor, vendor balances by project, owed to each vendor, statement lines not matched yet, spending by supplier, tools and materials bought, labor by employee, trade, week and project, daily hours for Excel, bid results by GC, vendors that cannot be paid, estimating time by estimator and by project type, accepted leads by status, AI vs submitted price, and active hours by user this week and this month. You see only the ones whose source your role has.

### Save A Report

1. Run the report.
2. Click **Save This Report**.
3. Type a name and click OK.

- **Name** — up to 100 characters. Saving with a name you already used replaces that saved report.

The report then shows in **My saved reports**. It keeps the source, columns, filters, group, totals, order and dates. It does not keep the rows: each time you open it and click **Run Report**, you get today's numbers.

### Export To Excel

1. Run the report.
2. Click **Export CSV**.

The file is named after the report and today's date. It has every row, not only the rows on screen, and the **Totals** line at the end. It opens in Excel.

## Rules And Why

- You see only the sources your role is allowed, and a report for another role is refused. Why: money, pay and compliance data stay with the people who handle them.
- If the owner turns Reports on for someone whose role does not normally have it, that person sees what an Exec Assistant sees. Why: lending an area never opens owner-only data.
- When the owner switches an area off for you, its reports are no longer offered: Projects & Costing, Billing & Receivables and People & Time go with Job Costing, Estimating with Estimating, Compliance & Records with Compliance, Subcontractors & Vendors when both Compliance and Costs are off, and Overhead with Costs. To-dos, Documents on file, Employees and Login time stay. Why: switching an area off must close its numbers in Reports too.
- A Project Manager sees only the projects they are on, in Projects, Project trades, Change orders, Labor, Time clock entries and Daily hours. Why: each PM reports on their own jobs.
- Rate, Cost and Pay in the labor and daily hours reports are blank unless you are the Super Admin. Crew pay in the 1099 report is the same. Why: crew pay is the owner's to see.
- The screen shows up to 2,000 rows. Export has them all. Why: very long tables are slow to show; the file is for the full data.
- You can add up to 20 filters. A filter with no value is skipped, except is empty and is not empty. Why: an empty value would match nothing or everything by mistake.
- A filter on a money or number column needs a number. Why: a word cannot be compared with an amount.
- For a Yes/No column, filter with the value true or false. Why: that is how the system stores Yes and No.
- Type dates as year, month, day, like 2026-03-31. Why: dates are compared in that form.
- When you pick a date column under **Dates**, rows with no date in that column are left out. Why: a row with no date is not in any date range.
- You can only sort by a column that is in the report. In a grouped report, that is the group column or one of the totals. Why: the sort works on the result, not the source.
- Export uses the settings on screen at that moment. Run the report first to check it. Why: so the file matches what you checked.
- In the file, text that starts with =, +, - or @ gets an apostrophe in front. Why: so Excel does not treat it as a formula.
- You can keep up to 50 saved reports. Why: the list stays short enough to use.
