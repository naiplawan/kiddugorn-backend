import { z } from "zod";

// Answer value enum
export const answerValueSchema = z.enum(["yes", "maybe", "no"]);

// Date option schema for creation
export const dateOptionCreateSchema = z.object({
  label: z.string().min(1, "ต้องระบุชื่อตัวเลือก").max(100, "ชื่อตัวเลือกยาวเกินไป"),
});

// Create event schema
export const createEventSchema = z.object({
  title: z
    .string()
    .min(1, "ต้องระบุชื่อกิจกรรม")
    .max(100, "ชื่อกิจกรรมยาวเกินไป"),
  description: z.string().max(500, "คำอธิบายยาวเกินไป").optional(),
  deadline: z.string().datetime().optional().nullable(),
  creatorName: z
    .string()
    .min(1, "ต้องระบุชื่อผู้สร้าง")
    .max(50, "ชื่อผู้สร้างยาวเกินไป")
    .optional(),
  creatorEmail: z
    .string()
    .email("รูปแบบอีเมลไม่ถูกต้อง")
    .max(100, "อีเมลยาวเกินไป")
    .optional()
    .nullable()
    .or(z.literal("")),
  location: z
    .string()
    .max(200, "สถานที่ยาวเกินไป")
    .optional(),
  dateOptions: z
    .array(dateOptionCreateSchema)
    .min(1, "ต้องมีอย่างน้อย 1 ตัวเลือก")
    .max(50, "มีตัวเลือกได้สูงสุด 50 ตัว"),
});

// Update event schema
export const updateEventSchema = z.object({
  title: z.string().min(1).max(100).optional(),
  description: z.string().max(500).optional().nullable(),
  deadline: z.string().datetime().optional().nullable(),
  location: z.string().max(200).optional(),
});

// Fix date schema
export const fixDateSchema = z.object({
  fixedDateIds: z.array(z.string()).min(1, "ต้องเลือกอย่างน้อย 1 วัน"),
});

// Lock event schema
export const lockEventSchema = z.object({
  locked: z.boolean(),
});

// Types
export type CreateEventInput = z.infer<typeof createEventSchema>;
export type UpdateEventInput = z.infer<typeof updateEventSchema>;
export type FixDateInput = z.infer<typeof fixDateSchema>;
export type LockEventInput = z.infer<typeof lockEventSchema>;
export type AnswerValue = z.infer<typeof answerValueSchema>;
