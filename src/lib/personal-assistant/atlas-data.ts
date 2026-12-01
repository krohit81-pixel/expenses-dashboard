import "server-only";
import { createServiceClient } from "@/lib/supabase/service";
import { OWNER_USER_ID } from "@/lib/owner";
import {
  addMoney,
  dbNumberToMoney,
  formatMoneyDisplay,
  isPositiveMoney,
  subtractMoney,
  ZERO,
  type Money,
} from "@/lib/money";
import { listAccounts } from "@/services/AccountService";
import { listAssets } from "@/services/AssetService";
import { listLiabilities } from "@/services/LiabilityService";
import { listRecurringCalendarEvents } from "@/services/RecurringCalendarEventService";
import { listAhaanaActivities } from "@/services/AhaanaActivityService";
import { listAtlasCategories } from "@/services/MerchantService";
import { expandRecurringOccurrences } from "@/lib/dates/recurring-calendar-events";
import { expandAhaanaOccurrences } from "@/lib/dates/ahaana-activities";
import { buildSchoolCalendarItems } from "@/features/travel/school-items";
import { schoolReportHistoryStart } from "@/lib/school-mail/history";
import {
  explicitDates,
  explicitTimes,
} from "@/lib/school-mail/reminder-suggestions";
import { shiftDay, type AtlasQuery } from "./atlas-intent";
import { indiaDay } from "./intent";

export type AtlasItem = {
  key: string;
  label: string;
  detail: string;
  source: string;
  date?: string;
  time?: string | null;
  attention?: "urgent" | "action" | "upcoming" | "info";
  identity?: string;
  calendarPeople?: string[];
  statementAmount?: string;
};
export type AtlasResult = { items: AtlasItem[]; notes: string[] };
const result = (items: AtlasItem[], ...notes: string[]): AtlasResult => ({
  items,
  notes,
});
const dayLabel = (day: string) =>
  new Intl.DateTimeFormat("en-IN", {
    dateStyle: "medium",
    timeZone: "Asia/Kolkata",
  }).format(new Date(day));
const cash = (amount: Money, currency: string) => `${currency} ${amount}`;
const matches = (
  keyword: string | null | undefined,
  ...values: (string | null)[]
) =>
  !keyword ||
  values.some((value) => value?.toLowerCase().includes(keyword.toLowerCase()));
const normalize = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
const pageSize = 250;

export async function allRows<T>(
  read: (
    from: number,
    to: number,
  ) => PromiseLike<{ data: T[] | null; error: unknown }>,
) {
  const rows: T[] = [];
  for (let page = 0; page < 40; page++) {
    const from = page * pageSize;
    const { data, error } = await read(from, from + pageSize - 1);
    if (error || !data) throw new Error("Atlas source unavailable");
    rows.push(...data);
    if (data.length < pageSize) return rows;
  }
  throw new Error("Atlas range exceeds retrieval limit");
}

function ledger() {
  return createServiceClient()
    .from("transactions")
    .select(
      "id, account_id, transfer_account_id, payee, kind, status, amount, currency_code, occurred_on",
    )
    .eq("user_id", OWNER_USER_ID);
}

async function spending(query: AtlasQuery, today: string) {
  const through = query.through > today ? today : query.through;
  const rows = await allRows((start, end) =>
    ledger()
      .eq("status", "posted")
      .eq("kind", "expense")
      .gte("occurred_on", query.from)
      .lte("occurred_on", through)
      .order("id")
      .range(start, end),
  );
  const selected = rows.filter((row) => matches(query.keyword, row.payee));
  const totals = sumByCurrency(
    selected.map((row) => [row.currency_code, dbNumberToMoney(row.amount)]),
  );
  return result(
    [
      ...(query.mode === "list"
        ? selected.map((row) => ({
            key: row.id,
            label: row.payee || "Posted expense",
            date: row.occurred_on,
            detail: `${cash(dbNumberToMoney(row.amount), row.currency_code)} · ${dayLabel(row.occurred_on)}`,
            source: "Atlas cash-flow ledger",
          }))
        : []),
      {
        key: "spend",
        label: "Posted ledger spending",
        detail: `${totals || "No posted expenses"} · ${selected.length} entries · ${dayLabel(query.from)} to ${dayLabel(through)}`,
        source: "Atlas cash-flow ledger",
      },
    ],
    "Imported card purchases are tracked separately from the cash-flow ledger.",
  );
}

function sumByCurrency(amounts: [string, Money][]) {
  const totals = new Map<string, Money>();
  for (const [currency, amount] of amounts)
    totals.set(currency, addMoney(totals.get(currency) ?? ZERO, amount));
  return [...totals]
    .map(([currency, amount]) => cash(amount, currency))
    .join(" · ");
}

async function cardSpending(query: AtlasQuery, today: string) {
  const db = createServiceClient();
  const rows = await allRows((start, end) =>
    db
      .from("credit_card_transactions")
      .select("merchant_normalized, merchant_raw, amount, currency")
      .eq("user_id", OWNER_USER_ID)
      .eq("transaction_type", "debit")
      .gte("transaction_date", query.from)
      .lte("transaction_date", query.through > today ? today : query.through)
      .order("id")
      .range(start, end),
  );
  const selected = rows.filter((row) =>
    matches(query.keyword, row.merchant_normalized, row.merchant_raw),
  );
  const totals = sumByCurrency(
    selected.map((row) => [row.currency, dbNumberToMoney(row.amount)]),
  );
  return result(
    [
      {
        key: "card-spend",
        label: "Imported card debits",
        detail: `${totals || "No imported debits"} · ${selected.length} entries`,
        source: "Atlas statement imports",
      },
    ],
    "Coverage is limited to imported statements. Debits include posted charges; refunds and card repayments are separate.",
  );
}

async function cards(query: AtlasQuery, today: string) {
  const db = createServiceClient();
  const statements = await allRows((start, end) =>
    db
      .from("credit_card_statements")
      .select(
        "id, issuer, card_type, card_last4, statement_date, due_date, total_amount_due, statement_currency, reward_points_balance",
      )
      .eq("user_id", OWNER_USER_ID)
      .lte("statement_date", today)
      .order("statement_date", { ascending: false })
      .order("id")
      .range(start, end),
  );
  const latest = new Map<string, (typeof statements)[number]>();
  for (const row of statements) {
    const key = `${row.issuer}|${row.card_type}|${row.card_last4}`;
    if (!latest.has(key)) latest.set(key, row);
  }
  const selected = [...latest.values()].filter((row) =>
    matches(
      query.keyword,
      row.issuer,
      row.card_type,
      `${row.issuer} ${row.card_type}`,
    ),
  );
  if (query.tool === "rewards")
    return result(
      selected.map((row) => ({
        key: row.id,
        label: `${row.issuer} ${row.card_type}`,
        detail: `${row.reward_points_balance ?? "Points unavailable"} · statement ${dayLabel(row.statement_date)}`,
        source: "Atlas statement rewards snapshot",
      })),
    );
  const due = selected.filter(
    (row) =>
      query.mode !== "upcoming" ||
      (row.due_date &&
        row.due_date <= query.through &&
        row.due_date >= query.from),
  );
  if (!due.length)
    return result(
      [],
      "No matching imported statements for the requested scope.",
    );
  const oldest = due.reduce(
    (date, row) => (date < row.statement_date ? date : row.statement_date),
    today,
  );
  const [accounts, payments] = await Promise.all([
    listAccounts(true),
    allRows((start, end) =>
      ledger()
        .eq("kind", "transfer")
        .eq("status", "posted")
        .gte("occurred_on", oldest)
        .lte("occurred_on", today)
        .order("id")
        .range(start, end),
    ),
  ]);
  const verified: [string, Money][] = [];
  const items: AtlasItem[] = [];
  for (const row of due) {
    const label = `${row.issuer} ${row.card_type}`;
    const amount = dbNumberToMoney(row.total_amount_due);
    const fullName = normalize(`${row.issuer} ${row.card_type}`);
    const sameLast4 = (name: string) =>
      /^\d{4}$/.test(row.card_last4) &&
      normalize(name).split(" ").includes(row.card_last4);
    const linked = accounts.filter((account) => {
      if (
        account.accountType !== "credit_card" ||
        account.currencyCode !== row.statement_currency
      )
        return false;
      const name = normalize(account.name);
      return (
        (sameLast4(name) && name.includes(normalize(row.issuer))) ||
        name === fullName
      );
    });
    const sameBill =
      linked.length === 1 &&
      [...latest.values()].filter(
        (other) =>
          other.issuer === row.issuer &&
          (sameLast4(linked[0].name)
            ? other.card_last4 === row.card_last4
            : other.card_type === row.card_type),
      ).length === 1;
    const posted = sameBill
      ? payments.filter(
          (payment) =>
            payment.transfer_account_id === linked[0].id &&
            payment.occurred_on >= row.statement_date &&
            payment.occurred_on <=
              (row.due_date
                ? shiftDay(row.due_date, 10)
                : shiftDay(row.statement_date, 31)) &&
            payment.currency_code === row.statement_currency &&
            dbNumberToMoney(payment.amount) === amount,
        )
      : [];
    const paid = posted.length === 1;
    if (query.mode === "upcoming" && (paid || !isPositiveMoney(amount)))
      continue;
    if (!paid && isPositiveMoney(amount))
      verified.push([row.statement_currency, amount]);
    const state = !isPositiveMoney(amount)
      ? "No amount due on statement"
      : paid
        ? `Matching payment posted ${dayLabel(posted[0].occurred_on)} in Atlas`
        : `${row.due_date && row.due_date < today ? "Due date passed" : "Statement due"} · payment unverified`;
    items.push({
      key: row.id,
      label,
      date: row.due_date ?? undefined,
      statementAmount: formatMoneyDisplay(
        amount,
        row.statement_currency,
        "en-IN",
      ),
      detail: `${cash(amount, row.statement_currency)} · ${state}${row.due_date ? ` · due ${dayLabel(row.due_date)}` : ""} · statement ${dayLabel(row.statement_date)}`,
      source: "Atlas card statements" + (paid ? " and ledger" : ""),
      attention:
        paid || !isPositiveMoney(amount)
          ? "info"
          : row.due_date && row.due_date < today
            ? "urgent"
            : "upcoming",
    });
  }
  return result(
    items,
    ...(query.mode === "total"
      ? [
          `Latest positive statement dues without a matched posted payment: ${sumByCurrency(verified) || "none found"}.`,
        ]
      : []),
    "Imported statements and Atlas ledger records only. The current issuer balance and unmatched payments are unverified.",
  );
}

async function obligations(query: AtlasQuery, today: string) {
  const checkStatus = query.mode === "status";
  const startDate = checkStatus || query.through < today ? query.from : null;
  const rows = await allRows((start, end) => {
    const filter = ledger()
      .in("kind", ["expense", "transfer"])
      .in("status", checkStatus ? ["pending", "posted"] : ["pending"])
      .lte("occurred_on", query.through);
    if (startDate) filter.gte("occurred_on", startDate);
    return filter.order("id").range(start, end);
  });
  return result(
    rows
      .filter((row) => matches(query.keyword, row.payee))
      .map((row) => ({
        key: row.id,
        label: row.payee || "Ledger entry",
        date: row.occurred_on,
        detail: `${cash(dbNumberToMoney(row.amount), row.currency_code)} · ${row.status === "posted" ? "Posted" : row.occurred_on < today ? "Past planned date" : "Pending"} · ${dayLabel(row.occurred_on)}`,
        source: "Atlas cash-flow ledger",
        attention:
          row.status === "posted"
            ? "info"
            : row.occurred_on < today
              ? "urgent"
              : "action",
      })),
    "Ledger dates are planned dates. Imported card statement due dates are tracked separately.",
  );
}

async function property(query: AtlasQuery) {
  if (query.tool === "assets") {
    const rows = await listAssets();
    return result(
      rows
        .filter((row) => matches(query.keyword, row.name))
        .map((row) => ({
          key: row.id,
          label: row.name,
          source: "Atlas assets",
          detail: row.acquisitionCost
            ? cash(row.acquisitionCost, row.currencyCode) +
              " · recorded acquisition cost"
            : "No acquisition cost recorded",
        })),
      ...(rows.length >= 1000 ? ["Asset coverage may be incomplete."] : []),
    );
  }
  const rows = await listLiabilities();
  return result(
    rows
      .filter(
        (row) =>
          matches(query.keyword, row.name) &&
          (query.mode !== "upcoming" ||
            (row.dueOn &&
              row.dueOn >= query.from &&
              row.dueOn <= query.through)),
      )
      .map((row) => ({
        key: row.id,
        label: row.name,
        date: row.dueOn ?? undefined,
        detail: `${row.originalAmount ? cash(row.originalAmount, row.currencyCode) + " original amount" : "Amount unavailable"}${row.dueOn ? " · recorded due date " + dayLabel(row.dueOn) : ""} · payment status unverified`,
        source: "Atlas liabilities",
        attention: row.dueOn ? "upcoming" : "info",
      })),
    ...(rows.length >= 1000 ? ["Liability coverage may be incomplete."] : []),
  );
}

function reminder(
  date: string,
  time: string | null,
  enabled: boolean,
  days: number,
  hours?: number | null,
) {
  if (!enabled) return "";
  if (hours != null && time) {
    const instant = new Date(
      Date.parse(`${date}T${time.slice(0, 5)}:00+05:30`) - hours * 3600000,
    );
    return (
      " · reminder " +
      new Intl.DateTimeFormat("en-IN", {
        timeZone: "Asia/Kolkata",
        dateStyle: "medium",
        timeStyle: "short",
      }).format(instant) +
      " IST"
    );
  }
  return ` · reminder ${dayLabel(shiftDay(date, -days))} IST`;
}

async function calendar(query: AtlasQuery) {
  const db = createServiceClient();
  const responses = await Promise.allSettled([
    allRows((start, end) =>
      db
        .from("calendar_events")
        .select(
          "id, title, tag, people, start_date, end_date, start_time, end_time, remind_enabled, remind_lead_days, remind_lead_hours",
        )
        .eq("user_id", OWNER_USER_ID)
        .lte("start_date", query.through)
        .gte("end_date", query.from)
        .order("id")
        .range(start, end),
    ),
    allRows((start, end) =>
      db
        .from("trips")
        .select(
          "id, destination, traveler_names, start_date, end_date, remind_enabled, remind_lead_days",
        )
        .eq("user_id", OWNER_USER_ID)
        .lte("start_date", query.through)
        .gte("end_date", query.from)
        .order("id")
        .range(start, end),
    ),
    listRecurringCalendarEvents(),
  ]);
  const [events, trips, rules] = responses;
  const notes = responses.flatMap((entry, index) =>
    entry.status === "rejected"
      ? [
          `${["Calendar events", "Trips", "Recurring calendar"][index]} unavailable.`,
        ]
      : [],
  );
  const items: AtlasItem[] = [];
  const add = (
    key: string,
    label: string,
    start: string,
    end: string,
    time: string | null,
    people: string[],
    source: string,
    action: boolean,
    notification = "",
  ) => {
    if (
      !matches(query.keyword, label) ||
      !matches(query.person, ...people) ||
      start > query.through ||
      end < query.from ||
      (query.mode === "reminders" && !notification)
    )
      return;
    const displayDate =
      start === end ? dayLabel(start) : `${dayLabel(start)}–${dayLabel(end)}`;
    items.push({
      key,
      label,
      date: start,
      time: time?.slice(0, 5),
      calendarPeople: people,
      detail: `${displayDate}${time ? ` · ${time.slice(0, 5)} IST` : ""}${people.length ? ` · ${people.join(", ")}` : ""}${notification}`,
      identity: normalize(label),
      source,
      attention: action ? "action" : "upcoming",
    });
  };
  if (events.status === "fulfilled")
    for (const row of events.value)
      add(
        row.id,
        row.title,
        row.start_date,
        row.end_date,
        row.start_time,
        row.people,
        "Atlas calendar",
        row.tag === "action",
        reminder(
          row.start_date,
          row.start_time,
          row.remind_enabled,
          row.remind_lead_days,
          row.remind_lead_hours,
        ),
      );
  if (trips.status === "fulfilled")
    for (const row of trips.value)
      add(
        row.id,
        row.destination,
        row.start_date,
        row.end_date,
        null,
        row.traveler_names,
        "Atlas trips",
        false,
        reminder(
          row.start_date,
          null,
          row.remind_enabled,
          row.remind_lead_days,
        ),
      );
  if (rules.status === "fulfilled") {
    if (rules.value.length >= 1000)
      notes.push("Recurring calendar coverage may be incomplete.");
    const byId = new Map(rules.value.map((rule) => [rule.id, rule]));
    for (const row of expandRecurringOccurrences(
      rules.value,
      query.from,
      query.through,
    )) {
      const rule = byId.get(row.ruleId);
      add(
        row.key,
        row.title,
        row.date,
        row.date,
        row.startTime,
        row.people,
        "Atlas recurring calendar",
        false,
        rule
          ? reminder(
              row.date,
              row.startTime,
              rule.remindEnabled,
              rule.remindLeadDays,
              rule.remindLeadHours,
            )
          : "",
      );
    }
  }
  for (const row of buildSchoolCalendarItems())
    add(
      `school:${row.person}:${row.startDate}:${row.title}`.slice(0, 160),
      row.title,
      row.startDate,
      row.endDate,
      null,
      [row.person],
      "Atlas school calendar",
      row.tag === "action",
    );
  if (query.mode === "reminders")
    notes.push(
      "Reminder times reflect configured settings. Delivery and task completion are separate.",
    );
  return result(items, ...notes);
}

const schoolSections = new Map<string, AtlasItem["attention"]>([
  ["Actions for parents", "action"],
  ["Parent action required", "action"],
  ["Student action required", "action"],
  ["Upcoming events", "upcoming"],
  ["School updates", "info"],
  ["General notifications", "info"],
]);

async function school(query: AtlasQuery, now: Date) {
  const today = indiaDay(now);
  const { data, error } = await createServiceClient()
    .from("school_mail_reports")
    .select("window_end, status, report")
    .eq("user_id", OWNER_USER_ID)
    .gte("window_end", schoolReportHistoryStart(now))
    .lte("window_end", now.toISOString())
    .order("window_end", { ascending: false });
  if (error) throw error;
  const items: AtlasItem[] = [];
  const seen = new Set<string>();
  const notes = [
    "School Mails is saved digest history. An item in a digest does not establish whether it is still pending.",
  ];
  let older = false;
  for (const row of data) {
    const day = indiaDay(new Date(row.window_end));
    if (day > query.through) continue;
    // Upcoming deadlines may be announced before the requested period.
    if (day < query.from && query.through < today) continue;
    if (day < query.from) older = true;
    if (!row.report) {
      notes.push(`School digest unavailable for ${dayLabel(day)}.`);
      continue;
    }
    let section: AtlasItem["attention"];
    for (const [index, line] of row.report.split("\n").entries()) {
      const text = line.trim().replace(/^\*\*|\*\*$/g, "");
      if (!/^[•-]\s/.test(text)) {
        if (text) section = schoolSections.get(text);
        if (/^Needs manual review/i.test(text))
          notes.push(
            `Saved School Mails digest for ${dayLabel(day)} flagged incomplete content.`,
          );
        continue;
      }
      if (!section || (query.mode === "upcoming" && section === "info"))
        continue;
      const label = text
        .replace(/^[•-]\s*/, "")
        .replace(/\s+\[[^\]]*#\d+\]$/i, "")
        .replace(/\s+—\s+(?:Yahoo|Gmail)\b.*$/i, "");
      if (!matches(query.keyword, label) || seen.has(normalize(label)))
        continue;
      const dates = [...explicitDates(label)];
      const times = [...explicitTimes(label)];
      if (
        query.mode === "upcoming" &&
        dates.length &&
        dates.every((date) => date < query.from || date > query.through)
      )
        continue;
      const date = dates.length === 1 ? dates[0] : undefined;
      const time = times.length === 1 ? times[0] : undefined;
      const name = date
        ? /^(.{12,90}?)\s+[–—-]\s+/.exec(label)?.[1]
        : undefined;
      seen.add(normalize(label));
      items.push({
        key: `${row.window_end}:${index}`,
        label: label.slice(0, 160),
        detail: label,
        source: `School Mails digest · ${dayLabel(day)}`,
        attention: section,
        date,
        time,
        identity: name ? normalize(name) : undefined,
      });
    }
  }
  if (!data.length)
    notes.push("No saved school digest is available within retention.");
  if (older)
    notes.push(
      "Earlier retained notices were included because they may announce upcoming dates.",
    );
  if (query.from < indiaDay(new Date(schoolReportHistoryStart(now))))
    notes.push("School Mail history is retained for ten days.");
  return result(items, ...notes);
}

async function activities(query: AtlasQuery) {
  const db = createServiceClient();
  const [rules, logs] = await Promise.all([
    listAhaanaActivities(),
    allRows((start, end) =>
      db
        .from("ahaana_activity_logs")
        .select("activity_id, occurrence_date, completed_at")
        .eq("user_id", OWNER_USER_ID)
        .gte("occurrence_date", query.from)
        .lte("occurrence_date", query.through)
        .order("id")
        .range(start, end),
    ),
  ]);
  const logged = new Set(
    logs
      .filter((row) => row.completed_at)
      .map((row) => `${row.activity_id}-${row.occurrence_date}`),
  );
  return result(
    expandAhaanaOccurrences(
      rules.filter((row) => row.active),
      query.from,
      query.through,
    )
      .filter((row) => matches(query.keyword, row.title))
      .map((row) => ({
        key: row.key,
        label: row.title,
        date: row.date,
        time: row.startTime,
        identity: normalize(row.title),
        detail: `${dayLabel(row.date)} · ${row.startTime} IST · ${logged.has(row.key) ? "Completion logged" : "Scheduled"}`,
        source: "Atlas Ahaana activities",
        attention: logged.has(row.key) ? "info" : "upcoming",
      })),
    ...(rules.length >= 1000
      ? ["Activity schedule coverage may be incomplete."]
      : []),
  );
}

async function balances(query: AtlasQuery) {
  const [accounts, rows] = await Promise.all([
    listAccounts(),
    allRows((start, end) =>
      ledger().eq("status", "posted").order("id").range(start, end),
    ),
  ]);
  const selected = accounts.filter(
    (row) => query.tool === "net-worth" || matches(query.keyword, row.name),
  );
  const totals = new Map(selected.map((row) => [row.id, row.openingBalance]));
  const add = (id: string | null, amount: Money) => {
    if (id && totals.has(id)) totals.set(id, addMoney(totals.get(id)!, amount));
  };
  for (const row of rows) {
    const amount = dbNumberToMoney(row.amount);
    if (row.kind === "income") add(row.account_id, amount);
    if (row.kind === "expense" || row.kind === "transfer")
      add(row.account_id, subtractMoney(ZERO, amount));
    if (row.kind === "transfer") add(row.transfer_account_id, amount);
  }
  if (query.tool === "accounts")
    return result(
      selected.map((row) => ({
        key: row.id,
        label: row.name,
        detail: cash(totals.get(row.id)!, row.currencyCode),
        source: "Atlas posted account ledger",
      })),
      ...(accounts.length >= 1000
        ? ["Account coverage may be incomplete."]
        : []),
    );
  const [assets, liabilities] = await Promise.all([
    listAssets(),
    listLiabilities(),
  ]);
  if (
    assets.length >= 1000 ||
    liabilities.length >= 1000 ||
    accounts.length >= 1000
  )
    throw new Error("Net worth data could not be retrieved in full");
  const values: [string, Money][] = accounts.map((row) => [
    row.currencyCode,
    totals.get(row.id)!,
  ]);
  for (const row of assets)
    if (!row.accountId && row.acquisitionCost)
      values.push([row.currencyCode, row.acquisitionCost]);
  for (const row of liabilities)
    if (!row.accountId && row.originalAmount)
      values.push([row.currencyCode, subtractMoney(ZERO, row.originalAmount)]);
  return result(
    [
      {
        key: "net",
        label: "Atlas net worth",
        detail: sumByCurrency(values) || "No balances recorded",
        source: "Atlas accounts, assets and liabilities",
      },
    ],
    "Standalone assets and liabilities use recorded values. No live prices or currency conversion.",
  );
}

async function directory(query: AtlasQuery) {
  if (query.tool === "categories") {
    const rows = await listAtlasCategories();
    return result(
      rows
        .filter((row) => matches(query.keyword, row.categoryName))
        .map((row) => ({
          key: row.id,
          label: row.categoryName,
          source: "Atlas categories",
          detail: "Active category",
        })),
    );
  }
  const db = createServiceClient();
  const rows = await allRows((start, end) =>
    db
      .from("merchants")
      .select("id, merchant_name, display_name, merchant_type")
      .eq("user_id", OWNER_USER_ID)
      .eq("active", true)
      .order("id")
      .range(start, end),
  );
  return result(
    rows
      .filter((row) =>
        matches(query.keyword, row.merchant_name, row.display_name),
      )
      .map((row) => ({
        key: row.id,
        label: row.display_name || row.merchant_name,
        source: "Atlas merchant dictionary",
        detail: row.merchant_type || "Merchant",
      })),
  );
}

const readers = {
  cards,
  rewards: cards,
  spending,
  "card-spending": cardSpending,
  obligations,
  assets: property,
  liabilities: property,
  calendar,
  school: (query: AtlasQuery, _today: string, now: Date) => school(query, now),
  activities,
  "net-worth": balances,
  accounts: balances,
  merchants: directory,
  categories: directory,
} satisfies Record<
  AtlasQuery["tool"],
  (query: AtlasQuery, today: string, now: Date) => Promise<AtlasResult>
>;

export function readAtlas(query: AtlasQuery, now: Date) {
  return readers[query.tool](query, indiaDay(now), now);
}
