import {
  PipeTransform,
  Injectable,
  BadRequestException,
} from '@nestjs/common';
import { ZodObject, ZodError } from 'zod';
import { ErrorCodes } from '../constants/errors';

@Injectable()
export class ZodParamsValidationPipe implements PipeTransform {
  constructor(private schema: ZodObject<any>) {}

  transform(value: unknown) {
    try {
      return this.schema.parse(value);
    } catch (error) {
      const zodError = error as ZodError;
      const details = zodError.errors.map((err) => ({
        field: err.path.join('.'),
        message: err.message,
      }));

      throw new BadRequestException({
        code: ErrorCodes.VALIDATION_ERROR,
        details,
      });
    }
  }
}

export function createZodParamsValidationPipe(schema: ZodObject<any>) {
  return new ZodParamsValidationPipe(schema);
}
