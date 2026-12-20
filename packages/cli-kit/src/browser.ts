import { spawn } from 'node:child_process';
import { platform } from 'node:os';

/** Best-effort; the caller prints the URL too, so a machine without a browser still gets through. */
export function openBrowser(url: string, run: typeof spawn = spawn): void {
  // cmd.exe parses '&' as a command separator even inside an argv element handed to it, so an
  // unescaped URL with multiple query params gets cut at the first '&'. Quoting the whole
  // argument instead conflicts with the runtime's own Windows arg-escaping (it backslash-escapes the
  // quotes we add, and 'start' then reads the leading backslash as a file path). '^&' is cmd's
  // own escape for a literal '&' and survives both layers untouched (verified end-to-end).
  const [command, args] =
    platform() === 'win32'
      ? ['cmd', ['/c', 'start', '', url.replace(/&/g, '^&')]]
      : platform() === 'darwin'
        ? ['open', [url]]
        : ['xdg-open', [url]];

  try {
    const child = run(/*turbopackIgnore: true*/ command, args, { stdio: 'ignore', detached: true });
    // A missing opener (no xdg-open) arrives as an event, not as a throw.
    child.on('error', () => undefined);
    child.unref();
  } catch {
    // ignored: the printed URL is the fallback
  }
}
