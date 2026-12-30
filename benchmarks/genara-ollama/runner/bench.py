#!/usr/bin/env python3
# One benchmark trial on Harbor's Python API: own proxy key, Harbor job, meta.json beside the job.
# Usage: python bench.py <task> <harness> <seed> [--arm genara] [--short]
#        python bench.py <task> oracle [--short]   reference solution through the same task copy; no model, no meta.json
#        MODEL=claude-opus-5-6 python bench.py <task> claude-code <seed> [--budget 20]   Anthropic's API instead of Ollama
# Genara arm: the image's Genara CLI as `genara` (sandbox/genara), no MCP server (2026-12-21).
# Every trial tests the CLI of this repo's HEAD: bench.py builds genara-bench:oss-<commit> once per commit that changes Genara OSS.
import argparse, asyncio, json, os, re, secrets, shutil, signal, socket, subprocess, sys, tempfile, time, tomllib, urllib.error, urllib.request
from datetime import datetime, timezone
from pathlib import Path

from harbor.environments.docker.docker import _sanitize_docker_compose_project_name
from harbor.job import Job
from harbor.models.job.config import JobConfig
from harbor.models.trial.config import AgentConfig, EnvironmentConfig, TaskConfig

RUNNER = Path(__file__).resolve().parent
BENCH = RUNNER.parent
TASKS = BENCH / 'tasks'
PROXY_TS = RUNNER.parents[1] / 'agent-token-proxy' / 'src' / 'proxy.ts'
REPO = RUNNER.parents[2]
CLI_IMAGE = RUNNER / 'images' / 'genara-cli'
BASE_IMAGE = 'genara-bench:15'
# What a commit must touch to need a new image; the benchmark itself is not in it.
PACKED = ('.', ':!benchmarks')
OLLAMA = 'http://127.0.0.1:11434'
PROXY = 'http://127.0.0.1:11435'
IN_CONTAINER = 'http://host.docker.internal'
# Alias from models/*.Modelfile; temperature 1.0 + presence_penalty 1.5 since 2026-12-15 (0.2 looped while thinking).
MODEL = os.environ.get('MODEL', 'qwen3.6:35b-a3b-coding-ctx65536-t1.0-pp1.5')
HARNESSES = ('claude-code', 'pi')
# A model of Anthropic's API: no Ollama, no proxy; Claude Code counts tokens and cost itself (2026-12-24).
IS_CLOUD = MODEL.startswith('claude-')
# Made with `claude setup-token`; the file keeps the token out of the shell history and of Git.
CLAUDE_TOKEN_FILE = Path(os.environ.get('CLAUDE_TOKEN_FILE') or Path.home() / '.genara-bench-claude-token')
# Total tokens incl. cache hits (2026-12-12): about 3x Claude Code's library use; only stops runaway loops.
CAPS = {'hello': 10_000_000, 'notes': 15_000_000, 'library': 30_000_000, 'library-chain': 120_000_000, 'clinic': 60_000_000, 'festival': 120_000_000, 'erp': 400_000_000}
SHORT_STEPS = ('build', 'fix')
KEY_ENV = 'BENCH_TRIAL_KEY'
GENARA_SKILLS = '/opt/genara/skills'
GENARA_NOTE = 'Use Genara for this task. The skill `genara` shows how to model, render and change the project; `genara guide` prints the same text, so one of them is enough.\n'


# A memory would carry notes from step to step beside the project; every arm works from its files and its session only (2026-12-24).
NO_MEMORY = {'CLAUDE_CODE_DISABLE_AUTO_MEMORY': '1'}
# These reach the account of the token: cloud tasks and other sessions.
ACCOUNT_TOOLS = 'RemoteTrigger,SendMessage,ListAgents'


def call(url, body=None, method=None, timeout=10):
    data = None if body is None else json.dumps(body).encode()
    request = urllib.request.Request(url, data=data, method=method or ('POST' if data else 'GET'), headers={'content-type': 'application/json'})
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            text = response.read().decode()
    except urllib.error.HTTPError as error:
        text = error.read().decode()
    return json.loads(text) if text.strip().startswith(('{', '[')) else text


def ensure_proxy(work):
    try:
        if 'trials' in call(f'{PROXY}/__trial') and call(f'{PROXY}/__trial?key=__probe__').get('error'):
            return
    except OSError:
        pass
    # An old single-trial proxy on the port would count every trial together; replace it.
    if port_open(11435):
        if not shutil.which('lsof'):
            sys.exit('an old proxy listens on 11435; stop it, then start again')
        for pid in subprocess.run(['lsof', '-nP', '-iTCP:11435', '-sTCP:LISTEN', '-t'], capture_output=True, text=True).stdout.split():
            command = subprocess.run(['ps', '-o', 'command=', '-p', pid], capture_output=True, text=True).stdout
            # Only a token proxy may be replaced; any other service on the port stops the trial.
            if 'agent-token-proxy' not in command:
                sys.exit(f'port 11435 belongs to another process: {command.strip()}')
            os.kill(int(pid), signal.SIGTERM)
        time.sleep(2)
    env = {**os.environ, 'CAP_MODE': 'total', 'PROXY_LOG': str(work / 'proxy.jsonl'), 'PROXY_PORT': '11435', 'PROXY_HOST': '0.0.0.0'}
    subprocess.Popen(['bun', str(PROXY_TS)], env=env, stdout=open(work / 'proxy.out', 'a'), stderr=subprocess.STDOUT, start_new_session=True)
    wait_for(lambda: 'trials' in call(f'{PROXY}/__trial'), 30, 'proxy did not start')


def wait_for(check, seconds, message):
    end = time.time() + seconds
    while time.time() < end:
        try:
            if check():
                return
        except OSError:
            pass
        time.sleep(1)
    sys.exit(message)


SAMPLING_KEYS = ('temperature', 'presence_penalty', 'repeat_penalty', 'top_k', 'top_p', 'min_p')


def read_parameters():
    return call(f'{OLLAMA}/api/show', {'model': MODEL}).get('parameters') or ''


def read_sampling(parameters):
    # Lines like "temperature 1" of Ollama's parameters text; a key the alias does not set stays out.
    found = {key: float(value) for key, value in re.findall(r'^(\w+)\s+([-\d.]+)\s*$', parameters, re.M) if key in SAMPLING_KEYS}
    return {key: found[key] for key in SAMPLING_KEYS if key in found}


def read_num_ctx(parameters):
    # The "num_ctx <n>" line of Ollama's parameters text; any other line is ignored.
    match = re.search(r'^num_ctx\s+(\d+)', parameters, re.M)
    if not match:
        sys.exit(f'num_ctx of {MODEL} not found in /api/show')
    return int(match.group(1))


def git(*args):
    return subprocess.run(['git', '-C', str(REPO), *args], capture_output=True, text=True, check=True).stdout.strip()


def has_image(image):
    return subprocess.run(['docker', 'image', 'inspect', image], capture_output=True).returncode == 0


def read_source():
    # Genara OSS may be a folder of a larger repository, whose other commits change nothing here. Returns the commit and that folder.
    return git('log', '-1', '--format=%h', '--', *PACKED), git('rev-parse', '--show-prefix')


def ensure_cli_image():
    # The CLI of HEAD, packed from a clean worktree; uncommitted changes are not in it.
    commit, folder = read_source()
    image = f'genara-bench:oss-{commit}'
    if git('status', '--porcelain', '--', *PACKED):
        print(f'warning: uncommitted changes are not tested; {image} holds HEAD only', file=sys.stderr)
    if has_image(image):
        return image
    if not has_image(BASE_IMAGE):
        sys.exit(f'{BASE_IMAGE} is missing; build runner/images/base and runner/images/bench first')
    tree = Path(tempfile.mkdtemp(prefix='genara-oss-')) / commit
    git('worktree', 'add', '--detach', str(tree), commit)
    try:
        print(f'building {image} from {commit}', file=sys.stderr)
        subprocess.run(['bun', 'install', '--frozen-lockfile'], cwd=tree / folder, check=True, stdout=subprocess.DEVNULL)
        subprocess.run([str(CLI_IMAGE / 'pack.sh')], env={**os.environ, 'GENARA_OSS': str(tree / folder)}, check=True, stdout=subprocess.DEVNULL)
        subprocess.run(['docker', 'build', '-q', '-t', image, '--build-arg', f'GENARA_OSS_COMMIT={commit}', str(CLI_IMAGE)], check=True, stdout=subprocess.DEVNULL)
    finally:
        git('worktree', 'remove', '--force', str(tree))
    return image


def read_labels(image):
    labels = json.loads(subprocess.run(['docker', 'image', 'inspect', image, '--format', '{{json .Config.Labels}}'], capture_output=True, text=True).stdout or 'null') or {}
    if not all(labels.get(f'genara.bench.{harness}') for harness in HARNESSES):
        sys.exit(f'{image} has no genara.bench.* version labels; build runner/images/bench')
    if not labels.get('genara.bench.genara-oss'):
        sys.exit(f'{image} has no Genara CLI; build runner/images/genara-cli')
    return labels


def build_task_copy(task, short, arm, image):
    # Harbor has no step selection or arm switch at run time, so every trial runs its own copy of the task.
    target = Path(tempfile.mkdtemp(prefix=f'{task}-')) / task
    shutil.copytree(TASKS / task, target)
    dockerfile = target / 'environment' / 'Dockerfile'
    # Replaces the image of the FROM line, e.g. "FROM genara-bench:16" becomes "FROM genara-bench:oss-e4d6568"; other lines stay.
    dockerfile.write_text(re.sub(r'^FROM\s+\S+', f'FROM {image}', dockerfile.read_text(), count=1, flags=re.M))
    # Hidden check, its report and the HTTP helpers exist once for all tasks.
    shutil.copytree(TASKS / 'shared' / 'tests', target / 'tests', dirs_exist_ok=True)
    if arm == 'genara':
        # The how-to is the image's OSS skill skills/genara, which Harbor copies into the agent's skills; task/ only names it (2026-12-23).
        (target / 'steps' / 'build' / 'workdir' / 'task' / 'USE-GENARA.md').write_text(GENARA_NOTE)
        toml = (target / 'task.toml').read_text()
        if '\n[environment]\n' not in toml:
            sys.exit(f'{task}/task.toml has no [environment] table for skills_dir')
        (target / 'task.toml').write_text(toml.replace('\n[environment]\n', f'\n[environment]\nskills_dir = "{GENARA_SKILLS}"\n', 1))
    if not short:
        return target
    head, *steps = (target / 'task.toml').read_text().split('\n[[steps]]\n')
    kept = [step for step in steps if step.split('\n', 1)[0].strip() in (f'name = "{name}"' for name in SHORT_STEPS)]
    (target / 'task.toml').write_text('\n[[steps]]\n'.join([head, *kept]))
    for step in (target / 'steps').iterdir():
        if step.name not in SHORT_STEPS:
            shutil.rmtree(step)
    return target


def has_fresh_sessions(task):
    return tomllib.loads((TASKS / task / 'task.toml').read_text())['metadata'].get('freshSession', False)


def build_agent(harness, key, num_ctx, versions, fresh):
    base = dict(model_api_key_name=KEY_ENV, env={KEY_ENV: key}, resume_trajectory=not fresh)
    if harness == 'claude-code':
        # Claude Code assumes 1M for an unknown model id; num_ctx makes it compact in time (2026-12-13).
        return AgentConfig(name='claude-code', model_name=f'anthropic/{MODEL}', base_url=f'{IN_CONTAINER}:11435', model_api_format='anthropic_messages',
                           kwargs={'version': versions[harness]}, **{**base, 'env': {**base['env'], **NO_MEMORY, 'CLAUDE_CODE_MAX_CONTEXT_TOKENS': str(num_ctx)}})
    # An agent's `pkill -f node` killed Harbor's wrapper around Pi in 4 of 6 steps (2026-12-21); PiPkillSafe keeps "node" out of it.
    return AgentConfig(import_path='bench_agents:PiPkillSafe', model_name=MODEL, skip_model_parsing=True, base_url=f'{IN_CONTAINER}:11435/v1',
                       kwargs={'model_api': 'openai-completions', 'context_window': num_ctx, 'version': versions[harness], 'skip_install': True}, **base)


def build_cloud_agent(harness, budget, versions, fresh):
    # Pi has no web tools, so Claude Code gets none either.
    return AgentConfig(import_path='bench_agents:ClaudeCodeBudget', model_name=f'anthropic/{MODEL}', resume_trajectory=not fresh, env=dict(NO_MEMORY),
                       kwargs={'version': versions[harness], 'max_budget_usd': str(budget), 'disable_web_search': True, 'disallowed_tools': ACCOUNT_TOOLS})


def read_claude_token(path):
    if not path.is_file():
        sys.exit(f'{path} is missing; run `claude setup-token` and put the token into that file')
    if path.stat().st_mode & 0o077:
        sys.exit(f'{path} is readable by others; run: chmod 600 {path}')
    token = path.read_text().strip()
    if not token or len(token.split()) != 1:
        sys.exit(f'{path} must hold the token and nothing else')
    return token


def remove_secret(folder, secret):
    # The agent can print its environment, so the token may stand in a log; returns the files it was in.
    found = [path for path in folder.rglob('*') if path.is_file() and not path.is_symlink() and secret.encode() in path.read_bytes()]
    for path in found:
        path.write_bytes(path.read_bytes().replace(secret.encode(), b'<token removed>'))
    return found


def read_usage(job_dir):
    # Harbor's totals per step: input includes cache hits, as the proxy counts it for the local models.
    totals = {'prompt': 0, 'cacheRead': 0, 'completion': 0, 'costUsd': 0.0}
    for path in job_dir.glob('*/result.json'):
        for step in json.loads(path.read_text()).get('step_results') or []:
            usage = dict(step.get('agent_result') or {})
            if usage.get('cost_usd') is None:
                # The CLI guessed the price of a model it does not know; Harbor prices the tokens per model.
                costs = [model.get('cost_usd') for model in (usage.get('model_usage') or {}).values()]
                usage['cost_usd'] = None if not costs or None in costs else sum(costs)
            for key, name in (('prompt', 'n_input_tokens'), ('cacheRead', 'n_cache_tokens'), ('completion', 'n_output_tokens'), ('costUsd', 'cost_usd')):
                # One step without a number makes the sum unknown, not smaller.
                totals[key] = None if totals[key] is None or usage.get(name) is None else totals[key] + usage[name]
    totals['spent'] = None if None in (totals['prompt'], totals['completion']) else totals['prompt'] + totals['completion']
    return totals


def build_genara_environment():
    # Only the Genara arm gets the command; the plain arm runs the same image without it.
    return dict(mounts=[{'type': 'bind', 'source': str(BENCH / 'sandbox' / 'genara'), 'target': '/usr/local/bin/genara', 'read_only': True}])


def port_open(port):
    with socket.socket() as sock:
        return sock.connect_ex(('127.0.0.1', port)) == 0


def remove_containers(job_dir):
    # Harbor names compose projects <trial>__<role> (harbor/trial/trial.py: f"{trial_name}__env"); leftovers keep running.
    prefixes = [_sanitize_docker_compose_project_name(path.name) + '__' for path in job_dir.iterdir() if path.is_dir()] if job_dir.exists() else []
    for kind in ('container', 'network'):
        rows = subprocess.run(['docker', kind, 'ls', *(['-a'] if kind == 'container' else []), '--format', '{{.ID}} {{.Label "com.docker.compose.project"}}'], capture_output=True, text=True).stdout.splitlines()
        ids = [row.split()[0] for row in rows if len(row.split()) == 2 and row.split()[1].startswith(tuple(prefixes))]
        if prefixes and ids:
            subprocess.run(['docker', kind, 'rm', *(['-f'] if kind == 'container' else []), *ids], capture_output=True)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('task', choices=sorted(CAPS))
    parser.add_argument('harness', choices=(*HARNESSES, 'oracle'))
    parser.add_argument('seed', type=int, nargs='?', default=1)
    parser.add_argument('--arm', choices=['plain', 'genara'], default='plain')
    parser.add_argument('--short', action='store_true', help='build and fix only; counts in no result')
    parser.add_argument('--cap', type=int)
    parser.add_argument('--budget', type=float, default=20.0, help='USD at list price for a whole trial with a claude- model')
    parser.add_argument('--image', help='run on this image instead of building the CLI of HEAD, e.g. to repeat an old trial')
    args = parser.parse_args()
    if IS_CLOUD and args.harness == 'pi':
        parser.error('a claude- model runs with claude-code only')
    # Before the image is built, so a missing token shows at once.
    token = read_claude_token(CLAUDE_TOKEN_FILE) if IS_CLOUD and args.harness != 'oracle' else None

    work = Path(os.environ.get('BENCH_DIR') or RUNNER)
    (work / 'jobs').mkdir(parents=True, exist_ok=True)
    image = args.image or ensure_cli_image()
    if args.harness == 'oracle':
        sys.exit(run_oracle(args.task, args.short, work, image))
    suffix = ('' if args.arm == 'plain' else f'-{args.arm}') + ('-short' if args.short else '')
    name = f'{args.task}-{args.harness}{suffix}-s{args.seed}-{datetime.now().strftime("%Y%m%d-%H%M")}'
    cap = args.cap or CAPS[args.task]
    key = secrets.token_hex(16)
    fresh = has_fresh_sessions(args.task)
    parameters = '' if IS_CLOUD else read_parameters()
    num_ctx = None if IS_CLOUD else read_num_ctx(parameters)
    labels = read_labels(image)
    versions = {harness: labels[f'genara.bench.{harness}'] for harness in HARNESSES}
    bun = subprocess.run(['docker', 'run', '--rm', '--entrypoint', '/opt/score/bin/bun', image, '--version'], capture_output=True, text=True).stdout.strip()
    if IS_CLOUD:
        # Through the environment of this process: Harbor writes an agent's own env into config.json.
        os.environ.update(CLAUDE_CODE_OAUTH_TOKEN=token, CLAUDE_FORCE_OAUTH='1')
    else:
        ensure_proxy(work)
        # Keep the model loaded between requests of a trial (reload costs 6-11 s).
        call(f'{OLLAMA}/api/generate', {'model': MODEL, 'keep_alive': '60m'}, timeout=300)
    task_path = build_task_copy(args.task, args.short, args.arm, image)
    environment = build_genara_environment() if args.arm == 'genara' else {}
    sys.path.insert(0, str(RUNNER))
    config = JobConfig(job_name=name, jobs_dir=work / 'jobs', n_concurrent_trials=1, tasks=[TaskConfig(path=task_path)],
                       agents=[build_cloud_agent(args.harness, args.budget, versions, fresh) if IS_CLOUD else build_agent(args.harness, key, num_ctx, versions, fresh)], environment=EnvironmentConfig(**environment))
    if not IS_CLOUD:
        call(f'{PROXY}/__trial', {'name': name, 'key': key, 'cap': cap})
    started = datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')
    error = None
    try:
        asyncio.run(run_job(config))
    except BaseException as caught:
        error = repr(caught)
    finally:
        # Read the totals only once no request of this trial streams any more (at most 30 min).
        end = time.time() + 1800
        while not IS_CLOUD and time.time() < end and call(f'{PROXY}/__trial?key={key}').get('inflight'):
            time.sleep(5)
        trial = read_usage(work / 'jobs' / name) if IS_CLOUD else call(f'{PROXY}/__trial?key={key}', method='DELETE')
        remove_containers(work / 'jobs' / name)
        if IS_CLOUD:
            for path in remove_secret(work / 'jobs' / name, token):
                print(f'warning: removed the token from {path}', file=sys.stderr)
        if args.short:
            shutil.rmtree(task_path.parent, ignore_errors=True)
    ollama = None if IS_CLOUD else call(f'{OLLAMA}/api/version').get('version')
    meta = {'trial': name, 'task': args.task, 'harness': args.harness, 'harnessVersion': versions[args.harness], 'piNudge': labels.get('genara.bench.pi-nudge') if args.harness == 'pi' else None, 'arm': args.arm, 'genaraCommit': labels['genara.bench.genara-oss'], 'genaraSurface': 'cli' if args.arm == 'genara' else None,
            'seed': args.seed, 'host': socket.gethostname().split('.')[0], 'model': MODEL, 'ollama': ollama, 'image': image, 'bun': bun, 'contract': 3,
            'budgetUsd': args.budget if IS_CLOUD else None, 'costUsd': trial.get('costUsd'), 'cap': None if IS_CLOUD else cap, 'capMode': trial.get('capMode'), 'capped': trial.get('capped'), 'tokensPrompt': trial.get('prompt'), 'tokensCacheRead': trial.get('cacheRead'),
            'tokensCompletion': trial.get('completion'), 'tokensSpent': trial.get('spent'),
            'short': args.short, 'freshSession': fresh, 'thinking': 'on', 'sampling': read_sampling(parameters), 'samplingSource': 'default of the API' if IS_CLOUD else 'ollama /api/show of the alias at start', 'numCtx': num_ctx, 'ctxPassed': not IS_CLOUD, 'startedAt': started, 'error': error}
    (work / 'jobs' / name).mkdir(parents=True, exist_ok=True)
    (work / 'jobs' / name / 'meta.json').write_text(json.dumps(meta, indent=1))
    print(json.dumps(meta))
    sys.exit(1 if error else 0)


def run_oracle(task, short, work, image):
    # Checks the task copy and the hidden checks: every step of the reference solution must pass.
    name = f'oracle-{task}{"-short" if short else ""}-{datetime.now().strftime("%Y%m%d-%H%M%S")}'
    task_path = build_task_copy(task, short, 'plain', image)
    try:
        asyncio.run(run_job(JobConfig(job_name=name, jobs_dir=work / 'jobs', n_concurrent_trials=1, tasks=[TaskConfig(path=task_path)], agents=[AgentConfig(name='oracle')])))
    finally:
        remove_containers(work / 'jobs' / name)
        shutil.rmtree(task_path.parent, ignore_errors=True)
    rewards = {path.parent.parent.name: json.loads(path.read_text()) for path in sorted((work / 'jobs' / name).glob('*/steps/*/verifier/reward.json'))}
    for step, reward in rewards.items():
        print(step, reward)
    return 0 if rewards and all(reward['reward'] == 1 for reward in rewards.values()) else 1


async def run_job(config):
    job = await Job.create(config)
    await job.run()


if __name__ == '__main__':
    main()
