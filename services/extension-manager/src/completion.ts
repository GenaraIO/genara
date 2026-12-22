import { spawnSync } from 'node:child_process';
import { resolveExtension, type FoundExtension } from '../../../packages/cli-kit/src/discovery';

// `genara completion zsh|bash` prints a script for the shell; the script asks `genara __complete <words>` for what may
// come next. The first word comes from the installed extensions and the core; a later one from the help of the
// extension that answers the words before it: its commands, or its options once the word starts with a dash.

/** The commands and the options a help text lists. */
export function readHelpWords(help: string): { commands: string[]; options: string[] } {
  const commands: string[] = [];
  const options: string[] = [];
  let section = '';
  for (const line of help.split('\n')) {
    if (/^\S.*:$/.test(line)) section = line.slice(0, -1).toLowerCase();
    else if (section === 'commands' && /^ {2}[a-z]/.test(line)) commands.push(line.trim().split(/\s/)[0]!);
    else if (section === 'options') for (const match of line.matchAll(/(?:^|[\s,])(--?[a-z][\w-]*)/g)) options.push(match[1]!);
  }
  return { commands: commands.filter((word) => word !== 'help'), options: [...new Set(options)] };
}

const run = (command: string[]): string => {
  const [file, ...args] = command;
  const result = spawnSync(file!, args, { encoding: 'utf8', timeout: 5000, env: { ...process.env, NO_COLOR: '1', COLUMNS: '200' } });
  return result.stdout ?? '';
};

/** What may follow the words: `current` is the word being typed, possibly empty. */
export function completeWords(words: string[], current: string, extensions: Map<string, FoundExtension>, topWords: string[], help: (command: string[]) => string = run): string[] {
  const all = ((): string[] => {
    if (words.length === 0) return topWords;
    const found = resolveExtension(words, extensions);
    if (!found) return [];
    const { commands, options } = readHelpWords(help([...found.extension.command, ...found.rest, '--help']));
    return current.startsWith('-') ? options : commands;
  })();
  return all.filter((word) => word.startsWith(current)).sort();
}

export function completionScript(shell: string): string | null {
  if (shell === 'zsh')
    return `#compdef genara
# genara completion zsh > "\${fpath[1]}/_genara", or: eval "$(genara completion zsh)"
_genara() {
  local -a words_before candidates
  words_before=(\${words[2,CURRENT-1]})
  candidates=(\${(f)"$(genara __complete \${words_before[@]} -- "\${words[CURRENT]}" 2>/dev/null)"})
  compadd -- \${candidates[@]}
}
compdef _genara genara
`;
  if (shell === 'bash')
    return `# genara completion bash >> ~/.bashrc, or: eval "$(genara completion bash)"
_genara() {
  local current="\${COMP_WORDS[COMP_CWORD]}"
  local IFS=$'\\n'
  COMPREPLY=($(genara __complete "\${COMP_WORDS[@]:1:COMP_CWORD-1}" -- "$current" 2>/dev/null))
}
complete -o default -F _genara genara
`;
  return null;
}
