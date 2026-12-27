import { IsString, ValidateIf, IsArray, IsDate } from 'class-validator';
import { Type } from 'class-transformer';


export class DuplicatedProject {
  @IsString()
  id: string;
  @IsString()
  name: string;
  @IsString()
  slug: string;
  @IsString()
  @ValidateIf((_object, value) => value !== null)
  description: string | null;
  @IsString()
  architecture: string;
  @IsString({ each: true })
  @IsArray()
  tags: string[];
  @Type(() => Date)
  @IsDate()
  createdAt: Date;
  @Type(() => Date)
  @IsDate()
  updatedAt: Date;
}