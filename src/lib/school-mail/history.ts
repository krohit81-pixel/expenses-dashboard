/** Today and the preceding nine calendar dates, in the household timezone. */
export function schoolReportHistoryStart(now = new Date()): string {
  const indiaDay = new Date(now.valueOf() + 19800000)
    .toISOString()
    .slice(0, 10);
  return new Date(
    new Date(`${indiaDay}T00:00:00+05:30`).valueOf() - 9 * 86400000,
  ).toISOString();
}

export function schoolReportStatus(status: string): string {
  switch (status) {
    case "sent":
      return "Delivered to Telegram";
    case "ready":
      return "Prepared · awaiting delivery";
    case "sending":
      return "Delivery in progress";
    case "preparing":
      return "Preparing report";
    case "failed":
      return "Report preparation failed";
    default:
      return "Delivery needs review";
  }
}
