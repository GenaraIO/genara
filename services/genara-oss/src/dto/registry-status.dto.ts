import { IsString, ValidateIf } from 'class-validator';


export class RegistryStatus {
  @IsString()
  @ValidateIf((_object, value) => value !== null)
  url: string | null;
}