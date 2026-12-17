export const EVENT_CATEGORIES = [
  'CONCERT',
  'THEATER',
  'SPORTS',
  'CULTURAL',
  'CONFERENCE',
  'OTHER',
] as const;
export type EventCategory = (typeof EVENT_CATEGORIES)[number];
