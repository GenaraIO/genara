import { IsString, ValidateIf, IsArray, IsObject, ValidateNested } from 'class-validator';
import { AccessView } from './access-view.dto';
import { Type } from 'class-transformer';


export class DatabaseView {
  kind: unknown;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  engine?: string;
  @ValidateIf((_object, value) => value !== undefined)
  tables?: unknown;
  id: unknown;
  name: unknown;
  description: unknown;
  createdAt: unknown;
  updatedAt: unknown;
  @Type(() => AccessView)
  @IsArray()
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  access: AccessView[];
  @ValidateIf((_object, value) => value !== undefined)
  validation?: unknown;
  @ValidateIf((_object, value) => value !== undefined)
  collections?: unknown;
}