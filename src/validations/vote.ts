import { z } from "zod";
import { answerValueSchema } from "./event";

// Answer schema
export const answerSchema = z.object({
  dateOptionId: z.string(),
  value: answerValueSchema,
});

// Create vote schema
export const createVoteSchema = z.object({
  name: z
    .string()
    .min(1, "ต้องระบุชื่อ")
    .max(50, "ชื่อยาวเกินไป")
    .trim(),
  answers: z
    .array(answerSchema)
    .min(1, "ต้องตอบอย่างน้อย 1 ตัวเลือก"),
});

// Update vote schema
export const updateVoteSchema = z.object({
  name: z.string().min(1).max(50).trim().optional(),
  answers: z.array(answerSchema).min(1).optional(),
});

// Types
export type CreateVoteInput = z.infer<typeof createVoteSchema>;
export type UpdateVoteInput = z.infer<typeof updateVoteSchema>;
export type AnswerInput = z.infer<typeof answerSchema>;
