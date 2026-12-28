import { z } from "zod";

const season = z.enum(["Fall", "Winter", "Spring", "Summer"]);

export const prereqExprSchema: z.ZodType<unknown> = z.lazy(() =>
  z.union([
    z.string().min(1),
    z.object({ all: z.array(prereqExprSchema) }),
    z.object({ any: z.array(prereqExprSchema) }),
  ]),
);

export const courseSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  units: z.number().positive(),
  prerequisites: prereqExprSchema.nullable(),
  corequisites: z.array(z.string()),
  offered: z.array(season).min(1).nullable(),
  offeredSource: z
    .enum(["tentative-schedule", "historical-pattern"])
    .nullable()
    .optional(),
  offeredYear: z.string().min(1).nullable().optional(),
  unverified: z.boolean().optional(),
  notes: z.string().nullable().optional(),
});

export const requirementGroupSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  kind: z.enum(["required", "choose"]),
  chooseCount: z.number().int().positive().nullable(),
  chooseUnits: z.number().positive().nullable(),
  courseIds: z.array(z.string()),
  placeholderLabel: z.string().nullable(),
  notes: z.string().nullable().optional(),
  unverified: z.boolean().optional(),
  alternativeSet: z.string().nullable().optional(),
  alternativeOption: z.string().nullable().optional(),
});

export const sourceSchema = z.object({
  label: z.string().min(1),
  url: z.string().url(),
});

export const majorSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  name: z.string().min(1),
  degree: z.string().min(1),
  department: z.string().min(1),
  catalogYear: z.string().min(1),
  totalUnits: z.number().positive().nullable(),
  sources: z.array(sourceSchema).min(1),
  lastVerified: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  notes: z.array(z.string()),
  todos: z.array(z.string()),
  courses: z.array(courseSchema),
  requirementGroups: z.array(requirementGroupSchema),
  suggestedPlan: z
    .array(
      z.object({
        year: z.number().int().positive(),
        term: season,
        courseIds: z.array(z.string()),
      }),
    )
    .optional(),
});

export const geSchema = z.object({
  catalogYear: z.string(),
  sources: z.array(sourceSchema).min(1),
  lastVerified: z.string(),
  notes: z.array(z.string()),
  todos: z.array(z.string()),
  requirementGroups: z.array(requirementGroupSchema),
});

export const technicalBreadthSchema = z.object({
  unitsRequired: z.number().positive(),
  coursesRequired: z.number().int().positive(),
  catalogYear: z.string(),
  sources: z.array(sourceSchema).min(1),
  lastVerified: z.string(),
  notes: z.array(z.string()),
  todos: z.array(z.string()),
  areas: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      courseIds: z.array(z.string()),
      notes: z.string().nullable().optional(),
    }),
  ),
});
