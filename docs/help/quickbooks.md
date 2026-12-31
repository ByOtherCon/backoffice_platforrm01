# QuickBooks

The QuickBooks tab brings invoices and costs from QuickBooks into Job Costing, after a person checks where each one belongs. The Super Admin, Sub Admins and Exec Assistants see it, and anyone the owner gave the "Invoice matching (QuickBooks)" area.

## How It Works

The owner connects QuickBooks once in Admin, Connections. Until then the tab only says that QuickBooks is not connected. The line under the tabs shows which company is connected. If it says "sandbox test company", the data is test data, not the real books.

The tab has three tabs of its own.

- **Client Invoices**: invoices we sent to GCs in QuickBooks. They owe us this money.
- **Vendor Bills & Costs**: bills, checks, expenses and card charges. This is money we owe vendors and subcontractors, or already paid out.
- **Hidden**: vendors and costs you hid because they are not project costs, such as taxes, insurance or payroll.

### Syncing

A sync reads QuickBooks and puts what it finds in a review list. Nothing reaches billing or costing until a person imports it, except confident invoice matches when automatic logging is on.

- The platform syncs by itself every hour, both invoices and costs.
- **Sync From QuickBooks** reads invoices and payments now. **Sync Costs From QuickBooks** reads costs now.
- Each sync reads only what changed since the last one. You can sync as often as you like.
- Only items dated on or after the start date are read. The same start date is used for invoices and costs.
- Under the heading you see when it last read QuickBooks and how many items it looked at.
- QuickBooks does not share its bank-feed list of transactions waiting for review. Only what is already recorded as a bill, check, expense or card charge comes in.

### Statuses

Pick a status in the list next to the sync button. The number in brackets is how many have that status.

- **New**: waiting for someone to review it. Nothing is in Job Costing yet. New items dated before the start date are kept out of the list.
- **Possible Duplicate**: costs only. The vendor already has a cost with the same number on the platform, so this one is held. It is not in Job Costing until someone chooses **Same Cost** or **Different Cost**.
- **Changed**: it was imported, and then changed in QuickBooks. The project was not changed. A note says what changed.
- **Imported**: it is in Job Costing.
- **Ignored**: set aside. It stays out of Job Costing until someone presses **Restore**.
- **All**: every status in one list.
- **Hidden**: costs only. Hidden costs leave the Costs list and are shown on the **Hidden** tab.

A red or grey note under a status explains it, for example why an invoice was not imported automatically.

### How Matches Are Suggested

For an invoice, the platform suggests a project from, in this order:

- A QuickBooks customer that was imported to a project before. This is a confident match.
- A contract or proposal code (C or P and 4 to 6 digits) in the invoice number, customer, memo or line descriptions. This is a confident match.
- The QuickBooks customer name. "GC:Job" that fits exactly one project is a confident match. A job name alone is only a hint.

In the **Project** column, a suggestion shows as "Suggested" with the reason. "Not matched" means nothing fit.

For a cost, the platform suggests a project from the customer on its lines, a contract code or job name, or what was remembered for that vendor. If no project fits, it guesses a company overhead category from the account and vendor names. The **Goes To** column shows the suggestion, or "Not decided".

### Payments

- Payments recorded in QuickBooks come in with the sync.
- When you import an invoice or a bill, its QuickBooks payments are added with it.
- Payments made in QuickBooks after the import are added by the next sync, without anyone pressing anything.

## How To Fill It Out

### Invoice Settings

1. Open **Client Invoices**.
2. Set the fields and click **Save**.

- **Read Invoices Dated From** — the first date to read from QuickBooks. It starts as January 1 of this year. A new date means the next sync reads again from that date.
- **Log Confident Matches Automatically** — when ticked, confident matches import by themselves at each sync. Keep it off until you have looked over the first batch.

### Review And Import A Client Invoice

1. On **Client Invoices**, find a New invoice and click **Review And Import**.
2. Check the project, and either keep the QuickBooks items and choose where each line goes, or break the amount out by hand.
3. Click **Import**.

- **Project** — the project this invoice bills. The suggestion is filled in.
- This is the retainage invoice (it bills retainage held back earlier) — tick it only for the invoice that bills retainage held back on earlier invoices. It is shared over the trades by the retainage each one still has held. You do not choose trades.
- **Keep The QuickBooks Items** — the invoice's lines are used as QuickBooks has them. For each line, **Goes To** is one of the project's trades (the room left on the trade is shown), **Entire project (spread by contract amount)**, or **Split across trades by hand…**. A split must add up to the line; the window shows what is still to assign.
- **Break Out The Amount By Hand** — for an invoice whose lines do not follow the trades, such as one line that only says Pay App 3. Type what the invoice bills for each trade under **This Invoice**. The trade's description, contract and room left are shown. **Spread By Contract** or **Spread By Room Left** fills the amounts for you to adjust, and **Clear** empties them. The amounts must add up to the work on the invoice; the window shows what is still to assign. An invoice's own retainage line is still used as it is. Nothing is changed in QuickBooks.
- Retainage held by GC (logged, not taken off the invoice) — filled in from the project's retainage percent. The invoice is what will be paid; this is what the GC holds back on top of it. Clear it for none. If the invoice has its own retainage line, that line is used and this box is not shown.

The window also lists payments already received in QuickBooks. They are added with the invoice.

You can also review a suggested invoice from a project's Progress Billing tab, in the card of QuickBooks invoices that may belong there. It opens the same window with the project already chosen.

#### An Invoice A Pay Application Already Made

A submitted pay application makes its own invoice on the project. When the same invoice is later entered in QuickBooks, it is not added a second time.

- Same **Invoice #** and same total: the QuickBooks invoice is matched to the pay application's invoice. Nothing is added to the billing, and its QuickBooks payments are recorded on it. The message says **Matched to Pay Application** and the number.
- Same **Invoice #** but a different total: it is not imported. Fix the invoice in QuickBooks, or have the owner reopen the pay application, then import again.
- The pay application's invoice already has a payment typed in by hand, and QuickBooks has a payment for it too: it is not matched, and a later QuickBooks payment is not added. The message says so. Remove the payment typed in by hand on the project's **Progress Billing** tab, then import again (a later payment is added at the next sync). This way the same money is never counted twice.
- The QuickBooks invoice was imported while the pay application was still a draft: it went in as an ordinary invoice, and the application counts it as billed before. When the application is then submitted with that **Invoice #**, it is refused and says what to do: click **Update From QuickBooks** on the invoice, submit the application, and import the invoice again.
- Same total but a different **Invoice #**: you are asked whether it is the same invoice. Answer that it is a separate invoice only when it really is.

### Other Invoice Actions

- **Ignore** — sets a New invoice aside.
- **Restore** — brings an Ignored invoice back to New.
- **Ignore All Not Matched** — shows when the New list has invoices with no project and no suggestion. It ignores all of them at once. You can restore any of them later.
- **Update From QuickBooks** — on an Imported or Changed invoice. It takes the invoice's billing off the project, reads the invoice from QuickBooks again, and opens it for review so you can import it again. Its QuickBooks payments are added again when you import it. An invoice made by a pay application stays on the project: only its match to QuickBooks and its QuickBooks payments are taken off.
- **Search** — finds invoices by number, customer or memo. **Clear** removes the search.

### Review And Import A Cost

1. On **Vendor Bills & Costs**, find a New cost and click **Review And Import**.
2. Fill in the window and click **Import**.

- **Goes To** — **A Project** or **Company Overhead**.
- **Project** — for a project cost. Only active projects are listed.
- **Overhead Category** — for an overhead cost: Tools, Insurance, Vehicles & fuel, Office, Software or Other.
- **Vendor In Job Costing** — the vendor this cost is filed under. Pick an existing vendor, or keep "New vendor" to add the QuickBooks vendor name as a new one.
- **Goes To** (each line) — a trade on the project, or **Whole project**. For overhead, every line goes to the category.
- Remember this vendor (its Job Costing vendor and where its costs go) for next time — ticked by default. The next costs from this vendor get the same suggestion.

If the total is more than the lines, the difference is tax or fees and is added across the lines. A bill is recorded unpaid, and its QuickBooks payments are added. A check, expense or card charge is recorded as paid on its date. The cost becomes a vendor invoice in Receipts & Supplier Invoices. **Open In Receipts** takes you there.

### Decide A Possible Duplicate

A cost from QuickBooks is held as **Possible Duplicate** when the same vendor in Job Costing already has a receipt or bill with exactly the same number. That is the only test. Amounts and dates are not compared, and a different number is never held.

The vendor in Job Costing is the one remembered for the QuickBooks vendor, or else the vendor with exactly the same name. If you pick a different vendor in **Review And Import** and that vendor has the number, the cost is held then, and nothing is imported.

1. On **Vendor Bills & Costs**, choose **Possible Duplicate** in the status list, or click **Show Possible Duplicates** in the red line above the list.
2. Compare the two lines under the cost: **From QuickBooks** and **Already Entered**. The second line reads **Already Imported From QuickBooks** when the cost it matched came from QuickBooks itself. Each shows **Vendor**, **Date**, **Amount**, **Number** and **Project**.
3. Click one of the two buttons.

- **Same Cost** — keeps the cost already entered and ties the QuickBooks entry to it. The QuickBooks entry reads Imported with the note "Same cost as one already entered", and it never comes back. Nothing is added to Job Costing. **Same Cost** never marks the kept cost paid and adds no payment to it, whether the QuickBooks entry is a bill, a check, an expense or a card charge. If the kept cost is still open, record the payment with **Record Payment** on Compliance, **Vendor Balances**.
- **Different Cost** — puts the cost back to New and opens **Review And Import**. It is imported as its own cost. Its number gets "-QB" and the QuickBooks id at the end, because a vendor cannot have two costs with the same number.

The cost it matched may itself have come from QuickBooks. Two real QuickBooks entries from the same vendor with the same number (for example two ACH payments) are two costs: choose **Different Cost**.

If the cost already entered is deleted or its number is changed before anyone decides, the held cost goes back to New by itself.

### Hide, Ignore And Restore A Cost

1. Click **Hide** on a New or Ignored cost.
2. Choose one of the two buttons.

- **Hide All From (vendor), Now And Later** — hides every New and Ignored cost from this vendor, and every future one.
- **Hide Just This One** — hides only this cost.
- **Ignore** — sets a New cost aside without hiding it.
- **Restore** — brings an Ignored cost back to New.
- **Search** — finds costs by vendor, number, memo, account or line text.

A cost marked "Looks like a non-project cost" is only a hint. Nothing is hidden until you choose to.

### The Hidden Tab

- **Search** — finds hidden vendors and costs by vendor, memo, number or account.
- **Vendors Always Hidden** — each vendor you chose to hide for good, how many of its costs are hidden, and their amount. **Stop Hiding Vendor** forgets the vendor, and its hidden costs come back to the Costs list as New.
- **Hidden Transactions** — every hidden cost. **Unhide** brings one back to New. If its vendor is still always hidden, future costs from that vendor are still hidden.

## Rules And Why

- Nothing goes into Job Costing until a person imports it, except confident invoice matches with automatic logging on. Why: a wrong match would put billing or cost on the wrong job.
- A confident match imports by itself only when its project is the suggested one. Lines go to the trade they name; other lines are spread over the whole project by contract amount. If it fails, it stays New with a note that starts "Not imported automatically". Why: anything unclear waits for a person.
- A QuickBooks invoice with the number and total of a pay application's invoice is matched to it, never added. With a different total it is refused. Why: the pay application already put that billing on the project, and counting it twice would overstate what the GC owes.
- A QuickBooks payment is not added to a pay application's invoice while a payment typed in by hand is on it. Why: it is most likely the same money, and it must be counted once.
- Importing an invoice remembers its QuickBooks customer for that project. Later invoices from that customer are confident matches. Why: one QuickBooks customer is one job.
- When the QuickBooks items are kept, every invoice line needs a trade, the entire project, or a split. Why: billing is tracked by trade.
- An invoice broken out by hand must add up to the work on the invoice, with each trade typed once. Why: the billing on the project must match the invoice sent; QuickBooks itself is never changed.
- An import cannot bill a trade past its contract plus approved change orders. The message shows the numbers and the room left. Raise the trade's contract on the project, or choose a different trade. If the GC holds no retainage on the job, set the GC retainage percent to 0 on the project. Why: billed can never pass the contract.
- When an invoice is imported, a tentative line in the project's invoice schedule with exactly that amount is marked invoiced. Why: the schedule stays in step with what was billed.
- An imported item is never rewritten when it changes in QuickBooks. It is marked Changed instead. Why: Job Costing is never changed behind anyone's back.
- **Update From QuickBooks** is refused while the invoice has payments entered by hand on the project. Remove them on the project's Progress Billing tab first, then update again. Why: nothing entered by hand is lost.
- If the invoice's billing is removed from the project by hand, it goes back to New with a note. Invoices that came back this way, or through **Update From QuickBooks**, are never imported automatically again. Why: a person decided to take it off, so a person decides to put it back.
- If QuickBooks cannot be reached during **Update From QuickBooks**, the invoice still shows as it was. Press **Sync From QuickBooks** before importing it again. Why: otherwise the old version would be imported.
- A cost from a subcontractor cannot be imported here. Enter it on the project's Costs tab and choose **Ignore** for this one. Why: subcontractor bills need payment approvals and compliance checks.
- A cost with a credit line, a line with no amount, or lines that add up to more than the total cannot be imported. Enter it by hand in Receipts & Supplier Invoices. Why: the import only handles plain charges.
- A refund or credit from a vendor comes in as Ignored. Enter it by hand if it should reduce a project cost. Why: a credit is not a new cost.
- A bill that is already on the platform (for example a 2026 vendor bill from before the platform) and is paid later shows on **QuickBooks Costs** as a New cost when the payment reaches QuickBooks. Choose **Ignore** for it, then enter the payment with **Record Payment** on Compliance, **Vendor Balances**. Do not import it to a job. Why: the bill is already in Job Costing, so importing its payment would count the same cost twice.
- A QuickBooks cost is held as **Possible Duplicate** when the same Job Costing vendor already has a cost with exactly the same number. It is not counted in Job Costing until someone who can use this tab chooses **Same Cost** or **Different Cost**. Why: before, such a bill was renamed and added as a second cost, so the same receipt was counted twice without anyone seeing it.
- **Same Cost** keeps the cost already entered and never changes its amount, date or project. Why: it was on the platform first, most often entered by a person with the receipt attached, so it is the one to keep.
- **Same Cost** adds no payment to the kept cost and never marks it paid. Why: the same payment may already be typed in on that cost, and it would be counted twice.
- A held cost cannot be imported, hidden or ignored until someone decides. Why: it must not leave the list without an answer.
- Costs imported before the end of December 2026 stay as they are, even if one was a renamed second copy. Why: they are already in Job Costing, and only a person can tell whether a copy is real.
- An imported cost cannot be hidden. Why: it is already in Job Costing.
- Payments are added automatically, even after the import. Why: a payment is a fact, not a judgement.
- A balance that shows on a finished job the GC already paid is closed by recording the GC's payment in QuickBooks. It arrives here at the next sync. Type a payment by hand on the project only when QuickBooks will never have it. Why: a payment typed by hand blocks the real QuickBooks payment when it arrives later, and blocks **Update From QuickBooks**.
- Some finished 2026 jobs that the GC paid in full carry a payout: the open amount recorded as paid in December 2026. When the real payment for such an invoice arrives from QuickBooks, it takes the payout's place and the rest stays paid. Why: the invoice must never show as paid twice.
- The connection expires after about 100 days without use. The owner then reconnects QuickBooks in Admin. Why: Intuit stops allowing access.
- The list shows up to 300 invoices or 500 costs. Use **Search** to narrow it. Why: long lists load slowly.
