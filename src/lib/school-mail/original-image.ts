import "server-only";
import { createHash } from "node:crypto";
import { schoolDateWindow } from "./date-window";
import { schoolMailAccounts } from "./server";
import { readSchoolMailbox } from "./reader";

export interface OriginalImageSelection {
  provider: "gmail" | "yahoo";
  day: string;
  messageId: string;
  image: number;
  digest: string;
}

/** Fetches only from configured accounts and the existing school-sender filter.
 * No URL, mailbox credentials or arbitrary IMAP command comes from the client.
 * The full stable message identity includes folder/UIDVALIDITY/UID.
 */
async function sourceMessages(
  selection: Pick<OriginalImageSelection, "provider" | "day">,
) {
  const window = schoolDateWindow(selection.day);
  const account = schoolMailAccounts().find(
    (a) => a.provider === selection.provider,
  );
  if (!account?.email || !account.password)
    throw new Error("Mailbox unavailable");
  const result = await readSchoolMailbox(account, "read", undefined, window);
  return result.messages;
}
export async function originalSchoolImageCatalog(
  selection: Pick<OriginalImageSelection, "provider" | "day">,
) {
  return (await sourceMessages(selection)).map((mail) => ({
    id: mail.id,
    subject: mail.subject,
    images: (mail.images ?? []).map((image, index) => ({
      image: index + 1,
      digest: createHash("sha256").update(image.data).digest("hex"),
      bytes: Buffer.byteLength(image.data, "base64"),
      width: image.width,
      height: image.height,
      mimeBytes: image.mimeBytes,
    })),
    notes: mail.imageNotes,
  }));
}
export async function originalSchoolImage(selection: OriginalImageSelection) {
  const message = (await sourceMessages(selection)).find(
    (mail) => mail.id === selection.messageId,
  );
  const image = message?.images?.[selection.image - 1];
  return image &&
    createHash("sha256").update(image.data).digest("hex") === selection.digest
    ? image
    : null;
}
