import { z } from "zod";

export const notificationModules = ["tasks", "agenda", "obligations", "budgets", "shopping", "summaries"] as const;
export type NotificationModule = typeof notificationModules[number];
export type ReminderMode = "inherit" | "on" | "off";
export type ReminderRule = {
  id: string; ruleKey: string; scopeType: "module" | "record" | "occurrence" | "period"; scopeKey: string;
  module: NotificationModule; noticeType: string; entityType: string | null; entityId: string | null;
  occurrenceKey: string | null; periodKey: string | null; anchor: string; offsetMinutes: number;
  alertTime: string | null; internalMode: ReminderMode; enabled: boolean; condition: Record<string, unknown>;
};
export type NoticeCandidate = {
  eventKey: string; module: NotificationModule; noticeType: string; entityType: string; entityId: string; occurrenceKey: string;
  ruleKey: string; title: string; body: string; scheduledAt: number;
};
export type NotificationSettings = {
  internalEnabled: boolean; timezone: string; allDayAlertTime: string; quietStart: string | null; quietEnd: string | null;
  dailySummaryEnabled: boolean; dailySummaryTime: string; weeklySummaryEnabled: boolean; weeklySummaryWeekday: number;
  weeklySummaryTime: string; activatedAt: number; updatedAt: number;
};

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
export const ruleInputSchema = z.object({
  scopeType: z.enum(["module", "record", "occurrence", "period"]),
  module: z.enum(notificationModules), noticeType: z.string().min(1).max(40),
  entityType: z.string().max(40).nullable().optional(), entityId: z.string().max(160).nullable().optional(),
  occurrenceKey: z.string().max(40).nullable().optional(), periodKey: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).nullable().optional(),
  anchor: z.enum(["start", "scheduled", "due", "payment", "period_end"]), offsetMinutes: z.number().int().min(0).max(525_600),
  alertTime: time.nullable().optional(), internalMode: z.enum(["inherit", "on", "off"]).default("inherit"),
  enabled: z.boolean().default(true), condition: z.record(z.string(), z.unknown()).default({}),
}).strict();

export const settingsPatchSchema = z.object({
  timezone: z.string().min(1).max(80).optional(), allDayAlertTime: time.optional(),
  quietStart: time.nullable().optional(), quietEnd: time.nullable().optional(), internalEnabled: z.boolean().optional(),
  dailySummaryEnabled: z.boolean().optional(), dailySummaryTime: time.optional(),
  weeklySummaryEnabled: z.boolean().optional(), weeklySummaryWeekday: z.number().int().min(1).max(7).optional(), weeklySummaryTime: time.optional(),
}).strict().refine(value => Object.keys(value).length > 0);

export const baselineReminders: Record<string, Array<{ anchor: string; offsetMinutes: number; internalMode: ReminderMode; enabled: boolean; condition?: Record<string, unknown> }>> = {
  "tasks:start": [{ anchor: "start", offsetMinutes: 0, internalMode: "on", enabled: true }],
  "tasks:scheduled": [{ anchor: "scheduled", offsetMinutes: 0, internalMode: "on", enabled: true }],
  "tasks:due": [{ anchor: "due", offsetMinutes: 0, internalMode: "on", enabled: true }],
  "agenda:start": [{ anchor: "start", offsetMinutes: 0, internalMode: "on", enabled: true }],
  "obligations:due": [{ anchor: "payment", offsetMinutes: 0, internalMode: "on", enabled: true }],
  "shopping:pending": [{ anchor: "due", offsetMinutes: 0, internalMode: "on", enabled: true }],
  "budgets:threshold": [
    { anchor: "period_end", offsetMinutes: 0, internalMode: "on", enabled: true, condition: { thresholdPct: 80 } },
    { anchor: "period_end", offsetMinutes: 0, internalMode: "on", enabled: true, condition: { thresholdPct: 100 } },
  ],
  "summaries:daily": [{ anchor: "period_end", offsetMinutes: 0, internalMode: "on", enabled: true }],
  "summaries:weekly": [{ anchor: "period_end", offsetMinutes: 0, internalMode: "on", enabled: true }],
};

export function reminderSlot(rule: Pick<ReminderRule, "anchor" | "offsetMinutes" | "condition">) {
  return `${rule.anchor}|${rule.offsetMinutes}|${JSON.stringify(rule.condition || {})}`;
}
export function defaultScopeKey(module: NotificationModule, noticeType: string) { return `module:${module}:${noticeType}`; }
export function recordScopeKey(entityType: string, entityId: string, noticeType: string, occurrenceKey = "", periodKey = "") {
  return `record:${entityType}:${entityId}:${noticeType}:${occurrenceKey}:${periodKey}`;
}
