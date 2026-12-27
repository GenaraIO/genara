import type { ResolvedDataType } from '@genara-io/plugin-sdk';
import type { AppEvent, AppEvents } from './flows.js';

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

const buildSender = ({ topic, send, payload }: AppEvent): string => `
  public void ${send}(${buildPayloadType(payload)} payload) {
    ${send}(payload, null);
  }

  /** Events with the same key are read in the order they were sent. */
  public void ${send}(${buildPayloadType(payload)} payload, String key) {
    send(${formatString(topic)}, key, payload);
  }
`;

/** `kafka/KafkaPublisher.java`: two methods per event the app sends, with a key and without one. */
export function kafkaPublisherJava(packageName: string, { published }: AppEvents): string {
  const records = new Set(published.flatMap(({ payload }) => (payload && !payload.isPredefined ? [buildRecordName(payload.name)] : [])));
  const imports = published.flatMap(({ payload }) => TYPE_IMPORTS[buildPayloadType(payload)] ?? []);
  const [include, template, failures, component, mapper] = [
    'com.fasterxml.jackson.annotation.JsonInclude',
    'org.springframework.kafka.core.KafkaTemplate',
    'org.springframework.kafka.support.LoggingProducerListener',
    'org.springframework.stereotype.Component',
    'tools.jackson.databind.json.JsonMapper',
  ].map((path) => useClass(records, path, imports));
  return `package ${packageName}.kafka;

${records.size === 0 ? '' : `import ${packageName}.model.*;\n`}${formatImports(imports)}
/** Sends the events of this service as JSON, each to the topic of its name. */
@${component}
public class KafkaPublisher {
  private final ${template}<String, String> kafka;
  private final ${mapper} mapper;

  KafkaPublisher(${template}<String, String> kafka, ${mapper} json) {
    this.kafka = kafka;
    // What an event carries does not belong in the log line of one that could not be sent.
    ${failures}<String, String> failures = new ${failures}<>();
    failures.setIncludeContents(false);
    kafka.setProducerListener(failures);
    // A missing value is left out: not every reader takes null for it.
    this.mapper = json.rebuild().changeDefaultPropertyInclusion(values -> values.withValueInclusion(${include}.Include.NON_NULL)).build();
  }
${published.map(buildSender).join('')}
  /** Returns once Kafka has the event, and throws if it does not take it. */
  private void send(String topic, String key, Object payload) {
    kafka.send(topic, key, mapper.writeValueAsString(payload)).join();
  }
}
`;
}

/** `kafka/KafkaConfiguration.java`: how the app reads events. */
export const kafkaConfigurationJava = (packageName: string): string => `package ${packageName}.kafka;

import java.lang.reflect.Type;
import java.util.Map;
import org.apache.kafka.clients.consumer.ConsumerRecord;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.kafka.annotation.KafkaListener;
import org.springframework.kafka.annotation.KafkaListenerConfigurer;
import org.springframework.kafka.config.KafkaListenerEndpointRegistrar;
import org.springframework.kafka.listener.DefaultErrorHandler;
import org.springframework.kafka.listener.ListenerExecutionFailedException;
import org.springframework.kafka.support.KafkaNull;
import org.springframework.kafka.support.converter.ConversionException;
import org.springframework.kafka.support.converter.JacksonJsonMessageConverter;
import org.springframework.messaging.handler.annotation.support.MethodArgumentNotValidException;
import org.springframework.util.backoff.FixedBackOff;
import org.springframework.validation.beanvalidation.LocalValidatorFactoryBean;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.DeserializationFeature;
import tools.jackson.databind.json.JsonMapper;

/** How this service reads events: as JSON, into the type of the parameter of each {@code @KafkaListener}. */
@Configuration
class KafkaConfiguration implements KafkaListenerConfigurer {
  private static final Logger LOG = LoggerFactory.getLogger(KafkaConfiguration.class);

  private final LocalValidatorFactoryBean validator;

  KafkaConfiguration(LocalValidatorFactoryBean validator) {
    this.validator = validator;
  }

  /** Without it {@code @Valid} at a listener would check nothing. */
  @Override
  public void configureKafkaListeners(KafkaListenerEndpointRegistrar registrar) {
    registrar.setValidator(validator);
  }

  @Bean
  JacksonJsonMessageConverter eventConverter(JsonMapper json) {
    // A service may add a field to its events before this one knows it.
    return new JacksonJsonMessageConverter(json.rebuild().disable(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES).build()) {
      @Override
      protected Object extractAndConvertValue(ConsumerRecord<?, ?> event, Type type) {
        Object value = super.extractAndConvertValue(event, type);
        // The JSON text null is an event without content, as one without any text is.
        return value == null ? KafkaNull.INSTANCE : value;
      }
    };
  }

  /**
   * An event that is no JSON or does not fit its data type is logged once and left out: it would never fit. Any other
   * failure is logged and the event read again every second, while the ones behind it in its partition wait: none is lost.
   */
  @Bean
  DefaultErrorHandler eventErrors() {
    DefaultErrorHandler errors = new DefaultErrorHandler(
        (event, error) -> LOG.error("Left out {}-{}@{}, which can never be read: {}", event.topic(), event.partition(), event.offset(), describe(findMisfit(event, error))),
        new FixedBackOff(1000, FixedBackOff.UNLIMITED_ATTEMPTS));
    // Spring's own list goes by class, also that of a cause: it would leave out an event whose handler throws one of them.
    errors.setClassifications(Map.of(), true);
    errors.setBackOffFunction((event, error) -> findMisfit(event, error) == null ? null : new FixedBackOff(0, 0));
    errors.setRetryListeners((event, error, attempt) -> {
      if (findMisfit(event, error) == null) {
        LOG.error("Attempt {} to read {}-{}@{} failed", attempt, event.topic(), event.partition(), event.offset(), hideValues(error));
      }
    });
    return errors;
  }

  /** Why an event can never be read, or null where a handler failed: only Spring names the event itself or the parameter of the listener. */
  private static Throwable findMisfit(ConsumerRecord<?, ?> event, Throwable error) {
    Throwable failure = error instanceof ListenerExecutionFailedException ? error.getCause() : error;
    if (failure instanceof ConversionException unread && unread.getRecord() == event) return unread.getCause();
    return failure instanceof MethodArgumentNotValidException invalid && invalid.getMethodParameter().hasMethodAnnotation(KafkaListener.class) ? failure : null;
  }

  /** The same failure without its messages: they quote what the event carries, which does not belong in a log. */
  private static Exception hideValues(Throwable error) {
    Exception shown = new Exception(describe(error), error.getCause() == null ? null : hideValues(error.getCause()));
    shown.setStackTrace(error.getStackTrace());
    return shown;
  }

  /** The kind of a failure, with the fields that do not fit: {@code MethodArgumentNotValidException [id: Size]}. */
  private static String describe(Throwable error) {
    String kind = error.getClass().getName();
    if (error instanceof JacksonException unread && !unread.getPath().isEmpty()) {
      return kind + " " + unread.getPath().stream().map(step -> step.getPropertyName() == null ? "" + step.getIndex() : step.getPropertyName()).toList();
    }
    if (error instanceof MethodArgumentNotValidException invalid && invalid.getBindingResult() != null) {
      return kind + " " + invalid.getBindingResult().getFieldErrors().stream().map(field -> field.getField() + ": " + field.getCode()).sorted().toList();
    }
    return kind;
  }
}
`;

/** The starter of Spring Boot, whose parent also names its version. */
export const KAFKA_DEPENDENCY = `    <dependency>
      <groupId>org.springframework.boot</groupId>
      <artifactId>spring-boot-starter-kafka</artifactId>
    </dependency>
`;

/** The settings below \`spring:\`; an app without the variables talks to a broker on its own machine. */
export const KAFKA_SETTINGS = `  kafka:
    bootstrap-servers: \${KAFKA_BROKERS:localhost:9092}
    client-id: \${KAFKA_CLIENT_ID:\${spring.application.name}}
    security:
      protocol: \${kafka-protocol.\${KAFKA_SSL:false}}
    consumer:
      group-id: \${KAFKA_GROUP_ID:\${spring.application.name}}
`;

/** The block at the end: what the two values of KAFKA_SSL stand for. Any other value stops the start. */
export const KAFKA_PROTOCOLS = `kafka-protocol:
  "true": SSL
  "false": PLAINTEXT
`;
