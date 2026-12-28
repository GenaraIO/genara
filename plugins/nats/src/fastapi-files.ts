import type { ResolvedDataType } from '@genara-io/plugin-sdk';
import { formatPythonString, PYTHON, PYTHON_VOCABULARY } from '@genara-io/plugin-sdk/declaration';
import { createPythonWriter, type PythonWriter } from '@genara-io/plugin-sdk/writer';
import type { App } from './app.js';
import { type AppEvent, listByName } from './flows.js';

// The names the file has of its own: a data type of the same name is imported under another one.
const OWN = ['APP', 'Connection', 'Consumer', 'EVENTS', 'EventConsumer', 'EventHandler', 'IDLE_SECONDS', 'LoadedSettings', 'Nats', 'NatsClient', 'RETRY_SECONDS', 'SIGN_SECONDS', 'STREAMS', 'logger', 'open_nats', 'payload'];

// An import of the vocabulary, "from datetime import datetime": the module and the name.
const IMPORT_LINE = /^from (\S+) import (\S+)$/;

const text = formatPythonString;

/** The type of a payload, imported from the file genara/fastapi writes for it. */
function usePayload(file: PythonWriter, type: ResolvedDataType | undefined): string {
  if (type && !type.isPredefined) return file.use('app.schemas', PYTHON.typeName(type.name));
  const mapping = PYTHON_VOCABULARY.find(({ id }) => id === type?.name.toUpperCase())?.mappings.python;
  const parsed = IMPORT_LINE.exec(mapping?.imports?.[0] ?? '');
  if (parsed) return file.use(parsed[1]!, parsed[2]!);
  return mapping?.type ?? file.use('typing', 'Any');
}

function writeClient(file: PythonWriter, published: AppEvent[]): void {
  file.line(`

class NatsClient:
    """Sends the events of this app; a method returns once a stream has the event."""

    def __init__(self, stream: Connection) -> None:
        self._stream = stream
`);
  file.indent(() => {
    for (const { name, send, payload } of published) {
      const type = usePayload(file, payload);
      // An event the model gives no data type can go without one.
      file.wrap(`async def ${send}(`, ['self', `payload: ${type}${payload ? '' : ' = None'}`], ') -> None:');
      file.indent(() => file.line(`await self._send(${text(name)}, ${type}, payload)`));
      file.line();
    }
  });
  file.line(`    async def _send(self, event: str, data_type: Any, payload: object) -> None:
        stream, subject = EVENTS[event]
        value = _get_adapter(data_type).dump_json(payload, by_alias=True, exclude_unset=True)
        try:
            await self._stream.publish(subject, value)
        except NoStreamResponseError:
            await _ensure_stream(self._stream, stream)
            await self._stream.publish(subject, value)


# For a handler or a function that sends: \`nats: Nats\`.
Nats = Annotated[NatsClient, Depends(scope="lifespan")]`);
}

function writeConsumer(file: PythonWriter, hasClients: boolean): void {
  const use = (module: string, name = ''): string => file.use(module, name);
  const [asyncio, contextlib] = [use('asyncio'), use('contextlib')];
  file.line(`

@${use('dataclasses', 'dataclass')}(frozen=True)
class EventHandler[T]:
    """Takes the messages of an event, each read as \`data_type\`."""

    event: str
    data_type: type[T]
    handle: ${use('collections.abc', 'Callable')}[[T], ${use('collections.abc', 'Awaitable')}[None]]

    @property
    def subject(self) -> str:
        return EVENTS[self.event][1]

    def read(self, value: bytes) -> T:
        payload: T = _get_adapter(self.data_type).validate_json(value or b"null")
        return payload


def _describe_fields(error: ${use('pydantic', 'ValidationError')}) -> str:
    """What does not fit and why, without the values: what an event carries does not belong in a log."""
    issues = error.errors(include_url=False, include_context=False, include_input=False)
    return ", ".join(f"{'.'.join(map(str, issue['loc'])) or 'the message'} ({issue['type']})" for issue in issues)


def _format_failure(error: BaseException, seen: set[int]) -> str:
    """The traceback of an error and of those behind it, without the values in the texts this app writes itself."""
    seen.add(id(error))
    before = error.__cause__ or (None if error.__suppress_context__ else error.__context__)
    inner = error.exceptions if isinstance(error, BaseExceptionGroup) else ()
    parts = [_format_failure(each, seen) for each in (before, *inner) if each is not None and id(each) not in seen]
    parts += ["Traceback (most recent call last):\\n", *${use('traceback')}.format_tb(error.__traceback__)]
    if isinstance(error, ValidationError):
        text = _describe_fields(error)${hasClients ? `
    elif isinstance(error, ${use('app.service_clients.service_client', 'ServiceCallError')}):
        # Its own text names the path, which may hold a value of the event.
        text = f"{error.service}: " + (f"answered {error.answered_status}" if error.answered_status else "no answer")` : ''}
    else:
        return "".join([*parts, *traceback.format_exception_only(error)])
    notes = getattr(error, "__notes__", [])
    return "".join([*parts, f"{type(error).__name__}: {text}\\n", *(f"{note}\\n" for note in notes)])


class EventConsumer:
    """Reads events, those of a stream one after the other, each at least once: it counts as read when its handlers are done.

    An event that cannot be read as its data type is logged and left out: it would fail each time.
    """

    def __init__(self, stream: Connection) -> None:
        self._stream = stream

    @${contextlib}.asynccontextmanager
    async def run(self, *handlers: EventHandler[Any]) -> ${use('collections.abc', 'AsyncIterator')}[None]:
        """Reads while the block runs. At its end the events in work are finished and the next ones left to others."""
        streams = sorted({EVENTS[handler.event][0] for handler in handlers})
        readers = [(name, await self._open(name, handlers), ${asyncio}.Lock()) for name in streams]
        tasks = [${asyncio}.create_task(self._read(*reader, handlers)) for reader in readers]
        try:
            yield
        finally:
            for task, (_, _, working) in zip(tasks, readers, strict=True):
                async with working:
                    task.cancel()
            await ${asyncio}.gather(*tasks, return_exceptions=True)

    async def _open(self, stream: str, handlers: tuple[EventHandler[Any], ...]) -> JetStreamContext.PullSubscription:
        """The place of this app in a stream. Where the platform created it, the app only looks it up."""
        subjects = sorted({handler.subject for handler in handlers if EVENTS[handler.event][0] == stream})
        known: list[str | None] = []
        with ${contextlib}.suppress(${use('nats.js.errors', 'NotFoundError')}):
            config = (await self._stream.consumer_info(stream, APP)).config
            known = [*(config.filter_subjects or [config.filter_subject])]
        if sorted(filter(None, known)) != subjects:
            wanted = ${use('nats.js.api', 'ConsumerConfig')}(durable_name=APP, filter_subjects=subjects, ack_policy=${use('nats.js.api', 'AckPolicy')}.EXPLICIT)
            try:
                try:
                    await self._stream.add_consumer(stream, wanted)
                except ${use('nats.js.errors', 'APIError')}:
                    await _ensure_stream(self._stream, stream)
                    await self._stream.add_consumer(stream, wanted)
            except ${use('nats.errors', 'Error')}:
                # One that gets more than the app reads will do.
                if not set(subjects) <= set(known):
                    raise
        return await self._stream.pull_subscribe_bind(consumer=APP, stream=stream)

    async def _read(
        self,
        stream: str,
        subscription: JetStreamContext.PullSubscription | None,
        working: ${asyncio}.Lock,
        handlers: tuple[EventHandler[Any], ...],
    ) -> None:
        while True:
            try:
                if subscription is None:
                    subscription = await self._open(stream, handlers)
                [message] = await subscription.fetch(1, timeout=IDLE_SECONDS)
                async with working:
                    await self._handle(handlers, message)
            except Exception as error:
                if not isinstance(error, TimeoutError):
                    logger.error("NATS: cannot read %s, it is tried again\\n%s", stream, _format_failure(error, set()))
                    await ${asyncio}.sleep(RETRY_SECONDS)
                if subscription is not None:
                    with ${contextlib}.suppress(Exception):
                        await subscription.unsubscribe()
                subscription = None

    async def _handle(self, handlers: tuple[EventHandler[Any], ...], message: ${use('nats.aio.msg', 'Msg')}) -> None:
        place = f"{message.subject}, stream {message.metadata.stream}, message {message.metadata.sequence.stream}"
        unreadable: set[str] = set()
        takers = [handler for handler in handlers if handler.subject == message.subject]
        if not takers:
            logger.warning("NATS: no handler for %s, it comes again", place)
            await message.nak(delay=RETRY_SECONDS)
            return
        sign = ${asyncio}.create_task(_give_signs(message))
        try:
            for handler in takers:
                # Only around the reading: the same error out of a method is one that may pass.
                try:
                    payload = handler.read(message.data)
                except ValidationError as error:
                    unreadable.add(_describe_fields(error))
                    continue
                await handler.handle(payload)
        except Exception as error:
            logger.error("NATS: %s failed and comes again\\n%s", place, _format_failure(error, set()))
            await message.nak(delay=RETRY_SECONDS)
            return
        finally:
            sign.cancel()
        for reason in sorted(unreadable):
            logger.error("NATS: an event that cannot be read is left out: %s: %s", place, reason)
        await message.ack()


async def _give_signs(message: Msg) -> None:
    while True:
        await ${asyncio}.sleep(SIGN_SECONDS)
        await message.in_progress()


Consumer = Annotated[EventConsumer, Depends(scope="lifespan")]`);
}

/** \`app/nats.py\`: a client with a method per event the app sends, and the consumer of the ones it receives. */
export function natsPy({ name, events, streams }: App, published: AppEvent[], isConsumer: boolean, hasClients = false): string {
  const file = createPythonWriter().declare(...OWN, ...published.map(({ send }) => send));
  for (const [module, symbol] of [
    ['typing', 'Annotated'], ['typing', 'Any'], ['fastapi', 'Depends'], ['pydantic', 'TypeAdapter'], ['app.config', 'Settings'], ['app.config', 'load_settings'], ['collections.abc', 'AsyncIterator'],
    ['nats.js', 'JetStreamContext'], ['nats.js.errors', 'NotFoundError'],
  ] as const) file.use(module, symbol);
  if (published.length > 0) file.use('nats.js.errors', 'NoStreamResponseError');
  if (isConsumer) file.line(`logger = ${file.use('logging')}.getLogger("uvicorn.error")
`);
  file.line(`# What NATS knows this app by: its copies share the events.
APP = ${text(name)}
`);
  if (isConsumer) file.line(`# An event whose method failed comes again after this time; others go on meanwhile.
RETRY_SECONDS = 5
# Without a sign for 30 seconds NATS hands an event to another copy of the app.
SIGN_SECONDS = 10
# After this time without an event the app looks whether NATS still knows it.
IDLE_SECONDS = 30
`);
  file.line('# The stream and the subject of each event of the model this app sends or reads.');
  file.wrap('EVENTS = {', listByName([...events.published, ...events.consumed]).map((event) => `${text(event.name)}: (${text(event.stream)}, ${text(event.subject)})`), '}');
  file.line();
  file.line('# All subjects of these streams, also those of other apps, and what an event stays for: the first app creates the stream.');
  file.wrap('STREAMS = {', streams.map((stream) => `${text(stream.name)}: ([${stream.subjects.map(text).join(', ')}], ${file.use('nats.js.api', 'RetentionPolicy')}.${stream.isWorkQueue ? 'WORK_QUEUE' : 'LIMITS'})`), '}');
  file.line(`
LoadedSettings = Annotated[Settings, Depends(load_settings, scope="lifespan")]


async def open_nats(settings: LoadedSettings) -> AsyncIterator[JetStreamContext]:
    """The connection of this app. It comes back by itself when NATS was away."""
    servers = settings.nats_url.split(",")
    folder = ${file.use('pathlib', 'Path')}(${file.use('os')}.environ.get("SPIFFE_CERT_DIR") or "/certs/spiffe")
    tls: ssl.SSLContext | None = None
    # A tls:// address brings the certificate of SPIRE along, where the pod has one.
    if any(server.startswith("tls://") for server in servers) and (folder / "fullchain.pem").exists():
        # Checks the name and the authority of NATS, as the clients in other languages do.
        tls = ${file.use('ssl')}.SSLContext(ssl.PROTOCOL_TLS_CLIENT)

    async def read_certificate() -> None:
        # Again after each break: SPIRE renews the files.
        if tls is not None:
            tls.load_cert_chain(folder / "fullchain.pem", folder / "privkey.pem")
            tls.load_verify_locations(folder / "bundle.pem")

    await read_certificate()
    # Without an end the first try would go on for ever.
    async with ${file.use('asyncio')}.timeout(10):
        connection = await ${file.use('nats')}.connect(
            servers=servers,
            name=APP,
            max_reconnect_attempts=-1,
            inbox_prefix=os.environ.get("NATS_INBOX_PREFIX") or "_INBOX",
            tls=tls,
            disconnected_cb=read_certificate,
        )
    try:
        yield connection.jetstream(prefix=os.environ.get("NATS_JS_API_PREFIX") or "$JS.API")
    finally:
        await connection.drain()


Connection = Annotated[JetStreamContext, Depends(open_nats, scope="lifespan")]


async def _ensure_stream(context: JetStreamContext, name: str) -> None:
    """Creates a stream, or gives it the subjects it lacks."""
    subjects, retention = STREAMS[name]
    try:
        config = (await context.stream_info(name)).config
    except NotFoundError:
        await context.add_stream(name=name, subjects=subjects, retention=retention)
        return
    config.subjects = sorted({*(config.subjects or []), *subjects})
    await context.update_stream(config)


_adapters: dict[Any, TypeAdapter[Any]] = {}


def _get_adapter(data_type: Any) -> TypeAdapter[Any]:
    if data_type not in _adapters:
        _adapters[data_type] = TypeAdapter(data_type)
    return _adapters[data_type]`);
  if (published.length > 0) writeClient(file, published);
  if (isConsumer) writeConsumer(file, hasClients);
  return `"""NATS: a subject per event of the model, kept by a stream; a message is the JSON of the data type of its event."""\n\n${file.toString()}`;
}
