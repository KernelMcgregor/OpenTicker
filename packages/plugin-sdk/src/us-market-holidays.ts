// The US stock exchanges' (NYSE and Nasdaq) full-day holidays and 13:00 early closes, as New York
// dates. Listed 2026-12-07 from nyse.com/markets/hours-calendars. A test fails 90 days before
// LISTED_THROUGH: add the next years from that page and move it. Past it, only weekends close.

/** The last day the lists below cover. */
export const LISTED_THROUGH = "2028-12-31";

/** Days the market is closed all day, pre-market and after-hours too. */
export const HOLIDAYS: ReadonlySet<string> = new Set([
  "2026-01-01", // New Year's Day
  "2026-01-19", // Martin Luther King Jr. Day
  "2026-02-16", // Washington's Birthday
  "2026-04-03", // Good Friday
  "2026-05-25", // Memorial Day
  "2026-06-19", // Juneteenth
  "2026-07-03", // Independence Day (observed)
  "2026-09-07", // Labor Day
  "2026-11-26", // Thanksgiving
  "2026-12-25", // Christmas
  "2027-01-01", // New Year's Day
  "2027-01-18", // Martin Luther King Jr. Day
  "2027-02-15", // Washington's Birthday
  "2027-03-26", // Good Friday
  "2027-05-31", // Memorial Day
  "2027-06-18", // Juneteenth (observed)
  "2027-07-05", // Independence Day (observed)
  "2027-09-06", // Labor Day
  "2027-11-25", // Thanksgiving
  "2027-12-24", // Christmas (observed)
  // New Year's Day 2028 is a Saturday: not observed on the Friday before.
  "2028-01-17", // Martin Luther King Jr. Day
  "2028-02-21", // Washington's Birthday
  "2028-04-14", // Good Friday
  "2028-05-29", // Memorial Day
  "2028-06-19", // Juneteenth
  "2028-07-04", // Independence Day
  "2028-09-04", // Labor Day
  "2028-11-23", // Thanksgiving
  "2028-12-25", // Christmas
]);

/** Days the market closes at 13:00, with after-hours until 17:00. */
export const EARLY_CLOSES: ReadonlySet<string> = new Set([
  "2026-11-27", // The day after Thanksgiving
  "2026-12-24", // Christmas Eve
  "2027-11-26", // The day after Thanksgiving
  "2028-07-03", // The day before Independence Day
  "2028-11-24", // The day after Thanksgiving
]);
