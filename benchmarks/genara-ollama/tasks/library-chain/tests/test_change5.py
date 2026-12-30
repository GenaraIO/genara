"""Black-box acceptance check after change request 5 of the chain. The agent never sees this file."""

import os

os.environ.setdefault("CHAIN_LEVEL", "5")
# The star brings in the rules that hold at this level; pytest collects them here.
from chain_rules import *
