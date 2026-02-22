import {
  PipeTransform,
  Injectable,
  ArgumentMetadata,
  BadRequestException,
} from '@nestjs/common';
import { ZodObject, ZodError } from 'zod';
import { ErrorCodes } from '../constants/errors';

@Injectable()
export class ZodValidationPipe implements PipeTransform {
  constructor(private schema: ZodObject<any>) {}

  transform(value: unknown, metadata: ArgumentMetadata) {
    if (metadata.type !== 'body') {
      return value;
    }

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

// Factory function to create validation pipes
export function createZodValidationPipe(schema: ZodObject<any>) {
  return new ZodValidationPipe(schema);
}
