import { createZodDto } from 'nestjs-zod';
import {
  CreateCompanySchema,
  SwitchCompanySchema,
  UpdateCompanySchema,
} from '@workspace/shared';

export class CreateCompanyDto extends createZodDto(CreateCompanySchema) {}
export class UpdateCompanyDto extends createZodDto(UpdateCompanySchema) {}
export class SwitchCompanyDto extends createZodDto(SwitchCompanySchema) {}
