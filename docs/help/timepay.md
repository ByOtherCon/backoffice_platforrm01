# Time & Pay

Time & Pay is the office side of the time clock: the crew's hours for each week, pay, hours by project and trade, and the crew's requests to change older days. The Super Admin, Sub Admins and Exec Assistants see it when they have the Job Costing area.

## How It Works

The crew clocks in and out on the Time Clock. Every finished day shows up here right away. The office can also add a day for anyone, change a day, or delete one.

Hours go straight to the project's labor, split by trade. Whenever a day is added, changed or deleted, that person's labor cost for the whole week is worked out again, so project costs always follow the clock.

A week runs Monday to Sunday. Overtime is worked out across the whole week, not day by day.

Pay and rates are shown to the owner (Super Admin) only. Everyone else sees hours.

The tab has three views. Click the name at the top to switch.

- **Week**: one week at a time. People, hours, pay, the projects and trades worked, and every day.
- **All Time**: hours (and cost, for the owner) by project and trade since the start.
- **Change Requests**: requests from the crew to change days older than yesterday.

### Week

Use **‹ Previous Week**, **Next Week ›** and **This Week** to move between weeks. The dates of the week show between the buttons. **Export This Week For Excel** downloads the week's hours as a file Excel opens.

The **Hours By Person** card (**Hours And Pay By Person** for the owner) has one row per person:

- **Days**: the number of days worked.
- **Hours**: all finished hours for the week.
- **Regular** and **Overtime**: the hours split at the overtime limit. Daily-rate people show all hours as regular.
- **Other Sites**: hours at one-off jobsites that are not projects.
- **Rate** and **Pay**: owner only. The rate is per hour or per day. Pay is the week's pay with overtime.
- **Clocked In**: the person is clocked in right now.
- **Injury Reported**: the person reported an injury on a day this week.

**Week Total** at the bottom adds up the hours (and pay, for the owner). People who are no longer active show in grey when they have hours.

The **Hours By Project And Trade (This Week)** card lists each project or site, each trade, how many people worked it, and the hours (and cost, for the owner). Click a project name to open its labor.

The **Days This Week** card lists every day: the date, the employee, the site, the trades with their hours, and the day's total. A day still running shows **open**. Marks next to the hours:

- **Late**: the person clocked in after the start of the workday plus the grace minutes.
- **Injury**: an injury was reported that day. Under the trades, a red line starting **Injury reported:** says what the person typed about it.
- **Edited**: the office added the day, or someone changed it after it was entered.

### All Time

**Every Project, All Time** lists hours by project and trade for as long as each project exists. One-off jobsites are listed under their own name, starting with "Other:". **Export Everything For Excel** downloads every day ever entered.

### What The Excel File Holds

One row per person, day and trade, with these columns: Week of (Monday), Date, Employee, Site type (Project or Other), Project / site, Site location, Trade, Hours, Rate, Pay, Injury reported, Entered by (Clock or Manual), Edited and Notes. Rate and Pay are filled in for the owner only.

### Change Requests

The crew can change today and yesterday themselves on the Time Clock. For an older day they send a request, and it comes here. The office gets an alert for each one.

**Waiting For You** shows the open requests: **Employee**, **Day**, **Site**, **Hours Now** and **What They Asked**. When the crew member gave the correct hours on a day added by hand, **Suggested Hours** shows under the message.

**Decided** shows the last 30 requests that were applied or declined, with the reason when one was given.

## How To Fill It Out

### Add A Day For An Employee

1. Go to **Week**.
2. Click **+ Add A Day** on the **Hours By Person** card.
3. Fill in the form and click **Add Day**.

- **Employee**: the person. Only active employees are listed.
- **Jobsite**: an active project, or **Other jobsite…** for a site that is not a project.
- **Jobsite Name**: only for Other. The name of the site, at least 2 characters.
- **Where Is It?**: only for Other. The street and city, at least 5 characters.
- **Date**: the day worked. It cannot be in the future. There is no limit on how far back it can be.
- **Total Hours**: the hours for the day, more than 0 and up to 16.
- **Hours By Trade (the last trade can take the rest)**: one row per trade. Pick the trade and type its hours. Leave the hours blank on the last row and it takes the rest of the day. Click **+ Another Trade** to add a row and **Remove** to take one off. For a project, the list shows that project's trades. For Other, it shows all trades. You may leave the trade empty; the hours then go to the project with no trade.
- **Notes**: optional. Up to 1,000 characters.
- **Injury Reported For This Day**: tick it if the person was hurt at work that day.

### Change A Day

1. Go to **Week** and find the day in **Days This Week**.
2. Click **Change**. (It shows only on finished days.)
3. Fix what is wrong and click **Save**.

- **Employee**: shown, cannot be changed.
- **Jobsite**: you can move the day to another project. A day at an Other site stays at that site.
- **Date**: only for a day added by hand. It cannot be moved to a future date. A clocked day takes its date from **Clock In**.
- **Clock In** and **Clock Out**: only for a clocked day. Clock Out must be after Clock In.
- **Lunch (Hours)**: only for a clocked day. The unpaid lunch taken off the day.
- **Total Hours**: only for a day added by hand. More than 0 and up to 24.
- **Hours By Trade**, **Notes** and **Injury Reported For This Day**: the same as when adding a day. The trades must add up to the day's total.

### Delete A Day

1. Click the trash can (**Delete**) on the day in **Days This Week**.
2. Confirm. The week's labor cost is worked out again.

### Decide A Change Request

1. Go to **Change Requests**.
2. Read **What They Asked**.
3. Choose one:

- **Apply**: makes the suggested change, when there is one (**Suggested Hours** on a day added by hand), and marks the request Applied.
- **Open Day**: opens the day's change form. Use it when the request is only a note, for example "I was at Site B, not Site A". Fix the day, click **Save**, then click **Apply** to close the request.
- **Decline**: asks for a reason (optional, up to 500 characters) and marks the request Declined. Nothing on the day changes.

## Rules And Why

- Only the Super Admin, Sub Admins and Exec Assistants can see this tab, add, change or delete days, and decide requests. Why: hours become pay and project cost.
- Pay and rates show to the owner only, in the tables and in the Excel file. Why: pay is private.
- A week is Monday to Sunday, and overtime is counted on the whole week. Why: that is the company's pay week, so overtime matches what is paid.
- Hourly pay: when **Pay Overtime** is on, hours over the weekly limit (40 unless changed) are paid at the overtime rate (1.5 times unless changed). Why: the overtime rules are set once in Admin, Company, **Time Clock Rules**.
- Daily-rate pay: a day at or over the full-day hours (6 unless changed) earns the full day rate; a shorter day earns half. Daily-rate people get no overtime. Why: that is how day-rate crew are paid.
- Hours at Other sites count toward the week's hours, overtime and pay, but are not charged to any project. Why: the person was paid for that time even though it was not on a project.
- Each week's pay is spread over the days and trades in proportion to the hours, to the cent. Why: every project and trade carries its fair share of the labor cost, and the rows add up to the pay exactly.
- A day added by the office is more than 0 and up to 16 hours, and never in the future. It can be as far back as needed. Changing the **Date** of a day added by hand follows the same rule: never a future date. Why: it must be a real day already worked.
- A crew member can add a day by hand on the Time Clock only for today or the 14 days before it. An older day is added here by the office with **+ Add A Day**. This goes for office staff on their own **Time Clock** tab too. Why: older days may already be counted in pay, so the office adds those and the change is on record as made by the office.
- When the injury mark goes on a day, the owner, every Sub Admin and the Exec Assistant get an **Injury reported** alert and an email at once (the one alert that still emails on its own, on any day; it is in the daily alert email too), with the employee, the job, the day, the clock-out time (Eastern) and what was typed. This goes for a clock-out, a day left open and finished later, a day added by hand, a day added here, and a change that ticks **Injury Reported For This Day**. **Open** on the alert shows the week that day is in. Each day alerts once: saving it again with the mark still on tells nobody a second time. If the email cannot be sent, the day is still saved and the alert still shows in the bell. Why: an injury needs someone in the office to act the same day, and until now nobody was told.
- When a crew member adds a day by hand on the Time Clock, the office gets an alert, **Day added by hand**, with the name, the date and the hours. The crew member cannot bring one date over 24 hours; the office can still enter what is needed. Why: a typed day goes straight to pay and job cost without a clock time behind it, so the office looks at each one.
- The trades on a day must add up to the day's total, and only one trade can take "the rest". Why: labor cost is posted by trade, so every hour must go to one.
- A changed day must total more than 0 and no more than 24 hours. Why: anything else is a mistake.
- A day stays on its project even if the project is later deleted from the platform; it shows as "(deleted project)". Why: those hours were still worked and paid.
- An employee can change only today and yesterday; older days come here as a request, one open request per day. Why: older days may already be counted in pay, so the office checks them first.
- Applying a request that cannot be made (for example the trades no longer add up) shows the reason, and the request stays open. Why: nothing is changed by halves.
- The **Pay** column always uses each person's current rate. Labor cost on projects keeps the rate it was worked out with until that week changes, or until someone clicks **Recalculate Past Labor** in Admin, Company, **Time Clock Rules**. Why: past job costs do not move on their own when a rate changes.
- Rates and pay type are set by the owner on the employee in Admin, Lists. Why: pay is the owner's decision.
