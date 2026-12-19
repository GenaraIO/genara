import { IsNumber } from 'class-validator';
import { ArtifactPackageManifest } from './artifact-package-manifest.dto';
import { AnyBundle } from './any-bundle.dto';


export class ArtifactPackage {
  @IsNumber()
  packageVersion: number;
  manifest: ArtifactPackageManifest;
  bundle: AnyBundle;
}