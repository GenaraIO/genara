"""HTTP helpers shared by the hidden acceptance checks of every task; bench.py copies this file into each task's tests/."""

import itertools
import json
import os
import time
import urllib.error
import urllib.request
from datetime import datetime

BASE = os.environ.get("BASE_URL", "http://127.0.0.1:4100")
RUN_BASE = str(int(time.time() * 1000))[-6:]
COUNTER = itertools.count(1)


def build_unique() -> str:
    """Ten digits, unique within one run: six from the start time, four from a counter."""
    return f"{RUN_BASE}{next(COUNTER):04d}"


def call(method: str, path: str, body=None) -> tuple[int, object]:
    data = None if body is None else json.dumps(body).encode()
    headers = {} if body is None else {"content-type": "application/json"}
    request = urllib.request.Request(f"{BASE}{path}", data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(request, timeout=10) as response:
            status, text = response.status, response.read().decode()
    except urllib.error.HTTPError as error:
        status, text = error.code, error.read().decode()
    try:
        return status, json.loads(text) if text else None
    except json.JSONDecodeError:
        return status, text


def is_date(value) -> bool:
    try:
        datetime.fromisoformat(str(value).replace("Z", "+00:00"))
        return True
    except ValueError:
        return False


def same(actual, expected) -> bool:
    """Equality that keeps JSON true apart from 1, like toBe/toEqual."""
    if isinstance(actual, bool) or isinstance(expected, bool):
        return type(actual) is type(expected) and actual == expected
    return actual == expected


def contains(actual, expected) -> bool:
    """Recursive subset match like toMatchObject: dicts may carry extra keys, lists match element by element."""
    if isinstance(expected, dict):
        return isinstance(actual, dict) and all(key in actual and contains(actual[key], value) for key, value in expected.items())
    if isinstance(expected, list):
        return isinstance(actual, list) and len(actual) == len(expected) and all(contains(a, e) for a, e in zip(actual, expected))
    return same(actual, expected)


def build_ids(entries) -> list:
    return [entry["id"] for entry in entries]
