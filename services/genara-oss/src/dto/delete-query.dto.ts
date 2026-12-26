import { IsBoolean, ValidateIf, IsString } from 'class-validator';
import { Transform } from 'class-transformer';


export class DeleteQuery {
  @Transform(({ value }) => (value === 'true' ? true : value === 'false' ? false : value))
  @IsBoolean()
  @ValidateIf((_object, value) => value !== undefined)
  cascade?: boolean;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  plan?: string;
}