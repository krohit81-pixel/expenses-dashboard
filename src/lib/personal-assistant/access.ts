import "server-only";
import { serverEnv } from "@/lib/env/server";

export function isAssistantChat(chatId: number) {
  const configured = serverEnv.PERSONAL_ASSISTANT_CHAT_ID;
  return Boolean(
    configured && /^-\d+$/.test(configured) && configured === String(chatId),
  );
}

export function isAssistantUser(userId?: number, isBot?: boolean) {
  const configured = serverEnv.PERSONAL_ASSISTANT_USER_ID;
  return Boolean(
    isBot === false &&
    configured &&
    /^[1-9]\d*$/.test(configured) &&
    configured === String(userId),
  );
}
