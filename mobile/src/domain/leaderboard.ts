import type { MemberSummary } from "./club.ts";
export type LeaderboardEntry = MemberSummary & {
  rank: number;
  hikes: number;
  tied: boolean;
};
export interface Leaderboard {
  leaders: LeaderboardEntry[];
  self: LeaderboardEntry | null;
}
export function leaderboardPosition(
  entry: LeaderboardEntry | null | undefined,
) {
  return entry
    ? `You are ${entry.tied ? "joint " : ""}#${entry.rank} on the leaderboard`
    : "View leaderboard";
}
