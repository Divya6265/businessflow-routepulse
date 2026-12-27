import { createZodDto } from 'nestjs-zod';
import { ChangePlanSchema } from '@workspace/shared';

export class ChangePlanDto extends createZodDto(ChangePlanSchema) {}
