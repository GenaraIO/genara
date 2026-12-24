import shlex
from typing import Any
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
