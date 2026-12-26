import { IsNumber, IsObject, ValidateNested } from 'class-validator';
import { ArtifactPackageManifest } from './artifact-package-manifest.dto';
import { Type } from 'class-transformer';
import { AnyBundle } from './any-bundle.dto';


export class ArtifactPackage {
  @IsNumber()
  packageVersion: number;
  @Type(() => ArtifactPackageManifest)
  @IsObject()
  @ValidateNested()
  manifest: ArtifactPackageManifest;
  @Type(() => AnyBundle)
  @IsObject()
  @ValidateNested()
  bundle: AnyBundle;
}