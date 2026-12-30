#!/usr/bin/env python3
# Turns the verifier logs into reward.json and the feedback file the next step reads.
import json, os, sys
import xml.etree.ElementTree as ET

expected, start, test, up, unit, *newest = map(int, sys.argv[1:])
V = '/logs/verifier'


def read(name):
    try:
        return open(f'{V}/{name}', errors='replace').read()
    except OSError:
        return ''


def read_junit():
    try:
        root = ET.parse(f'{V}/junit.xml').getroot()
    except (OSError, ET.ParseError):
        return 0, [], 0
    cases = list(root.iter('testcase'))
    failed = [case.get('name', '') for case in cases if case.find('failure') is not None or case.find('error') is not None]
    # A check of a chain says with which change request its rule came in; the highest number is the newest.
    since = [next((int(each.get('value')) for each in case.iter('property') if each.get('name') == 'since'), 0) for case in cases]
    newest_passed = sum(1 for case, level in zip(cases, since) if level == max(since) and case.find('failure') is None and case.find('error') is None)
    return len(cases) - len(failed), failed, newest_passed


passed, failed, newest_passed = read_junit() if up == 1 else (0, [], 0)
# A run cut off early has fewer cases than expected: every missing case counts as failed.
fails = max(len(failed), expected - passed)
total = max(expected, passed + fails)
green = up == 1 and fails == 0 and passed > 0 and unit == 0
reward = {
    'reward': 1 if green else 0,
    'passRate': round(passed / total, 4) if total else 0,
    'pass': passed,
    'fail': fails,
    'total': total,
    'contract': 3,
    'startScript': start,
    'testScript': test,
    'serverUp': up,
    'unitExit': unit,
}
if newest:
    # What the change asked for, and what worked before it: the second number shows what the change broke.
    reward |= {'newPass': newest_passed, 'newTotal': newest[0], 'oldPass': passed - newest_passed, 'oldTotal': expected - newest[0]}
json.dump(reward, open(f'{V}/reward.json', 'w'))
json.dump({**reward, 'failed': failed}, open(f'{V}/detail.json', 'w'), indent=1)


def tail(text, lines=40):
    return '\n'.join(text.strip().splitlines()[-lines:])


parts = ['# Result of the hidden acceptance check', '']
if green:
    parts.append('Everything passed: `start.sh`, acceptance check and `test.sh`. Nothing to fix.')
else:
    parts.append(f'Acceptance checks passed: {passed} of {total}.')
    if not start:
        parts += ['', '## `start.sh` is missing in the project root']
    elif up != 1:
        parts += ['', '## The server did not answer after `./start.sh`', '```', tail(read('server.log')), '```']
    if failed:
        parts += ['', '## Failed checks'] + [f'- {name}' for name in failed]
    if not test:
        parts += ['', '## `test.sh` is missing in the project root']
    elif unit != 0:
        parts += ['', '## `./test.sh` (your own tests) failed', '```', tail(read('unit.log'), 30), '```']
os.makedirs('/app/task', exist_ok=True)
open('/app/task/FEEDBACK.md', 'w').write('\n'.join(parts) + '\n')
