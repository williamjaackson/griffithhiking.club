import { mergeMessages, type ChatHistory } from "./chat.ts";
// Refresh a contiguous loaded range. An anchored range must not silently merge
// in the newest page, which would hide a gap in the conversation.
export async function refreshMessageRange(
  page: (before?: number) => Promise<ChatHistory>,
  previous: ChatHistory | null,
  anchored: boolean,
  current: () => boolean,
): Promise<{ data: ChatHistory; hasOlder: boolean } | null> {
  const before =
    anchored && previous?.messages.length
      ? previous.messages[0].seq + 1
      : undefined;
  const latest = await page(before);
  if (!current()) return null;
  let messages = latest.messages;
  let hasOlder = messages.length === 50;
  const oldest = previous?.messages.at(-1)?.seq;
  while (hasOlder && oldest !== undefined && messages.at(-1)!.seq > oldest) {
    const next = await page(messages.at(-1)!.seq);
    if (!current()) return null;
    const bottom = messages.at(-1)!.seq;
    if (next.messages.length && next.messages.at(-1)!.seq >= bottom)
      throw new Error("Message pagination did not advance.");
    messages = mergeMessages(messages, next.messages);
    hasOlder = next.messages.length === 50;
  }
  return { data: { ...latest, messages }, hasOlder };
}
