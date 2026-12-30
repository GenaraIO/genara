import shlex
from typing import Any
from harbor.agents.installed.claude_code import ClaudeCode
from harbor.agents.installed.pi import _PI_LOG_FILTER, Pi


class PiPkillSafe(Pi):
    """Pi whose Harbor wrapper survives an agent's `pkill -f node`: the log filter runs from a file as "pi-log"."""

    _FILTER_PATH = '/tmp/harbor-pi-log.js'
    # Harbor pipes Pi's output through `node -e <filter>`; that shell line and the filter match `pkill -f node` (measured 2026-12-22).
    _HARBOR_FILTER = f'node -e {shlex.quote(_PI_LOG_FILTER)}'

    async def exec_as_agent(self, environment: Any, command: str, *args: Any, **kwargs: Any) -> Any:
        if 'pi --print' in command:
            if self._HARBOR_FILTER not in command:
                raise RuntimeError('Harbor changed the Pi log filter: PiPkillSafe no longer matches it')
            await self._upload_config_text(environment, content=f'process.title = "pi-log";\n{_PI_LOG_FILTER}\n',
                                           remote_path=self._FILTER_PATH, filename='harbor-pi-log.js')
            # no""de keeps the word out of the shell line; the shell still finds the node binary.
            command = command.replace(self._HARBOR_FILTER, f'"$(command -v no""de)" {self._FILTER_PATH}')
        return await super().exec_as_agent(environment, command, *args, **kwargs)


def read_cost(usage: Any) -> float | None:
    """List price of a usage record of Harbor: its total, or the sum of its models when the CLI only guessed the price."""
    if usage is None:
        return None
    if usage.cost_usd is not None:
        return usage.cost_usd
    costs = [model.cost_usd for model in (usage.model_usage or {}).values()]
    return None if not costs or None in costs else sum(costs)


class ClaudeCodeBudget(ClaudeCode):
    """Claude Code with one budget for the whole trial, over one session or over a new one per step: every step gets what the steps before it left."""

    def __init__(self, *args: Any, **kwargs: Any):
        super().__init__(*args, **kwargs)
        # Harbor's own option holds the budget of the trial; run() lowers it to what is left.
        self._budget_usd = float(self.options.max_budget_usd)
        self._steps_run = 0
        # Cost of the sessions before the current one.
        self._closed_usd = 0.0

    def read_remaining_budget(self) -> float:
        if self._steps_run == 0:
            return self._budget_usd
        # Without the cost of the steps before, the rest is unknown; stop instead of spending the budget again.
        spent = read_cost(self._session_usage)
        if spent is None:
            raise RuntimeError('the cost of the previous step is unknown: the trial stops at its budget')
        return self._budget_usd - self._closed_usd - spent

    async def run(self, *args: Any, **kwargs: Any) -> None:
        # Harbor sets this in run(); a step refused here would otherwise count the whole session again.
        self._continues_session = self._resume or self._load
        remaining = self.read_remaining_budget()
        if remaining < 0.01:
            raise RuntimeError(f'the budget of {self._budget_usd} USD is spent')
        # --max-budget-usd counts from zero in every call, also with --continue (measured 2026-12-24, 2.1.345).
        # Half of it: the CLI guesses the price of a model it does not know, for Opus 5.6 half the list price (same day).
        self.options.max_budget_usd = f'{remaining / 2:.3f}'
        if self._steps_run > 0 and not self._continues_session:
            self._closed_usd += read_cost(self._session_usage)
        self._steps_run += 1
        await super().run(*args, **kwargs)
