import { IsString, ValidateIf, IsArray, IsObject, ValidateNested, IsInt, IsDate } from 'class-validator';
import { AccessView } from './access-view.dto';
import { Type } from 'class-transformer';


export class DatabaseView {
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  engine?: string;
  @Type(() => AccessView)
  @IsArray()
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  access: AccessView[];
  @IsInt()
  @ValidateIf((_object, value) => value !== undefined)
  tables?: number;
  @IsString()
  id: string;
  @IsString()
  name: string;
  @IsString()
  @ValidateIf((_object, value) => value !== null)
  description: string | null;
  @Type(() => Date)
  @IsDate()
  createdAt: Date;
  @Type(() => Date)
  @IsDate()
  updatedAt: Date;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  validation?: string;
  @IsInt()
  @ValidateIf((_object, value) => value !== undefined)
  collections?: number;
  @IsString()
  kind: string;
}