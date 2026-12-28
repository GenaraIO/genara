/** internal/kafka/kafka.go. It knows no event: genara/gin writes the typed methods and handlers in internal/api that use it. */
export const KAFKA_GO = `// Package kafka sends and reads messages as JSON.
package kafka

import (
	"bytes"
	"context"
	"crypto/tls"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"maps"
	"os"
	"reflect"
	"runtime/debug"
	"slices"
	"strings"
	"time"

	"github.com/twmb/franz-go/pkg/kgo"
)

const (
	// timeout is how long Kafka may take to answer before a start or a message counts as failed.
	timeout = 10 * time.Second
	// pause is what a message that failed waits for before it is tried again.
	pause = time.Second
)

// reader reads a message for a handler. It returns the call of the handler, or why no try will ever make the message fit:
// a text that names fields and never what they hold, because a message may hold personal data.
type reader func(value []byte) (call func(ctx context.Context) error, misfit string)

// Client is the connection of this service to Kafka: KAFKA_BROKERS, KAFKA_CLIENT_ID, KAFKA_GROUP_ID and KAFKA_SSL say which.
type Client struct {
	readers map[string][]reader
	kafka   *kgo.Client
	stop    context.CancelFunc
	done    chan struct{}
}

// New returns a client that connects with Start.
func New() *Client { return &Client{readers: map[string][]reader{}} }

// On reads a topic: each message is decoded into a T. A message that is no T, or whose fields check does not let pass, is
// logged and skipped; one whose handler returns an error comes again. check may be nil. Call it before Start. Several handlers
// of a topic run one after the other, in the order they came.
func On[T any](client *Client, topic string, check func(payload *T) (fields []string, fits bool), handle func(ctx context.Context, payload T) error) {
	client.readers[topic] = append(client.readers[topic], func(value []byte) (func(ctx context.Context) error, string) {
		payload := new(T)
		if misfit := decode(value, payload); misfit != "" {
			return nil, misfit
		}
		if check != nil {
			if fields, fits := check(payload); !fits {
				return nil, describe("a field is missing or breaks a rule", fields)
			}
		}
		return func(ctx context.Context) error { return handle(ctx, *payload) }, ""
	})
}

func describe(misfit string, fields []string) string {
	if len(fields) == 0 {
		return misfit
	}
	return fmt.Sprintf("%s (%s)", misfit, strings.Join(fields, ", "))
}

// decode returns why a message is no T, in its own words: the errors of encoding/json quote it.
func decode[T any](value []byte, payload *T) string {
	kind := reflect.TypeFor[T]()
	if len(value) == 0 {
		value = []byte("null")
	}
	if !json.Valid(value) {
		return "no JSON"
	}
	if kind.Kind() != reflect.Interface && string(bytes.TrimSpace(value)) == "null" {
		return "no content"
	}
	if json.Unmarshal(value, payload) != nil {
		return describe("another type than the data type has", findMisfits(kind, value, ""))
	}
	return ""
}

// findMisfits names the fields that cannot take what the message has for them.
func findMisfits(kind reflect.Type, value []byte, path string) []string {
	for kind.Kind() == reflect.Pointer {
		kind = kind.Elem()
	}
	if json.Unmarshal(value, reflect.New(kind).Interface()) == nil {
		return nil
	}
	var fields []string
	switch kind.Kind() {
	case reflect.Struct:
		var members map[string]json.RawMessage
		if json.Unmarshal(value, &members) != nil {
			break
		}
		for index := range kind.NumField() {
			field := kind.Field(index)
			name, _, _ := strings.Cut(field.Tag.Get("json"), ",")
			if member, found := members[name]; found && name != "" {
				fields = append(fields, findMisfits(field.Type, member, strings.TrimPrefix(path+"."+name, "."))...)
			}
		}
	case reflect.Slice:
		var items []json.RawMessage
		if json.Unmarshal(value, &items) != nil {
			break
		}
		for _, item := range items {
			fields = append(fields, findMisfits(kind.Elem(), item, path)...)
		}
	}
	if len(fields) == 0 && path != "" {
		return []string{path}
	}
	slices.Sort(fields)
	return slices.Compact(fields)
}

// Start connects, and reads the topics that have a handler until ctx ends or Close is called.
func (client *Client) Start(ctx context.Context) error {
	brokers := strings.Split(read("KAFKA_BROKERS", "localhost:9092"), ",")
	options := []kgo.Opt{
		kgo.SeedBrokers(brokers...),
		kgo.AllowAutoTopicCreation(),
		// A caller of Publish is told after its timeout, also where nobody knows whether the message still arrived.
		kgo.AllowIdempotentProduceCancellation(),
		kgo.WithLogger(logger{}),
	}
	if id := os.Getenv("KAFKA_CLIENT_ID"); id != "" {
		options = append(options, kgo.ClientID(id))
	}
	if os.Getenv("KAFKA_SSL") == "true" {
		options = append(options, kgo.DialTLSConfig(&tls.Config{MinVersion: tls.VersionTLS12}))
	}
	if len(client.readers) > 0 {
		options = append(options,
			kgo.ConsumerGroup(read("KAFKA_GROUP_ID", "default")),
			kgo.ConsumeTopics(slices.Sorted(maps.Keys(client.readers))...),
			// A new group starts with what is sent from now on.
			kgo.ConsumeStartOffset(kgo.NewOffset().AtEnd()),
			// Only a message its handlers are done with counts as read.
			kgo.AutoCommitMarks(),
			kgo.BlockRebalanceOnPoll(),
			// A partition that goes on waits for the fetch of the others to end.
			kgo.FetchMaxWait(pause),
		)
	}
	kafka, err := kgo.NewClient(options...)
	if err != nil {
		return fmt.Errorf("kafka: %w", err)
	}
	ping, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()
	if err := kafka.Ping(ping); err != nil {
		kafka.Close()
		return fmt.Errorf("KAFKA_BROKERS: none of %s answers: %w", strings.Join(brokers, ", "), err)
	}
	client.kafka = kafka
	if len(client.readers) > 0 {
		reading, stop := context.WithCancel(ctx)
		client.stop, client.done = stop, make(chan struct{})
		go client.consume(reading)
	}
	return nil
}

// Close lets the message in work end, says which ones are read and disconnects.
func (client *Client) Close() {
	if client.kafka == nil {
		return
	}
	if client.done != nil {
		leaving, cancel := context.WithTimeout(context.Background(), timeout)
		defer cancel()
		client.stop()
		select {
		case <-client.done:
		case <-leaving.Done():
			slog.Warn("kafka: a handler still runs, its message is read again after the next start")
		}
		client.kafka.AllowRebalance()
		if err := client.kafka.LeaveGroupContext(leaving); err != nil {
			slog.Warn("kafka: did not leave the group", slog.Any("error", err))
		}
	}
	client.kafka.CloseAllowingRebalance()
}

// Publish sends payload to a topic and waits until Kafka has it, 10 seconds at most. Kafka keeps the order of messages with
// the same key.
func (client *Client) Publish(ctx context.Context, topic string, payload any, key ...string) error {
	if client.kafka == nil {
		return errors.New("kafka: the client has not started")
	}
	value, err := json.Marshal(payload)
	if err != nil {
		return fmt.Errorf("kafka: %s: %w", topic, err)
	}
	record := &kgo.Record{Topic: topic, Value: value}
	if len(key) > 0 {
		record.Key = []byte(key[0])
	}
	sending, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()
	sent := make(chan error, 1)
	client.kafka.Produce(sending, record, func(_ *kgo.Record, err error) { sent <- err })
	select {
	case err = <-sent:
	case <-sending.Done():
		// The library drops the record too, but only after the try it is in.
		err = sending.Err()
	}
	if err != nil {
		return fmt.Errorf("kafka: %s was not sent: %w", topic, err)
	}
	return nil
}

// consume hands on one message at a time. One that no handler can read is logged and counts as read. One whose handler fails
// is not lost: the error goes to the log, and its partition stands until the handler takes the message, while the others go on.
func (client *Client) consume(ctx context.Context) {
	defer close(client.done)
	for ctx.Err() == nil {
		fetches := client.kafka.PollRecords(ctx, 1)
		fetches.EachError(func(topic string, partition int32, err error) {
			if ctx.Err() == nil {
				slog.Error("kafka: cannot read", slog.String("topic", topic), slog.Int("partition", int(partition)), slog.Any("error", err))
			}
		})
		for _, record := range fetches.Records() {
			misfits, err := client.handle(record)
			if err != nil {
				slog.Error("kafka: message failed, it is tried again", slog.String("topic", record.Topic), slog.Int("partition", int(record.Partition)), slog.Int64("offset", record.Offset), slog.Any("error", err))
				partition := map[string][]int32{record.Topic: {record.Partition}}
				client.kafka.PauseFetchPartitions(partition)
				client.kafka.SetOffsets(map[string]map[int32]kgo.EpochOffset{record.Topic: {record.Partition: {Epoch: record.LeaderEpoch, Offset: record.Offset}}})
				time.AfterFunc(pause, func() { client.kafka.ResumeFetchPartitions(partition) })
				continue
			}
			if len(misfits) > 0 {
				slog.Error("kafka: skipped a message that does not fit", slog.String("topic", record.Topic), slog.Int("partition", int(record.Partition)), slog.Int64("offset", record.Offset), slog.String("reason", strings.Join(misfits, "; ")))
			}
			client.kafka.MarkCommitRecords(record)
		}
		client.kafka.AllowRebalance()
	}
}

// handle runs with a context of its own: a message in work is finished when the service stops. misfits says why handlers
// did not get the message.
func (client *Client) handle(record *kgo.Record) (misfits []string, err error) {
	defer func() {
		// A panic outside a request would end the whole service.
		if cause := recover(); cause != nil {
			err = fmt.Errorf("panic: %v\\n%s", cause, debug.Stack())
		}
	}()
	for _, read := range client.readers[record.Topic] {
		call, misfit := read(record.Value)
		if misfit != "" {
			if !slices.Contains(misfits, misfit) {
				misfits = append(misfits, misfit)
			}
			continue
		}
		if err := call(context.Background()); err != nil {
			return nil, err
		}
	}
	return misfits, nil
}

func read(key, fallback string) string {
	if value := os.Getenv(key); value != "" {
		return value
	}
	return fallback
}

// logger writes what the library has to say into the log of the service.
type logger struct{}

func (logger) Level() kgo.LogLevel { return kgo.LogLevelWarn }

func (logger) Log(level kgo.LogLevel, message string, values ...any) {
	severity := slog.LevelWarn
	if level == kgo.LogLevelError {
		severity = slog.LevelError
	}
	slog.Log(context.Background(), severity, "kafka: "+message, values...)
}
`;

// Resolved with `go mod tidy` on Go 1.27.5 beside what genara/gin requires: it adds these lines and changes no other.
const DIRECT = ['github.com/twmb/franz-go v1.22.5'];
const INDIRECT = ['github.com/klauspost/compress v1.20.5 // indirect', 'github.com/pierrec/lz4/v4 v4.1.34 // indirect', 'github.com/twmb/franz-go/pkg/kmsg v1.15.3 // indirect'];
const SUMS = `github.com/klauspost/compress v1.20.5 h1:rJj5VjH4xQxbnLphg6eqUcDxRFCw1jpMdDY9qXlrwSs=
github.com/klauspost/compress v1.20.5/go.mod h1:LUdAzn7YLVvxLpc7y3V1m40wESHTgc1422pwwBSKYuI=
github.com/pierrec/lz4/v4 v4.1.34 h1:5cPY8+z/ffHDpF6Pvv5FffjtZOJJQEiG75267Ol3QtU=
github.com/pierrec/lz4/v4 v4.1.34/go.mod h1:R7aiqKav9M7+k1JW19D7y7rcavDvw9Te/YTdFJyNXBs=
github.com/twmb/franz-go v1.22.5 h1:j3znfWxoDZa3LnIzPBIY3aEZMTUG2f4V5l/mCmF7164=
github.com/twmb/franz-go v1.22.5/go.mod h1:Qu1uw7FWonC9hwynbBSSsoRY3C4m6PKqJw/CZaOOqKM=
github.com/twmb/franz-go/pkg/kmsg v1.15.3 h1:fMxHkXdd2WvlwHQ08lpL+roFh0CY+Qd22Ksieur76Nc=
github.com/twmb/franz-go/pkg/kmsg v1.15.3/go.mod h1:sGkGxKexpRLBThFHJLjjywcyfkK09qB/g+X+wFWZQ/A=`.split('\n');

/** Puts each line where tidy sorts it. One another plugin put there already, such as genara/nats, stays the only one. */
function insertLines(text: string, additions: string[]): string {
  const lines = text.trimEnd().split('\n');
  for (const addition of additions) {
    if (lines.includes(addition)) continue;
    const next = lines.findIndex((line) => line > addition);
    lines.splice(next === -1 ? lines.length : next, 0, addition);
  }
  return `${lines.join('\n')}\n`;
}

/** go.mod with the client: genara/gin writes one block of direct requirements and one of indirect ones, and other plugins keep them. */
export function addRequirements(goMod: string): string {
  const [head, direct, indirect, ...more] = goMod.split('require (\n');
  if (direct === undefined || indirect === undefined || more.length > 0) throw new Error('go.mod does not have the two require blocks genara/gin writes');
  const fill = (block: string, additions: string[]): string => {
    const end = block.indexOf(')\n');
    return `${insertLines(block.slice(0, end), additions.map((line) => `\t${line}`))}${block.slice(end)}`;
  };
  return [head, fill(direct, DIRECT), fill(indirect, INDIRECT)].join('require (\n');
}

export const addSums = (goSum: string): string => insertLines(goSum, SUMS);
