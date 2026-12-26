import { IsString, IsArray, IsObject, ValidateNested } from 'class-validator';
import { DesignFix } from './design-fix.dto';
import { Type } from 'class-transformer';


export class DesignHint {
  @IsString()
  kind: string;
  @IsString()
  tableId: string;
  @IsString()
  tableName: string;
  @IsString()
  column: string;
  params: unknown;
  @Type(() => DesignFix)
  @IsArray()
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  fixes: DesignFix[];
}