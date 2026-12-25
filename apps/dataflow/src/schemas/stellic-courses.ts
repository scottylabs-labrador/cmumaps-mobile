import { z } from "zod";

export const STELLIC_COURSES_KEY = "stellic-courses.json";

export const STELLIC_ENTRY_PERSONAL_FIELDS = ["current"] as const;

export const STELLIC_COURSE_PERSONAL_FIELDS = [
  "is_registered",
  "registration_status",
  "semester",
  "year",
  "start_usem",
  "sub_semester",
] as const;

export const STELLIC_SECTION_PERSONAL_FIELDS = [
  "allow_drop",
  "allow_register",
  "has_student_permission",
  "is_eligible_for_drop",
  "is_eligible_for_swap",
  "show_warning",
] as const;

export const stellicTimingTimeSchema = z.looseObject({
  start: z.string().nullable().optional(),
  end: z.string().nullable().optional(),
  campus_timezone: z.string().nullable().optional(),
});

export const stellicTimingSchema = z.looseObject({
  time: stellicTimingTimeSchema.nullable().optional(),
  days: z.array(z.string()).optional(),
  building: z.string().nullable().optional(),
  room: z.string().nullable().optional(),
  start_date: z.string().nullable().optional(),
  end_date: z.string().nullable().optional(),
});

export const stellicSectionSchema = z.looseObject({
  id: z.number().int(),
  name: z.string().nullable().optional(),
  start_date: z.string().nullable().optional(),
  end_date: z.string().nullable().optional(),
  timings: z.array(stellicTimingSchema).optional(),
});

export const stellicSectionGroupSchema = z.looseObject({
  group_name: z.string(),
  sections: z.array(stellicSectionSchema),
});

export const stellicCourseMetadataSchema = z.looseObject({
  id: z.number().int(),
  code: z.string().min(1),
  name: z.string().nullable().optional(),
  units: z.number().nullable().optional(),
});

export const stellicCourseEntrySchema = z.looseObject({
  course: stellicCourseMetadataSchema,
  section_groups: z.array(stellicSectionGroupSchema),
});

function rejectPersonalFields(
  record: Record<string, unknown>,
  forbidden: readonly string[],
  basePath: PropertyKey[],
  ctx: z.RefinementCtx,
) {
  for (const field of forbidden) {
    if (Object.hasOwn(record, field)) {
      ctx.addIssue({
        code: "custom",
        path: [...basePath, field],
        message: `Personal Stellic field "${field}" must be stripped.`,
      });
    }
  }
}

export const stellicCoursesSchema = z
  .record(z.string().min(1), z.array(stellicCourseEntrySchema).min(1))
  .superRefine((courses, ctx) => {
    const entries = Object.entries(courses);
    if (entries.length === 0) {
      ctx.addIssue({
        code: "custom",
        path: [],
        message: "Stellic course snapshot must contain at least one course.",
      });
      return;
    }

    for (const [code, list] of entries) {
      for (const [entryIndex, entry] of list.entries()) {
        if (entry.course.code !== code) {
          ctx.addIssue({
            code: "custom",
            path: [code, entryIndex, "course", "code"],
            message: "Course code must match the enclosing key.",
          });
        }
        rejectPersonalFields(entry, STELLIC_ENTRY_PERSONAL_FIELDS, [code, entryIndex], ctx);
        rejectPersonalFields(
          entry.course,
          STELLIC_COURSE_PERSONAL_FIELDS,
          [code, entryIndex, "course"],
          ctx,
        );
        for (const [groupIndex, group] of entry.section_groups.entries()) {
          for (const [sectionIndex, section] of group.sections.entries()) {
            rejectPersonalFields(
              section,
              STELLIC_SECTION_PERSONAL_FIELDS,
              [code, entryIndex, "section_groups", groupIndex, "sections", sectionIndex],
              ctx,
            );
          }
        }
      }
    }
  });

export type StellicCourseEntry = z.infer<typeof stellicCourseEntrySchema>;
export type StellicCoursesSnapshot = z.infer<typeof stellicCoursesSchema>;
