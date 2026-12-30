"""Black-box acceptance check after change request 2 of the chain. The agent never sees this file."""

import os

os.environ.setdefault("CHAIN_LEVEL", "2")
# The star brings in the rules that hold at this level; pytest collects them here.
from chain_rules import *
