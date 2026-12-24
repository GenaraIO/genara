#!/usr/bin/env bash
# Sets up a project folder for a manual run, for example in Claude Code Desktop (run contract v3).
# Usage: desktop.sh <task> <folder> [--genara]   new folder with task/TASK.md and task/FIX.md (+ USE-GENARA.md)
#        desktop.sh <task> <folder> --change     adds task/CHANGE.md to that folder for the change step
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
task=${1:?task: library, clinic or festival}
folder=${2:?target folder}
mode=${3:-}
src="$here/../tasks/$task"
[ -d "$src" ] || { echo "unknown task: $task" >&2; exit 1; }
if [ "$mode" = --change ]; then
  [ -d "$folder/task" ] || { echo "no task/ in $folder: set it up first" >&2; exit 1; }
  rm -f "$folder/task/FEEDBACK.md"
  cp "$src/steps/change/workdir/task/CHANGE.md" "$folder/task/"
else
  [ ! -e "$folder" ] || [ -z "$(ls -A "$folder")" ] || { echo "$folder is not empty" >&2; exit 1; }
  mkdir -p "$folder/task"
  cp "$src/steps/build/workdir/task/"*.md "$folder/task/"
  # Same sentence as bench.py GENARA_NOTE; the how-to comes from `genara guide` of the CLI on the PATH.
  if [ "$mode" = --genara ]; then printf '%s\n' 'Use Genara for this task. Run `genara guide`: it shows how to model, render and change the project.' > "$folder/task/USE-GENARA.md"; fi
fi
echo "Ready: $folder/task/ holds $(ls "$folder/task" | tr '\n' ' ')"
echo 'Open the folder in Claude Code and send: Your task is in the folder `task/`.'
echo 'No hidden check runs here: task/FEEDBACK.md only comes from bench.py.'
