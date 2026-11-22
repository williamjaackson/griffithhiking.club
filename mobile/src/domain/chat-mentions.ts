import type { MemberSummary } from "./club.ts";
export function mentionedPeople(
  text: string,
  people: MemberSummary[],
): MemberSummary[] {
  return people
    .filter(
      (person, index) =>
        text.includes(`@${person.name}`) &&
        people.findIndex((other) => other.id === person.id) === index,
    )
    .slice(0, 10);
}
export function mentionQuery(text: string, cursor: number) {
  const before = text.slice(0, cursor);
  const match = /(?:^|\s)@([^@\n]{0,50})$/.exec(before);
  return match
    ? { query: match[1], start: cursor - match[1].length - 1, end: cursor }
    : null;
}
export function insertMention(
  text: string,
  range: { start: number; end: number },
  person: MemberSummary,
) {
  return (
    text.slice(0, range.start) + `@${person.name} ` + text.slice(range.end)
  );
}

export function mentionsEveryone(text: string) {
  return /(^|\s)@everyone(?=$|[\s.,!?;:()])/.test(text);
}
