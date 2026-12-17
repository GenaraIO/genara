import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

/** Zehn Minuten: gross genug fuer ein grosses Template, klein genug, dass ein
 * haengender Klon nicht ewig blockiert. */
const CLONE_TIMEOUT_MS = 10 * 60 * 1000;

/** Clone a git template into `destination`.
 *
 * `templateURL` kommt vom Aufrufer und ist damit fremd. Drei Dinge sichern den
 * Aufruf ab, alle 2026-08-09 ergaenzt (F-LIB-06):
 *
 * 1. `execFile` statt `exec` — keine Shell, also keine Shell-Metazeichen.
 * 2. Der `--`-Terminator VOR der URL. Ohne ihn liest `git` einen Wert, der mit
 *    `-` beginnt, als Option; `--upload-pack=<befehl>` fuehrt diesen Befehl aus.
 *    Das ist eine benannte CVE-Klasse, nicht eine Theorie: CVE-2022-25900
 *    (npm `git-clone`, https://security.snyk.io/vuln/SNYK-JS-GITCLONE-2434308),
 *    CVE-2026-49987 (`repomix`), CVE-2026-28291 (`simple-git`).
 * 3. `GIT_TERMINAL_PROMPT=0` plus `timeout` — ein privates oder nicht
 *    existierendes Repo blockierte den Prozess sonst an der Credential-Abfrage.
 *
 * NICHT abgesichert und bewusst offen gelassen: eine Schema-Allowlist. `git`
 * versteht unter anderem `ext::<befehl>` und `file://`; wer eine Template-URL
 * angeben darf, kann damit weiterhin Code ausfuehren. Was sich seit 2026-08-11
 * geaendert hat (F-LIB-06): der Klon wird nicht mehr direkt in diesem Prozess
 * per `import()` geladen — `run-sandboxed-template-init.ts` fuehrt das in einem
 * `node --permission`-Kindprozess aus, der ausser in `destination` nirgends
 * schreiben und keinen weiteren Prozess starten darf.
 */
export async function downloadTemplate(
  templateURL: string,
  destination: string,
): Promise<void> {
  await execFileAsync(
    "git",
    ["clone", "--depth", "1", "--", templateURL, destination],
    {
      timeout: CLONE_TIMEOUT_MS,
      maxBuffer: 16 * 1024 * 1024,
      env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
    },
  );
}
