import { Injectable, PipeTransform } from '@nestjs/common';
import { z } from 'zod';
import { AppError } from '../filters/all-exceptions.filter';

const UuidSchema = z.string().uuid();

@Injectable()
export class ParseUuidPipe implements PipeTransform<string, string> {
  transform(value: string): string {
    const parsed = UuidSchema.safeParse(value);
    if (!parsed.success) {
      throw new AppError('VALIDATION_ERROR', 422, 'Invalid UUID identifier.', [
        { message: 'Expected a valid UUID', code: 'invalid_uuid' },
      ]);
    }
    return parsed.data;
  }
}
