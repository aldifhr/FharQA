import { v } from "convex/values";

export const testPlanStatus = v.union(
  v.literal("draft"),
  v.literal("active"),
  v.literal("completed"),
  v.literal("archived"),
);

export type TestPlanStatus =
  | "draft"
  | "active"
  | "completed"
  | "archived";
