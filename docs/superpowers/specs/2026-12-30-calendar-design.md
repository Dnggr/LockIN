# A calendar that works like Google Calendar

Approved by the user on 2026-12-30: "it only work like Google Calendar, start". No connection to a Google account.

## Why
The calendar only shows tasks, one box per day. It should hold events and be used the way Google Calendar is used.

## Goals
- **Events**: title, start and end time or all day, place, notes, color, repeats, reminders. They sync, back up, go to
  Trash and move to an account like everything else, and work offline and without an account.
- **Day, Week, Month and Agenda views.** Day and Week have an hour grid, a line at the current time, an all-day row, and
  events at the same time side by side. The choice lives in the address, as now. A phone starts on Day.
- **Mouse**: drag on empty space creates, drag moves, pulling the lower edge changes the length; steps of 15 minutes.
  A click on empty space offers one hour. On a phone: tap, or press and hold and then drag.
- **Quick add**: "Lunch with Ana friday 12-1pm", "Gym every monday 6pm", "Exam jan 8 9am at Room 204".
- **Repeats**: every n days, weeks (on chosen weekdays), months (same date or "third Tuesday"), years; ending never, on a
  date or after n times. A change or delete asks: this one, this and later ones, or all.
- **Several calendars**: Personal, School and Work to start with; add, rename, recolor, hide, delete.
- **Tasks on the same grid**: drag a task onto an hour to plan it. Its length is its estimate.
- **.ics import and export**, also the .zip Google Calendar exports.
- Undo after every drag and delete.

## Not included
Guests, invitations, shared calendars, meeting links, Google account sync, a time zone per event.

## Approaches
1. **A calendar library** (FullCalendar and the like): quick start, but its own styles against our seven themes, a large
   bundle, and tasks and long-press drag would still be ours.
2. **Own grid, dates as stored text, repeats as RRULE text** (chosen): small, follows the themes, works offline, and
   .ics uses the same rule text.
3. Every occurrence stored as its own document: simple to show, but "every day, forever" cannot be stored.

## How it works (builder's calls)
- `users/{uid}/events`: `date` 'YYYY-MM-DD', `time` 'HH:MM' or null (all day), `minutes` (timed), `days` (all day),
  `rrule`, `skips` (map of dates, so skips made on two devices both stay), `reminders` (minutes before the start; for an
  all-day event before its midnight), `calendarId`, `color`, `place`, `notes`, `seriesId`, `seriesDay`.
- Times are clock times: 9:00 stays 9:00 in another time zone, as for tasks in LockIN.
- One changed occurrence is its own event `{series}_{date}`, and its date is skipped in the series.
- "This and later" ends the series the day before and starts a new one.
- Months without the date (31st) are passed over, as in Google Calendar and in the .ics standard.
- `users/{uid}/calendars`: `name`, `color`, `order`, `hidden`, `removed`. The three starting calendars are built in and
  get a document only once changed, so two devices never make two of them. Deleting a calendar moves its events to Trash.
- A task gets an optional `startTime` 'HH:MM' on its day.
- Reminders cover the next 60 days, refreshed while the app runs. Android keeps the soonest 200, as now.
- Importing the same file twice adds nothing twice: the id comes from the event's UID. Repeat rules LockIN cannot show
  come in as one event, and the import says how many.

## Limits, said to the user
- On a phone the alarms for events more than 60 days ahead are set once the app is opened again.
- An older LockIN shows no events, but keeps them.
