"""Black-box acceptance check of TASK.md against a running server at BASE_URL. The agent never sees this file."""

import os

os.environ.setdefault("CHAIN_LEVEL", "0")
# The star brings in the rules that hold at this level; pytest collects them here.
from chain_rules import *
