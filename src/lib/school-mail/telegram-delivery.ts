import { schoolDigestHtml } from "./telegram-digest";

/** One confirmed Bot API send. Caller persists the durable delivery claim and
 * treats every thrown error as uncertain, without automatically retrying. */
export async function sendSchoolReportPart(
  botToken: string,
  target: string,
  title: string,
  body: string,
  fetcher: typeof fetch = fetch,
): Promise<string> {
  if (!botToken || !target || body.length > 1600 || title.length > 100)
    throw new Error("Invalid report delivery configuration");
  const response = await fetcher(
    `https://api.telegram.org/bot${botToken}/sendMessage`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(10000),
      body: JSON.stringify({
        chat_id: target,
        ...(title
          ? { text: schoolDigestHtml(title, body), parse_mode: "HTML" }
          : { text: body }),
        link_preview_options: { is_disabled: true },
      }),
    },
  );
  if (!response.ok) throw new Error("Telegram delivery failed");
  const data = await response.json();
  if (data.ok !== true || !Number.isInteger(data.result?.message_id))
    throw new Error("Telegram did not confirm delivery");
  return String(data.result.message_id);
}
