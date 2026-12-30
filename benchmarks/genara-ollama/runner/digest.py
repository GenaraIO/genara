#!/usr/bin/env python3
# Short digest of one trial: per step the checks, each tool call (name + first chars of its arguments) and the last agent message.
import glob, json, os, re, sys

trial = glob.glob(f'jobs/{sys.argv[1]}/*__*')[0]
width = int(sys.argv[2]) if len(sys.argv) > 2 else 140


def order(step):
    # change, change-2, change-2-fix: the number, then whether it is the fix round; build and fix come first.
    found = re.fullmatch(r'change(?:-(\d+))?(-fix)?', step)
    return (int(found[1] or 1), bool(found[2])) if found else (0, step == 'fix')


def describe_checks(step):
    try:
        reward = json.load(open(f'{trial}/steps/{step}/verifier/reward.json'))
    except OSError:
        return 'no result'
    parts = f'{reward["pass"]} of {reward["total"]} checks'
    return f'{parts} (new {reward["newPass"]} of {reward["newTotal"]}, old {reward["oldPass"]} of {reward["oldTotal"]})' if 'newTotal' in reward else parts


for step in sorted(os.listdir(f'{trial}/steps'), key=order):
    path = f'{trial}/steps/{step}/agent/trajectory.json'
    try:
        data = json.load(open(path))
    except OSError:
        continue
    print(f'### {step}: {len(data["steps"])} steps, {describe_checks(step)}')
    last = ''
    for item in data['steps']:
        for call in item.get('tool_calls') or []:
            args = call.get('arguments')
            text = args.get('command') or args.get('path') or json.dumps(args) if isinstance(args, dict) else str(args)
            print(f'  {call.get("function_name")}: {" ".join(str(text).split())[:width]}')
        if item.get('source') == 'agent' and item.get('message'):
            last = item['message']
    print('  LAST:', ' '.join(str(last).split())[:400])
