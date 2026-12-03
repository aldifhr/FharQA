import { z } from "zod";

export const projectFormSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Project name needs at least 2 characters")
    .max(60, "Project name is too long"),
  slug: z
    .string()
    .trim()
    .max(48, "Slug is too long")
    .regex(/^[a-z0-9-]*$/i, "Use lowercase letters, numbers and dashes only")
    .optional(),
  description: z.string().trim().max(300).optional(),
  rootPath: z.string().trim().max(500).optional(),
});

export function firstIssue(error: z.ZodError): string {
  return error.issues[0]?.message ?? "Invalid input";
}

export function text(form: FormData, key: string): string {
  const value = form.get(key);
  return typeof value === "string" ? value : "";
}
