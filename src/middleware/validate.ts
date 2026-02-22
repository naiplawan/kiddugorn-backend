import type { Request, Response, NextFunction } from "express";
import type { AnyZodObject, ZodError } from "zod";
import { sendError, ErrorCodes } from "../lib/utils";

// Validate request body with Zod schema
export function validate(schema: AnyZodObject) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      await schema.parseAsync(req.body);
      next();
    } catch (error) {
      const zodError = error as ZodError;
      const details = zodError.errors.map((err) => ({
        field: err.path.join("."),
        message: err.message,
      }));
      sendError(res, ErrorCodes.VALIDATION_ERROR, 400, details);
    }
  };
}

// Validate query params with Zod schema
export function validateQuery(schema: AnyZodObject) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      await schema.parseAsync(req.query);
      next();
    } catch (error) {
      const zodError = error as ZodError;
      const details = zodError.errors.map((err) => ({
        field: err.path.join("."),
        message: err.message,
      }));
      sendError(res, ErrorCodes.VALIDATION_ERROR, 400, details);
    }
  };
}

// Validate path params with Zod schema
export function validateParams(schema: AnyZodObject) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      await schema.parseAsync(req.params);
      next();
    } catch (error) {
      const zodError = error as ZodError;
      const details = zodError.errors.map((err) => ({
        field: err.path.join("."),
        message: err.message,
      }));
      sendError(res, ErrorCodes.VALIDATION_ERROR, 400, details);
    }
  };
}
