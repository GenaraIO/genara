import { IsString, ValidateIf, IsBoolean } from 'class-validator';
import { Transform } from 'class-transformer';


export class ConnectionQuery {
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  of?: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  flow?: string;
  @Transform(({ value }) => (value === 'true' ? true : value === 'false' ? false : value))
  @IsBoolean()
  @ValidateIf((_object, value) => value !== undefined)
  unflowed?: boolean;
}