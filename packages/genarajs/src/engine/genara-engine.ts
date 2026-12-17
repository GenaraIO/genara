import path from "node:path";
import type { RenderConfig } from "./render-config";
import type { RenderResult } from "./render-result";
import { GENARA_DIR_NAME } from "./engine-constants";
import { assertTargetWriteable } from "./assert-target-writeable";
import { createUniqueWorkdir } from "./create-unique-workdir";
import { downloadTemplate } from "./download-template";
import { ensureFolderName } from "./ensure-folder-name";
import { resolveEntrypoint } from "./resolve-entrypoint";
import { runSandboxedTemplateInit } from "./run-sandboxed-template-init";

export class GenaraEngine<T = any> {
  constructor() {}

  /**
   * Render the template that lives in `./.genara` into the current project
   * folder (`process.cwd()`).
   */
  async renderTemplateInProjectFolder(
    spec: T,
    config: RenderConfig = {},
  ): Promise<RenderResult> {
    const projectDir = process.cwd();
    const genaraDir = path.join(projectDir, GENARA_DIR_NAME);
    return this.renderFromGenara(spec, projectDir, genaraDir, config);
  }

  /**
   * Download a template from a (git) URL into a fresh working directory and
   * render it there.
   */
  async renderTemplate(
    spec: T,
    templateURL: string,
    config: RenderConfig = {},
  ): Promise<RenderResult> {
    // 1. create a unique working directory next to the current one
    const workdir = await createUniqueWorkdir(process.cwd());
    const genaraDir = path.join(workdir, GENARA_DIR_NAME);
    // 2. download the template (git) straight into the `.genara` folder
    await downloadTemplate(templateURL, genaraDir);
    // 3.-4. same flow as an in-project render
    return this.renderFromGenara(spec, workdir, genaraDir, config);
  }

  /**
   * Shared core: locate the entrypoint inside `genaraDir`, make sure the
   * target is safe to write to, run the init function and persist the tree.
   */
  private async renderFromGenara(
    spec: T,
    projectDir: string,
    genaraDir: string,
    config: RenderConfig,
  ): Promise<RenderResult> {
    // 1. find the entrypoint or fail loudly
    const entrypoint = await resolveEntrypoint(genaraDir);
    // 2. refuse to clobber an existing project unless explicitly allowed
    await assertTargetWriteable(projectDir, config.override === true);
    // 3. run the init function and write the tree it returns — sandboxed
    // (F-LIB-06, 2026-08-11): the entrypoint came from a cloned, untrusted
    // template, so both init() and the writeToDisk() calls it produces run in
    // a node --permission child process, not in this one. The folder-name
    // check that used to run here first (2026-08-09: "never write half a
    // tree") now lives inside that child, for the same reason.
    const { rootName } = await runSandboxedTemplateInit<T>(
      entrypoint,
      spec,
      projectDir,
      genaraDir,
      config.renameRootFolder === true,
    );
    // 4. make sure the target folder is named after the template root
    const outputDir = await ensureFolderName(
      projectDir,
      rootName,
      config.renameRootFolder === true,
    );
    return { outputDir, rootName };
  }
}
