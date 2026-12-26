#!/usr/bin/env python3
# Short digest of one trial: per step, each tool call (name + first chars of its arguments) and the last agent message.
import glob, json, sys

trial = glob.glob(f'jobs/{sys.argv[1]}/*__*')[0]
width = int(sys.argv[2]) if len(sys.argv) > 2 else 140
for step in ['build', 'fix', 'change', 'change-fix', 'change-2', 'change-2-fix', 'change-3', 'change-3-fix']:
    path = f'{trial}/steps/{step}/agent/trajectory.json'
    try:
        data = json.load(open(path))
    except OSError:
        continue
    print(f'### {step}: {len(data["steps"])} steps')
    last = ''
    for item in data['steps']:
        for call in item.get('tool_calls') or []:
            args = call.get('arguments')
            text = args.get('command') or args.get('path') or json.dumps(args) if isinstance(args, dict) else str(args)
            print(f'  {call.get("function_name")}: {" ".join(str(text).split())[:width]}')
        if item.get('source') == 'agent' and item.get('message'):
            last = item['message']
    print('  LAST:', ' '.join(str(last).split())[:400])
