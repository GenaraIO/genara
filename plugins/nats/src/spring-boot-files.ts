import type { ResolvedDataType } from '@genara-io/plugin-sdk';
import type { App } from './app.js';
import { type AppEvent, type AppEvents, listByName } from './flows.js';
import { JNATS_VERSION } from './versions.js';

// The predefined types as genara/spring-boot writes them, and what they import.
const TYPES: Record<string, string> = { STRING: 'String', INTEGER: 'Integer', BIGINT: 'Long', NUMBER: 'BigDecimal', DOUBLE: 'Double', BOOLEAN: 'Boolean', DATE: 'LocalDate' };
const TYPE_IMPORTS: Record<string, string> = { BigDecimal: 'java.math.BigDecimal', LocalDate: 'java.time.LocalDate' };

// A lower-case letter or digit followed by a capital marks where the next word starts.
const CAMEL_BREAK = /([a-z0-9])([A-Z])/g;
// Runs of ASCII letters and digits; everything else only separates words.
const WORD = /[A-Za-z0-9]+/g;
// A name that starts with a digit, which no Java identifier may.
const STARTS_WITH_DIGIT = /^[0-9]/;

/** The class genara/spring-boot writes for a data type. A capital starts it, so no keyword can be one. */
export function buildRecordName(name: string): string {
  const words = name.replace(CAMEL_BREAK, '$1 $2').match(WORD) ?? [];
  const joined = words.map((word) => `${word.charAt(0).toUpperCase()}${word.slice(1).toLowerCase()}`).join('');
  return joined === '' || STARTS_WITH_DIGIT.test(joined) ? `Type${joined}` : joined;
}

const buildPayloadType = (type: ResolvedDataType | undefined): string => {
  if (type === undefined) return 'Object';
  return type.isPredefined ? (TYPES[type.name.toUpperCase()] ?? 'Object') : buildRecordName(type.name);
};

/** Text inside a Java string literal; javac reads a single backslash before a "u" as a character of the source. */
const formatString = (text: string): string => `"${text.replaceAll('\\', '\\\\').replaceAll('"', '\\"').replaceAll('\r', '\\r').replaceAll('\n', '\\n')}"`;

/** The name of a class in the code, imported unless a record has the same one: the import would hide that. */
function useClass(records: Set<string>, path: string, imports: string[]): string {
  const name = path.slice(path.lastIndexOf('.') + 1);
  if (records.has(name)) return path;
  imports.push(path);
  return name;
}

const formatImports = (imports: string[]): string => [...new Set(imports)].sort().map((name) => `import ${name};\n`).join('');

const buildSender = ({ name, send, payload }: AppEvent): string => `
  public void ${send}(${buildPayloadType(payload)} payload) {
    send(${formatString(name)}, payload);
  }
`;

/** `nats/NatsPublisher.java`: a method per event the app sends. */
export function natsPublisherJava(packageName: string, { published }: AppEvents): string {
  const records = new Set(published.flatMap(({ payload }) => (payload && !payload.isPredefined ? [buildRecordName(payload.name)] : [])));
  const imports = published.flatMap(({ payload }) => TYPE_IMPORTS[buildPayloadType(payload)] ?? []);
  const [include, component, mapper] = [
    'com.fasterxml.jackson.annotation.JsonInclude',
    'org.springframework.stereotype.Component',
    'tools.jackson.databind.json.JsonMapper',
  ].map((path) => useClass(records, path, imports));
  // A record of the same name hides the class of this package.
  const streams = records.has('NatsStreams') ? `${packageName}.nats.NatsStreams` : 'NatsStreams';
  return `package ${packageName}.nats;

${records.size === 0 ? '' : `import ${packageName}.model.*;\n`}${formatImports(imports)}
/** Sends the events of this service as JSON. */
@${component}
public class NatsPublisher {
  private final ${streams} streams;
  private final ${mapper} mapper;

  NatsPublisher(${streams} streams, ${mapper} json) {
    this.streams = streams;
    // A missing value is left out: not every reader takes null for it.
    this.mapper = json.rebuild().changeDefaultPropertyInclusion(values -> values.withValueInclusion(${include}.Include.NON_NULL)).build();
  }
${published.map(buildSender).join('')}
  /** Returns once a stream has the event, and throws if none takes it. */
  private void send(String event, Object payload) {
    streams.publish(event, mapper.writeValueAsBytes(payload));
  }
}
`;
}

/** `nats/NatsListener.java`: what marks a method that takes an event. */
export const natsListenerJava = (packageName: string): string => `package ${packageName}.nats;

import java.lang.annotation.ElementType;
import java.lang.annotation.Retention;
import java.lang.annotation.RetentionPolicy;
import java.lang.annotation.Target;

/** Hands the events of this name to the method, as the type of its parameter; with {@code @Valid} only those that keep its rules. */
@Target(ElementType.METHOD)
@Retention(RetentionPolicy.RUNTIME)
public @interface NatsListener {
  String value();
}
`;

const formatEntries = (entries: string[]): string => entries.map((entry) => `\n      ${entry}`).join(',');

/** `nats/NatsStreams.java`: the connection of the app and the streams its events lie in. */
export const natsStreamsJava = (packageName: string, { name, events, streams }: App): string => `package ${packageName}.nats;

import io.nats.client.Connection;
import io.nats.client.ConsumerContext;
import io.nats.client.JetStream;
import io.nats.client.JetStreamApiException;
import io.nats.client.JetStreamManagement;
import io.nats.client.JetStreamOptions;
import io.nats.client.Nats;
import io.nats.client.Options;
import io.nats.client.api.AckPolicy;
import io.nats.client.api.ConsumerConfiguration;
${streams.some(({ isWorkQueue }) => isWorkQueue) ? 'import io.nats.client.api.RetentionPolicy;\n' : ''}import io.nats.client.api.StreamConfiguration;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.SecureRandom;
import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;
import java.util.concurrent.TimeoutException;
import javax.net.ssl.KeyManager;
import javax.net.ssl.SSLContext;
import javax.net.ssl.SSLContextSpi;
import javax.net.ssl.SSLEngine;
import javax.net.ssl.SSLServerSocketFactory;
import javax.net.ssl.SSLSessionContext;
import javax.net.ssl.SSLSocketFactory;
import javax.net.ssl.TrustManager;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.ssl.SslBundle;
import org.springframework.boot.ssl.pem.PemSslStoreBundle;
import org.springframework.boot.ssl.pem.PemSslStoreDetails;
import org.springframework.stereotype.Component;

/** The connection of this service to NATS, and where its events lie there. */
@Component
class NatsStreams implements AutoCloseable {
  /** What NATS knows this service by: its copies share the events. */
  private static final String APP = ${formatString(name)};
  private static final Duration TIMEOUT = Duration.ofSeconds(10);
  private static final int CONSUMER_NOT_FOUND = 10014;
  private static final int STREAM_NOT_FOUND = 10059;

  record Place(String stream, String subject) {}

  /** Each event this service sends or reads, by the name the model gives it. */
  private static final Map<String, Place> EVENTS = Map.ofEntries(${formatEntries(listByName([...events.published, ...events.consumed]).map((event) => `Map.entry(${formatString(event.name)}, new Place(${formatString(event.stream)}, ${formatString(event.subject)}))`))});

  /** All subjects of these streams, also those of other services: whoever comes first creates the stream. */
  private static final Map<String, StreamConfiguration> STREAMS = Map.ofEntries(${formatEntries(streams.map((stream) => `Map.entry(${formatString(stream.name)}, StreamConfiguration.builder().name(${formatString(stream.name)}).subjects(${stream.subjects.map(formatString).join(', ')})${stream.isWorkQueue ? '.retentionPolicy(RetentionPolicy.WorkQueue)' : ''}.build())`))});

  private final Connection connection;
  private final JetStream jetStream;
  private final JetStreamManagement management;

  /** Fails, and the start with it, if NATS does not answer. A connection that breaks later comes back by itself. */
  NatsStreams(
      @Value("\${NATS_URL:nats://localhost:4222}") String servers,
      @Value("\${NATS_JS_API_PREFIX:}") String apiPrefix,
      @Value("\${NATS_INBOX_PREFIX:}") String inboxPrefix,
      @Value("\${SPIFFE_CERT_DIR:/certs/spiffe}") Path certificates)
      throws IOException, InterruptedException {
    Options.Builder options = new Options.Builder().server(servers).connectionName(APP).connectionTimeout(TIMEOUT).maxReconnects(-1);
    if (!inboxPrefix.isEmpty()) options.inboxPrefix(inboxPrefix);
    // A tls:// address brings the certificate of SPIRE along, where the pod has one.
    if (servers.contains("tls://") && Files.exists(certificates.resolve("fullchain.pem"))) options.sslContext(CertificateFiles.open(certificates));
    connection = Nats.connect(options.build());
    JetStreamOptions.Builder requests = JetStreamOptions.builder().requestTimeout(TIMEOUT);
    if (!apiPrefix.isEmpty()) requests.prefix(apiPrefix);
    jetStream = connection.jetStream(requests.build());
    management = connection.jetStreamManagement(requests.build());
  }

  static Place find(String event) {
    Place place = EVENTS.get(event);
    if (place == null) throw new IllegalArgumentException("The model does not connect this service with an event " + event);
    return place;
  }

  void publish(String event, byte[] value) {
    Place place = find(event);
    try {
      try {
        jetStream.publish(place.subject(), value);
      } catch (IOException error) {
        // 503 says that no stream takes the subject; after any other failure one may have the event already.
        if (error.getMessage() == null || !error.getMessage().contains("503")) throw error;
        ensure(place.stream());
        jetStream.publish(place.subject(), value);
      }
    } catch (IOException | JetStreamApiException error) {
      throw new IllegalStateException(event + " was not sent", error);
    }
  }

  /** The place of this service in a stream. Where the platform created it, the service only looks it up. */
  ConsumerContext open(String stream, Set<String> subjects) throws IOException, JetStreamApiException {
    Set<String> known = listFilters(stream);
    if (!known.equals(subjects)) {
      ConsumerConfiguration wanted = ConsumerConfiguration.builder().durable(APP).filterSubjects(List.copyOf(subjects)).ackPolicy(AckPolicy.Explicit).build();
      try {
        try {
          management.addOrUpdateConsumer(stream, wanted);
        } catch (JetStreamApiException error) {
          ensure(stream);
          management.addOrUpdateConsumer(stream, wanted);
        }
      } catch (IOException | JetStreamApiException error) {
        // One that gets more than the service reads will do.
        if (!known.containsAll(subjects)) throw error;
      }
    }
    return jetStream.getConsumerContext(stream, APP);
  }

  private Set<String> listFilters(String stream) throws IOException, JetStreamApiException {
    try {
      List<String> subjects = management.getConsumerInfo(stream, APP).getConsumerConfiguration().getFilterSubjects();
      return subjects == null ? Set.of() : new TreeSet<>(subjects);
    } catch (JetStreamApiException error) {
      if (error.getApiErrorCode() != CONSUMER_NOT_FOUND && error.getApiErrorCode() != STREAM_NOT_FOUND) throw error;
      return Set.of();
    }
  }

  /** Creates a stream, or gives it the subjects it lacks. */
  private void ensure(String name) throws IOException, JetStreamApiException {
    StreamConfiguration wanted = STREAMS.get(name);
    StreamConfiguration existing;
    try {
      existing = management.getStreamInfo(name).getConfiguration();
    } catch (JetStreamApiException error) {
      if (error.getApiErrorCode() != STREAM_NOT_FOUND) throw error;
      management.addStream(wanted);
      return;
    }
    Set<String> subjects = new TreeSet<>(existing.getSubjects());
    subjects.addAll(wanted.getSubjects());
    management.updateStream(StreamConfiguration.builder(existing).subjects(subjects).build());
  }

  /** Spring calls it after the last bean that uses the connection. */
  @Override
  public void close() throws InterruptedException {
    try {
      connection.drain(TIMEOUT).join();
    } catch (TimeoutException | IllegalStateException error) {
      // NATS is away, so nothing more gets through.
      connection.close();
    }
  }

  /** Reads the files again for every connection: SPIRE renews them every hour or sooner. */
  private static final class CertificateFiles extends SSLContextSpi {
    private final Path folder;

    private CertificateFiles(Path folder) {
      this.folder = folder;
    }

    static SSLContext open(Path folder) {
      CertificateFiles files = new CertificateFiles(folder);
      SSLContext current = files.read();
      return new SSLContext(files, current.getProvider(), current.getProtocol()) {};
    }

    private SSLContext read() {
      PemSslStoreDetails own = PemSslStoreDetails.forCertificate(locate("fullchain.pem")).withPrivateKey(locate("privkey.pem"));
      return SslBundle.of(new PemSslStoreBundle(own, PemSslStoreDetails.forCertificate(locate("bundle.pem")))).createSslContext();
    }

    private String locate(String file) {
      return "file:" + folder.resolve(file);
    }

    @Override
    protected void engineInit(KeyManager[] keys, TrustManager[] trust, SecureRandom random) {
      throw new UnsupportedOperationException("The certificate comes from SPIRE");
    }

    @Override
    protected SSLSocketFactory engineGetSocketFactory() {
      return read().getSocketFactory();
    }

    @Override
    protected SSLServerSocketFactory engineGetServerSocketFactory() {
      return read().getServerSocketFactory();
    }

    @Override
    protected SSLEngine engineCreateSSLEngine() {
      return read().createSSLEngine();
    }

    @Override
    protected SSLEngine engineCreateSSLEngine(String host, int port) {
      return read().createSSLEngine(host, port);
    }

    @Override
    protected SSLSessionContext engineGetServerSessionContext() {
      return read().getServerSessionContext();
    }

    @Override
    protected SSLSessionContext engineGetClientSessionContext() {
      return read().getClientSessionContext();
    }
  }
}
`;

/** `nats/NatsReader.java`: reads the events and hands each to the methods with its `@NatsListener`. */
export const natsReaderJava = (packageName: string): string => `package ${packageName}.nats;

import io.nats.client.ConsumerContext;
import io.nats.client.JetStreamApiException;
import io.nats.client.JetStreamStatusCheckedException;
import io.nats.client.Message;
import io.nats.client.impl.NatsJetStreamMetaData;
import jakarta.validation.ConstraintViolation;
import jakarta.validation.ConstraintViolationException;
import jakarta.validation.Valid;
import jakarta.validation.Validator;
import java.io.IOException;
import java.lang.reflect.InvocationTargetException;
import java.lang.reflect.Method;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.TreeSet;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.locks.ReentrantLock;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.aop.support.AopUtils;
import org.springframework.beans.factory.ListableBeanFactory;
import org.springframework.context.SmartLifecycle;
import org.springframework.core.MethodIntrospector;
import org.springframework.core.annotation.AnnotatedElementUtils;
import org.springframework.stereotype.Component;
import org.springframework.util.ReflectionUtils;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.DeserializationFeature;
import tools.jackson.databind.json.JsonMapper;

/** Hands each event to the methods with its {@code @NatsListener}, those of a stream one after the other. It counts as read when they are done. */
@Component
class NatsReader implements SmartLifecycle {
  private static final Logger LOG = LoggerFactory.getLogger(NatsReader.class);
  /** An event whose method failed comes again after this time; others go on meanwhile. */
  private static final Duration RETRY = Duration.ofSeconds(5);
  /** Without a sign for 30 seconds NATS hands an event to another copy of the service. */
  private static final Duration SIGN = Duration.ofSeconds(10);
  /** After this time without an event the service looks whether NATS still knows it. */
  private static final Duration IDLE = Duration.ofSeconds(30);
  /** How long an event in work may take when the service stops. */
  private static final Duration STOP = Duration.ofSeconds(20);

  private final NatsStreams streams;
  private final ListableBeanFactory beans;
  private final Validator validator;
  private final JsonMapper mapper;
  private final Map<String, List<Listener>> listeners = new TreeMap<>();
  private final List<Reader> readers = new ArrayList<>();
  private final ScheduledExecutorService signs = Executors.newSingleThreadScheduledExecutor(Thread.ofPlatform().daemon().name("nats-signs").factory());
  private volatile boolean isRunning;

  NatsReader(NatsStreams streams, ListableBeanFactory beans, Validator validator, JsonMapper json) {
    this.streams = streams;
    this.beans = beans;
    this.validator = validator;
    // A service may add a field to its events before this one knows it.
    this.mapper = json.rebuild().disable(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES).build();
  }

  private record Listener(Object bean, Method method) {}

  /** The service starts only if it can read. */
  @Override
  public void start() {
    findListeners();
    Map<String, Set<String>> subjects = new TreeMap<>();
    listeners.keySet().stream().map(NatsStreams::find).forEach(place -> subjects.computeIfAbsent(place.stream(), stream -> new TreeSet<>()).add(place.subject()));
    subjects.forEach((stream, filters) -> {
      try {
        readers.add(new Reader(stream, filters, streams.open(stream, filters)));
      } catch (IOException | JetStreamApiException error) {
        throw new IllegalStateException("Cannot read the stream " + stream + " of NATS", error);
      }
    });
    isRunning = true;
    readers.forEach(reader -> reader.thread.start());
  }

  private void findListeners() {
    listeners.clear();
    for (String name : beans.getBeanDefinitionNames()) {
      Class<?> type = beans.getType(name);
      if (type == null) continue;
      Map<Method, NatsListener> marked = MethodIntrospector.selectMethods(type, (Method method) -> AnnotatedElementUtils.findMergedAnnotation(method, NatsListener.class));
      marked.forEach((method, listener) -> {
        if (method.getParameterCount() > 1) throw new IllegalStateException(method + " takes more than the event");
        Method callable = AopUtils.selectInvocableMethod(method, type);
        ReflectionUtils.makeAccessible(callable);
        listeners.computeIfAbsent(listener.value(), event -> new ArrayList<>()).add(new Listener(beans.getBean(name), callable));
      });
    }
  }

  /** The events in work are finished; the next ones are left to other copies of the service. */
  @Override
  public void stop() {
    isRunning = false;
    readers.forEach(Reader::stop);
    readers.clear();
  }

  @Override
  public boolean isRunning() {
    return isRunning;
  }

  /** Reads one stream. */
  private final class Reader {
    private final String stream;
    private final Set<String> subjects;
    private final ReentrantLock working = new ReentrantLock();
    private final Thread thread;
    private ConsumerContext consumer;

    Reader(String stream, Set<String> subjects, ConsumerContext consumer) {
      this.stream = stream;
      this.subjects = subjects;
      this.consumer = consumer;
      this.thread = Thread.ofPlatform().name("nats-" + stream).unstarted(this::run);
    }

    void run() {
      while (isRunning) {
        try {
          if (consumer == null) consumer = streams.open(stream, subjects);
          Message message = consumer.next(IDLE);
          if (message == null) consumer = null;
          else take(message);
        } catch (InterruptedException stopped) {
          return;
        } catch (IOException | JetStreamApiException | JetStreamStatusCheckedException | RuntimeException error) {
          consumer = null;
          if (!isRunning) return;
          LOG.error("Cannot read the stream {}, it is tried again", stream, error);
          try {
            Thread.sleep(RETRY);
          } catch (InterruptedException stopped) {
            return;
          }
        }
      }
    }

    private void take(Message message) {
      working.lock();
      try {
        if (isRunning) handle(message);
        else message.nak();
      } finally {
        working.unlock();
      }
    }

    void stop() {
      boolean isIdle = false;
      try {
        isIdle = working.tryLock(STOP.toSeconds(), TimeUnit.SECONDS);
        if (!isIdle) LOG.warn("An event of the stream {} is still in work, it comes again", stream);
        thread.interrupt();
      } catch (InterruptedException error) {
        Thread.currentThread().interrupt();
      } finally {
        if (isIdle) working.unlock();
      }
    }
  }

  private void handle(Message message) {
    NatsJetStreamMetaData data = message.metaData();
    String place = message.getSubject() + ", stream " + data.getStream() + ", message " + data.streamSequence();
    List<Listener> takers = listeners.entrySet().stream().filter(entry -> NatsStreams.find(entry.getKey()).subject().equals(message.getSubject())).flatMap(entry -> entry.getValue().stream()).toList();
    if (takers.isEmpty()) {
      LOG.warn("No method for {}, it comes again", place);
      message.nakWithDelay(RETRY);
      return;
    }
    Set<String> misfits = new TreeSet<>();
    ScheduledFuture<?> sign = signs.scheduleAtFixedRate(message::inProgress, SIGN.toSeconds(), SIGN.toSeconds(), TimeUnit.SECONDS);
    try {
      for (Listener listener : takers) {
        Object[] arguments;
        // Only around the reading: the same error out of a method is one that may pass.
        try {
          arguments = read(listener.method(), message.getData());
        } catch (JacksonException | ConstraintViolationException error) {
          misfits.add(describe(error));
          continue;
        }
        listener.method().invoke(listener.bean(), arguments);
      }
    } catch (InvocationTargetException error) {
      LOG.error("{} failed and comes again", place, hideValues(error.getTargetException()));
      message.nakWithDelay(RETRY);
      return;
    } catch (IllegalAccessException error) {
      throw new IllegalStateException(error);
    } finally {
      sign.cancel(false);
    }
    // An event that is no JSON or does not fit its data type would never fit.
    misfits.forEach(misfit -> LOG.error("Left out {}: it can never be read: {}", place, misfit));
    message.ack();
  }

  private Object[] read(Method method, byte[] value) {
    if (method.getParameterCount() == 0) return new Object[0];
    Object payload = mapper.readValue(value.length == 0 ? "null".getBytes() : value, mapper.constructType(method.getGenericParameterTypes()[0]));
    if (payload == null && method.getParameterTypes()[0] != Object.class) throw new ConstraintViolationException("no content", null);
    if (payload != null && method.getParameters()[0].isAnnotationPresent(Valid.class)) {
      Set<ConstraintViolation<Object>> violations = validator.validate(payload);
      if (!violations.isEmpty()) throw new ConstraintViolationException(violations);
    }
    return new Object[] {payload};
  }

  /** The same failure without its messages: they quote what the event carries, which does not belong in a log. */
  private static Exception hideValues(Throwable error) {
    Exception shown = new Exception(describe(error), error.getCause() == null ? null : hideValues(error.getCause()));
    shown.setStackTrace(error.getStackTrace());
    return shown;
  }

  /** The kind of a failure, with the fields that do not fit: {@code ConstraintViolationException [id: Size]}. */
  private static String describe(Throwable error) {
    String kind = error.getClass().getName();
    if (error instanceof JacksonException unread && !unread.getPath().isEmpty()) {
      return kind + " " + unread.getPath().stream().map(step -> step.getPropertyName() == null ? "" + step.getIndex() : step.getPropertyName()).toList();
    }
    if (error instanceof ConstraintViolationException invalid && invalid.getConstraintViolations() != null) {
      return kind + " " + invalid.getConstraintViolations().stream().map(field -> field.getPropertyPath() + ": " + field.getConstraintDescriptor().getAnnotation().annotationType().getSimpleName()).sorted().toList();
    }
    return kind;
  }
}
`;

/** Spring Boot names no version of the client. */
export const buildDependencies = (isReader: boolean): string => `    <dependency>
      <groupId>io.nats</groupId>
      <artifactId>jnats</artifactId>
      <version>${JNATS_VERSION}</version>
    </dependency>
${isReader ? `    <dependency>
      <groupId>org.springframework</groupId>
      <artifactId>spring-messaging</artifactId>
    </dependency>
` : ''}`;
