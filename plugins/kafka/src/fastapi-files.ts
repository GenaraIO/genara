import type { ResolvedDataType } from '@genara-io/plugin-sdk';
import { formatPythonString, PYTHON, PYTHON_VOCABULARY } from '@genara-io/plugin-sdk/declaration';
import { createPythonWriter, type PythonWriter } from '@genara-io/plugin-sdk/writer';
import type { AppEvent } from './flows.js';

// The names the file has of its own: a data type of the same name is imported under another one.
const OWN = ['Consumer', 'EventConsumer', 'EventHandler', 'Kafka', 'KafkaClient', 'LoadedSettings', 'RETRY_SECONDS', 'logger', 'open_kafka', 'payload', 'key'];

// An import of the vocabulary, "from datetime import datetime": the module and the name.
const IMPORT_LINE = /^from (\S+) import (\S+)$/;

/** The type of a payload, imported from the file genara/fastapi writes for it. */
function usePayload(file: PythonWriter, type: ResolvedDataType | undefined): string {
  if (type && !type.isPredefined) return file.use('app.schemas', PYTHON.typeName(type.name));
  const mapping = PYTHON_VOCABULARY.find(({ id }) => id === type?.name.toUpperCase())?.mappings.python;
  const parsed = IMPORT_LINE.exec(mapping?.imports?.[0] ?? '');
  if (parsed) return file.use(parsed[1]!, parsed[2]!);
  return mapping?.type ?? file.use('typing', 'Any');
}

function writeClient(file: PythonWriter, published: AppEvent[]): void {
  const producer = file.use('aiokafka', 'AIOKafkaProducer');
  file.line(`

class KafkaClient:
    """Sends the events of this app; a method returns once the brokers have the message."""

    def __init__(self, producer: ${producer}) -> None:
        self._producer = producer
`);
  file.indent(() => {
    for (const { topic, send, payload } of published) {
      const type = usePayload(file, payload);
      // An event the model gives no data type can go without one.
      file.wrap(`async def ${send}(`, ['self', `payload: ${type}${payload ? '' : ' = None'}`, 'key: str | None = None'], ') -> None:');
      file.indent(() => file.line(`await self._send(${formatPythonString(topic)}, ${type}, payload, key)`));
      file.line();
    }
  });
  file.line(`    async def _send(self, topic: str, data_type: Any, payload: object, key: str | None) -> None:
        value = _get_adapter(data_type).dump_json(payload, by_alias=True, exclude_unset=True)
        await self._producer.send_and_wait(topic, value, None if key is None else key.encode())


async def open_kafka(settings: LoadedSettings) -> ${file.use('collections.abc', 'AsyncIterator')}[KafkaClient]:
    async with ${producer}(acks="all", **_build_options(settings)) as producer:
        yield KafkaClient(producer)


# For a handler or a function that sends: \`kafka: Kafka\`.
Kafka = Annotated[KafkaClient, Depends(open_kafka, scope="lifespan")]`);
}

function writeConsumer(file: PythonWriter, hasClients: boolean): void {
  const use = (module: string, name = ''): string => file.use(module, name);
  const [consumer, partition] = [use('aiokafka', 'AIOKafkaConsumer'), use('aiokafka', 'TopicPartition')];
  const [asyncio, contextlib] = [use('asyncio'), use('contextlib')];
  file.line(`

@${use('dataclasses', 'dataclass')}(frozen=True)
class EventHandler[T]:
    """Takes the events of a topic, each read as \`data_type\`."""

    topic: str
    data_type: type[T]
    handle: ${use('collections.abc', 'Callable')}[[T], ${use('collections.abc', 'Awaitable')}[None]]

    def read(self, value: bytes | None) -> T:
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
    """Reads events one after the other, each at least once: it counts as read when its handlers are done.

    An event that cannot be read as its data type is logged and left out: it would fail each time.
    """

    def __init__(self, settings: LoadedSettings) -> None:
        self._settings = settings

    @${use('contextlib', 'asynccontextmanager')}
    async def run(self, *handlers: EventHandler[Any]) -> ${use('collections.abc', 'AsyncIterator')}[None]:
        """Reads while the block runs. At its end the event in work is finished and the next one left to others."""
        consumer = ${consumer}(
            *sorted({handler.topic for handler in handlers}),
            group_id=self._settings.kafka_group_id,
            enable_auto_commit=False,
            **_build_options(self._settings),
        )
        working = ${asyncio}.Lock()
        async with consumer:
            task = ${asyncio}.create_task(self._read(consumer, handlers, working))
            try:
                yield
            finally:
                async with working:
                    task.cancel()
                with ${contextlib}.suppress(${asyncio}.CancelledError):
                    await task

    async def _read(
        self, consumer: ${consumer}, handlers: tuple[EventHandler[Any], ...], working: ${asyncio}.Lock
    ) -> None:
        while True:
            try:
                message = await consumer.getone()
                async with working:
                    await self._handle(consumer, handlers, message)
            except Exception as error:
                # Not always the fault of the event: the brokers may be away, or the partition with another app by now.
                logger.error(
                    "Kafka: an event failed and comes again, reading goes on in %d s\\n%s",
                    RETRY_SECONDS,
                    _format_failure(error, set()),
                )
                await ${asyncio}.sleep(RETRY_SECONDS)

    async def _handle(
        self, consumer: ${consumer}, handlers: tuple[EventHandler[Any], ...], message: ${use('aiokafka', 'ConsumerRecord')}
    ) -> None:
        partition = ${partition}(message.topic, message.partition)
        place = f"{message.topic}, partition {message.partition}, offset {message.offset}"
        unreadable: set[str] = set()
        try:
            for handler in handlers:
                if handler.topic != message.topic:
                    continue
                # Only around the reading: the same error out of a method is one that may pass.
                try:
                    payload = handler.read(message.value)
                except ValidationError as error:
                    unreadable.add(_describe_fields(error))
                    continue
                await handler.handle(payload)
        except Exception as error:
            error.add_note(place)
            if partition in consumer.assignment():
                consumer.seek(partition, message.offset)
            raise
        for reason in sorted(unreadable):
            logger.error("Kafka: an event that cannot be read is left out: %s: %s", place, reason)
        await consumer.commit({partition: message.offset + 1})


Consumer = Annotated[EventConsumer, Depends(scope="lifespan")]`);
}

/** \`app/kafka.py\`: a client with a method per event the app sends, and the consumer of the ones it receives. */
export function kafkaPy(published: AppEvent[], isConsumer: boolean, hasClients = false): string {
  const file = createPythonWriter().declare(...OWN, ...published.map(({ send }) => send));
  for (const [module, name] of [['typing', 'Annotated'], ['typing', 'Any'], ['fastapi', 'Depends'], ['pydantic', 'TypeAdapter'], ['app.config', 'Settings'], ['app.config', 'load_settings']] as const) file.use(module, name);
  if (isConsumer) file.line(`# An event whose method failed comes again after this time, and the ones behind it wait.
RETRY_SECONDS = 5

logger = ${file.use('logging')}.getLogger("uvicorn.error")
`);
  file.line(`LoadedSettings = Annotated[Settings, Depends(load_settings, scope="lifespan")]


def _build_options(settings: Settings) -> dict[str, Any]:
    """How this app connects to the brokers."""
    options: dict[str, Any] = {
        "bootstrap_servers": settings.kafka_brokers.split(","),
        "client_id": settings.kafka_client_id,
    }
    if settings.kafka_ssl == "true":
        options |= {"security_protocol": "SSL", "ssl_context": ${file.use('ssl')}.create_default_context()}
    return options


_adapters: dict[Any, TypeAdapter[Any]] = {}


def _get_adapter(data_type: Any) -> TypeAdapter[Any]:
    if data_type not in _adapters:
        _adapters[data_type] = TypeAdapter(data_type)
    return _adapters[data_type]`);
  if (published.length > 0) writeClient(file, published);
  if (isConsumer) writeConsumer(file, hasClients);
  return `"""Kafka: a topic per event of the model, named like it; a message is the JSON of the data type of its event."""\n\n${file.toString()}`;
}
