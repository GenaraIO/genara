# Run with the Python that has Harbor: python -m unittest discover -s tests
import asyncio, json, os, sys, tempfile, unittest
from pathlib import Path
from unittest.mock import AsyncMock, patch

os.environ['MODEL'] = 'claude-opus-5-6'
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import bench
from bench_agents import ClaudeCodeBudget
from harbor.agents.installed.claude_code import ClaudeCode
from harbor.models.agent.context import AgentContext, ModelUsage


class Budget(unittest.TestCase):
    def setUp(self):
        self.agent = ClaudeCodeBudget(logs_dir=Path(tempfile.mkdtemp()), model_name='anthropic/claude-opus-5-6', max_budget_usd='20.0', version='2.1.345', disable_web_search=True)

        # The later steps of a trial continue the session; Harbor sets this before each run.
        self.agent._resume = True

    def run_step(self, cost_after):
        # The parent reads the flags when it runs, and Harbor stores the session's running cost afterwards.
        async def note_flags(*_args, **_kwargs):
            self.flags = self.agent.build_cli_flags()

        with patch.object(ClaudeCode, 'run', AsyncMock(side_effect=note_flags)) as parent:
            asyncio.run(self.agent.run('task', None, AgentContext()))
        self.agent._session_usage = AgentContext(cost_usd=cost_after)
        return parent.await_count

    def test_each_step_gets_what_is_left_of_one_budget(self):
        self.run_step(7.5)
        self.assertIn('--max-budget-usd 10.000', self.flags)
        self.run_step(19.0)
        self.assertIn('--max-budget-usd 6.250', self.flags)
        self.run_step(20.0)
        self.assertIn('--max-budget-usd 0.500', self.flags)
        with self.assertRaisesRegex(RuntimeError, 'is spent'):
            self.run_step(20.0)

    def test_a_new_session_per_step_adds_up_to_one_budget(self):
        self.agent._resume = False
        self.run_step(4.0)
        self.run_step(6.0)
        self.assertIn('--max-budget-usd 8.000', self.flags)
        self.run_step(9.99)
        self.assertIn('--max-budget-usd 5.000', self.flags)
        with self.assertRaisesRegex(RuntimeError, 'is spent'):
            self.run_step(1.0)

    def test_reads_the_cost_per_model_when_the_cli_only_guessed(self):
        self.run_step(None)
        self.agent._session_usage = AgentContext(cost_usd=None, model_usage={'claude-opus-5-6': ModelUsage(cost_usd=2.0)})
        self.run_step(None)
        self.assertIn('--max-budget-usd 9.000', self.flags)

    def test_a_refused_step_counts_as_a_part_of_the_session(self):
        self.agent._resume = True
        self.run_step(None)
        self.agent._continues_session = False
        with self.assertRaises(RuntimeError):
            self.run_step(None)
        self.assertTrue(self.agent._continues_session)

    def test_a_step_without_a_known_cost_stops_the_trial(self):
        self.run_step(None)
        with self.assertRaisesRegex(RuntimeError, 'unknown'):
            self.run_step(None)

    def test_has_no_web_tools_like_pi(self):
        self.run_step(1.0)
        self.assertIn('WebSearch,WebFetch', self.flags)


class Token(unittest.TestCase):
    def setUp(self):
        self.dir = Path(tempfile.mkdtemp())

    def write(self, text, mode=0o600):
        path = self.dir / 'token'
        path.write_text(text)
        path.chmod(mode)
        return path

    def test_reads_only_a_private_file_with_one_word(self):
        self.assertEqual(bench.read_claude_token(self.write('abc\n')), 'abc')
        for path in (self.dir / 'none', self.write('', 0o600)):
            with self.assertRaises(SystemExit):
                bench.read_claude_token(path)
        with self.assertRaisesRegex(SystemExit, 'chmod 600'):
            bench.read_claude_token(self.write('abc', 0o644))
        with self.assertRaisesRegex(SystemExit, 'nothing else') as caught:
            bench.read_claude_token(self.write('my token'))
        self.assertNotIn('my token', str(caught.exception))

    def test_removes_the_token_from_every_log(self):
        (self.dir / 'steps').mkdir()
        (self.dir / 'steps' / 'log.txt').write_text('CLAUDE_CODE_OAUTH_TOKEN=secret-1 and secret-1')
        (self.dir / 'other.txt').write_text('nothing')
        self.assertEqual([path.name for path in bench.remove_secret(self.dir, 'secret-1')], ['log.txt'])
        self.assertNotIn('secret-1', (self.dir / 'steps' / 'log.txt').read_text())

    def test_the_agent_config_harbor_writes_holds_no_token(self):
        with patch.dict(os.environ, CLAUDE_CODE_OAUTH_TOKEN='secret-1', CLAUDE_FORCE_OAUTH='1'):
            config = bench.build_cloud_agent('claude-code', 20.0, {'claude-code': '2.1.345'}, fresh=False)
            self.assertNotIn('secret-1', config.model_dump_json())
            self.assertTrue(config.resume_trajectory)
            self.assertFalse(bench.build_cloud_agent('claude-code', 20.0, {'claude-code': '2.1.345'}, fresh=True).resume_trajectory)
            self.assertEqual(config.env, {'CLAUDE_CODE_DISABLE_AUTO_MEMORY': '1'})
            # Harbor refuses an option it does not know before the trial starts.
            ClaudeCodeBudget.preflight(kwargs=config.kwargs, env=config.env)
            agent = ClaudeCodeBudget(logs_dir=self.dir, model_name=config.model_name, **config.kwargs)
            self.assertIn('--disallowedTools RemoteTrigger,SendMessage,ListAgents,WebSearch,WebFetch', agent.build_cli_flags())
            env = agent._resolve_auth_env()
            self.assertEqual(env['CLAUDE_CODE_OAUTH_TOKEN'], 'secret-1')
            self.assertFalse(env.get('ANTHROPIC_API_KEY') or env.get('ANTHROPIC_AUTH_TOKEN'))


class Usage(unittest.TestCase):
    def write(self, *steps):
        job = Path(tempfile.mkdtemp())
        (job / 'festival__x').mkdir()
        (job / 'festival__x' / 'result.json').write_text(json.dumps({'step_results': [{'agent_result': step} for step in steps]}))
        return bench.read_usage(job)

    def test_adds_the_steps(self):
        step = {'n_input_tokens': 100, 'n_cache_tokens': 90, 'n_output_tokens': 5, 'cost_usd': 0.5}
        self.assertEqual(self.write(step, step), {'prompt': 200, 'cacheRead': 180, 'completion': 10, 'costUsd': 1.0, 'spent': 210})

    def test_a_step_without_a_number_makes_the_sum_unknown(self):
        step = {'n_input_tokens': 100, 'n_cache_tokens': 90, 'n_output_tokens': 5, 'cost_usd': None}
        self.assertIsNone(self.write(step, {**step, 'cost_usd': 1.0})['costUsd'])
        self.assertIsNone(self.write(step, None)['spent'])

    def test_takes_the_cost_per_model_when_the_cli_only_guessed(self):
        step = {'n_input_tokens': 1, 'n_cache_tokens': 0, 'n_output_tokens': 1, 'cost_usd': None, 'model_usage': {'a': {'cost_usd': 1.0}, 'b': {'cost_usd': 0.5}}}
        self.assertEqual(self.write(step)['costUsd'], 1.5)


class TaskText(unittest.TestCase):
    def test_only_the_chain_starts_every_step_anew(self):
        self.assertEqual([task for task in sorted(bench.CAPS) if bench.has_fresh_sessions(task)], ['library-chain'])

    def test_every_task_says_the_same_about_the_hidden_check(self):
        texts = {path.read_text() for path in bench.TASKS.glob('*/steps/build/workdir/task/FIX.md')}
        self.assertEqual(len(texts), 1)
        self.assertIn('do not wait for it', texts.pop())


if __name__ == '__main__':
    unittest.main()
