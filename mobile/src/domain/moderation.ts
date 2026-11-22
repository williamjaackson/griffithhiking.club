export const reportReasons = [
  "Harassment or bullying",
  "Hate or threats",
  "Sexual or graphic content",
  "Privacy or safety",
  "Spam or other abuse",
] as const;

export type ReportKind = "message" | "gallery";
export type ModerationDecision = "dismiss" | "approve" | "remove" | "suspend";
export type ReviewMedia = {
  bucket: "club-photos" | "event-gallery";
  original: string;
  preview: string;
};
export type ReviewCase = {
  id: string;
  kind: ReportKind | "chat_upload" | "gallery_upload";
  reason: string;
  author: string | null;
  excerpt: string | null;
  createdAt: string;
  media: ReviewMedia[];
};
export type ModerationQueue = {
  items: ReviewCase[];
  suspensions: { id: string; name: string }[];
};
