import { formatGoString } from '@genara-io/plugin-sdk/declaration';
import type { App } from './app.js';
import { listByName } from './flows.js';

const buildHead = ({ name, events, streams }: App): string => `// Package nats sends and reads the events of this service as JSON over NATS JetStream.
package nats

import (
	"bytes"
	"context"
	"crypto/tls"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"os"
	"path/filepath"
	"reflect"
	"runtime/debug"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/nats-io/nats.go"
	"github.com/nats-io/nats.go/jetstream"
)

const (
	// app is what NATS knows this service by: its copies share the events.
	app = ${formatGoString(name)}
	// timeout is how long NATS may take to answer before a start or a message counts as failed.
	timeout = 10 * time.Second
	// pause is what a message that failed waits for before it comes again; others go on meanwhile.
	pause = 5 * time.Second
	// sign is how often a message in work is reported: without one for 30 seconds NATS hands it to another copy of the service.
	sign = 10 * time.Second
	// idle is the time without a message after which the service looks whether NATS still knows it.
	idle = 30 * time.Second
)

// place is where an event of the model lies.
type place struct{ stream, subject string }

// places has the events this service sends or reads, by the name the model gives them.
var places = map[string]place{
${alignEntries(listByName([...events.published, ...events.consumed]).map((event) => [`${formatGoString(event.name)}:`, `{${formatGoString(event.stream)}, ${formatGoString(event.subject)}},`]))}
}

// streams has all subjects of these streams, also those of other services: whoever comes first creates the stream.
var streams = map[string]jetstream.StreamConfig{
${alignEntries(streams.map((stream) => [`${formatGoString(stream.name)}:`, `{Name: ${formatGoString(stream.name)}, Subjects: []string{${stream.subjects.map(formatGoString).join(', ')}}${stream.isWorkQueue ? ', Retention: jetstream.WorkQueuePolicy' : ''}},`]))}
}
`;

/** The entries of a map as gofmt aligns them. */
const alignEntries = (entries: string[][]): string => {
  const width = Math.max(...entries.map(([key]) => key!.length));
  return entries.map(([key, value]) => `\t${key!.padEnd(width)} ${value}`).join('\n');
};

const BODY = `
// reader reads a message for a handler. It returns the call of the handler, or why no try will ever make the message fit:
// a text that names fields and never what they hold, because a message may hold personal data.
type reader func(value []byte) (call func(ctx context.Context) error, misfit string)

// Client is the connection of this service to NATS: NATS_URL says where that is.
type Client struct {
	readers    map[string][]reader
	connection *nats.Conn
	stream     jetstream.JetStream
	stop       context.CancelFunc
	reading    sync.WaitGroup
}

// New returns a client that connects with Start.
func New() *Client { return &Client{readers: map[string][]reader{}} }

// On reads an event: each message is decoded into a T. A message that is no T, or whose fields check does not let pass, is
// logged and skipped; one whose handler returns an error comes again. check may be nil. Call it before Start. Several handlers
// of an event run one after the other, in the order they came.
func On[T any](client *Client, event string, check func(payload *T) (fields []string, fits bool), handle func(ctx context.Context, payload T) error) {
	client.readers[event] = append(client.readers[event], func(value []byte) (func(ctx context.Context) error, string) {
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

// Start connects, and reads the events that have a handler until ctx ends or Close is called.
func (client *Client) Start(ctx context.Context) error {
	servers := read("NATS_URL", nats.DefaultURL)
	options := []nats.Option{nats.Name(app), nats.MaxReconnects(-1), nats.Timeout(timeout), nats.ErrorHandler(report)}
	if prefix := os.Getenv("NATS_INBOX_PREFIX"); prefix != "" {
		options = append(options, nats.CustomInboxPrefix(prefix))
	}
	// A tls:// address brings the certificate of SPIRE along, where the pod has one; it is read again for every connection.
	folder := read("SPIFFE_CERT_DIR", "/certs/spiffe")
	certificate := filepath.Join(folder, "fullchain.pem")
	if _, err := os.Stat(certificate); err == nil && strings.Contains(servers, "tls://") {
		options = append(options, nats.Secure(&tls.Config{MinVersion: tls.VersionTLS12}), nats.ClientCert(certificate, filepath.Join(folder, "privkey.pem")), nats.RootCAs(filepath.Join(folder, "bundle.pem")))
	}
	connection, err := nats.Connect(servers, options...)
	if err != nil {
		return fmt.Errorf("NATS_URL: %w", err)
	}
	stream, err := jetstream.NewWithAPIPrefix(connection, read("NATS_JS_API_PREFIX", "$JS.API"))
	if err != nil {
		connection.Close()
		return fmt.Errorf("nats: %w", err)
	}
	client.connection, client.stream = connection, stream
	reading, stop := context.WithCancel(ctx)
	client.stop = stop
	for name, subjects := range client.listSubjects() {
		consumer, err := client.open(ctx, name, subjects)
		if err != nil {
			client.Close()
			return fmt.Errorf("nats: cannot read %s: %w", name, err)
		}
		client.reading.Go(func() { client.consume(reading, name, subjects, consumer) })
	}
	return nil
}

// Close lets the messages in work end and disconnects.
func (client *Client) Close() {
	if client.connection == nil {
		return
	}
	client.stop()
	done := make(chan struct{})
	go func() {
		client.reading.Wait()
		close(done)
	}()
	select {
	case <-done:
	case <-time.After(timeout):
		slog.Warn("nats: a handler still runs, its message comes again")
	}
	if err := client.connection.FlushTimeout(timeout); err != nil {
		slog.Warn("nats: the last answers did not get through", slog.Any("error", err))
	}
	client.connection.Close()
}

// Publish sends payload as an event and waits until a stream has it, 10 seconds at most. NATS keeps the messages of a
// stream in one order, so a key says nothing here.
func (client *Client) Publish(ctx context.Context, event string, payload any, _ ...string) error {
	if client.connection == nil {
		return errors.New("nats: the client has not started")
	}
	value, err := json.Marshal(payload)
	if err != nil {
		return fmt.Errorf("nats: %s: %w", event, err)
	}
	sending, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()
	to := places[event]
	_, err = client.stream.Publish(sending, to.subject, value)
	if errors.Is(err, jetstream.ErrNoStreamResponse) {
		if err = client.ensure(sending, to.stream); err == nil {
			_, err = client.stream.Publish(sending, to.subject, value)
		}
	}
	if err != nil {
		return fmt.Errorf("nats: %s was not sent: %w", event, err)
	}
	return nil
}

// ensure creates a stream, or gives it the subjects it lacks.
func (client *Client) ensure(ctx context.Context, name string) error {
	wanted := streams[name]
	stream, err := client.stream.Stream(ctx, name)
	if errors.Is(err, jetstream.ErrStreamNotFound) {
		_, err = client.stream.CreateStream(ctx, wanted)
		return err
	}
	if err != nil {
		return err
	}
	config := stream.CachedInfo().Config
	config.Subjects = slices.Compact(slices.Sorted(slices.Values(append(slices.Clone(config.Subjects), wanted.Subjects...))))
	_, err = client.stream.UpdateStream(ctx, config)
	return err
}

// listSubjects has what this service reads, by stream.
func (client *Client) listSubjects() map[string][]string {
	subjects := map[string][]string{}
	for event := range client.readers {
		from := places[event]
		subjects[from.stream] = append(subjects[from.stream], from.subject)
	}
	for name := range subjects {
		slices.Sort(subjects[name])
	}
	return subjects
}

// open returns the place of this service in a stream. Where the platform created it, the service only looks it up.
func (client *Client) open(ctx context.Context, name string, subjects []string) (jetstream.Consumer, error) {
	opening, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()
	consumer, err := client.stream.Consumer(opening, name, app)
	known := []string{}
	switch {
	case err == nil:
		config := consumer.CachedInfo().Config
		known = append(slices.Clone(config.FilterSubjects), config.FilterSubject)
		known = slices.DeleteFunc(known, func(subject string) bool { return subject == "" })
		slices.Sort(known)
		if slices.Equal(known, subjects) {
			return consumer, nil
		}
	case !errors.Is(err, jetstream.ErrConsumerNotFound) && !errors.Is(err, jetstream.ErrStreamNotFound):
		return nil, err
	}
	config := jetstream.ConsumerConfig{Durable: app, FilterSubjects: subjects, AckPolicy: jetstream.AckExplicitPolicy}
	changed, err := client.stream.CreateOrUpdateConsumer(opening, name, config)
	if err != nil {
		if err = client.ensure(opening, name); err == nil {
			changed, err = client.stream.CreateOrUpdateConsumer(opening, name, config)
		}
	}
	if err != nil {
		// One that gets more than the service reads will do.
		if consumer != nil && !slices.ContainsFunc(subjects, func(subject string) bool { return !slices.Contains(known, subject) }) {
			return consumer, nil
		}
		return nil, err
	}
	return changed, nil
}

// consume hands on one message of a stream at a time.
func (client *Client) consume(ctx context.Context, name string, subjects []string, consumer jetstream.Consumer) {
	for ctx.Err() == nil {
		var err error
		if consumer == nil {
			consumer, err = client.open(ctx, name, subjects)
		}
		if err == nil {
			waiting, cancel := context.WithTimeout(ctx, idle)
			var message jetstream.Msg
			message, err = consumer.Next(jetstream.FetchContext(waiting))
			cancel()
			if err == nil {
				client.answer(message)
				continue
			}
		}
		if ctx.Err() != nil {
			return
		}
		consumer = nil
		if errors.Is(err, nats.ErrTimeout) || errors.Is(err, context.DeadlineExceeded) || errors.Is(err, jetstream.ErrNoMessages) {
			continue
		}
		slog.Error("nats: cannot read, it is tried again", slog.String("stream", name), slog.Any("error", err))
		select {
		case <-ctx.Done():
		case <-time.After(pause):
		}
	}
}

// answer tells NATS what became of a message. One that no handler can read is logged and counts as read. One whose handler
// fails is not lost: the error goes to the log, and the message comes again until the handler takes it.
func (client *Client) answer(message jetstream.Msg) {
	where := []any{slog.String("subject", message.Subject())}
	if metadata, err := message.Metadata(); err == nil {
		where = append(where, slog.String("stream", metadata.Stream), slog.Uint64("message", metadata.Sequence.Stream))
	}
	done := make(chan struct{})
	go func() {
		ticker := time.NewTicker(sign)
		defer ticker.Stop()
		for {
			select {
			case <-done:
				return
			case <-ticker.C:
				_ = message.InProgress()
			}
		}
	}()
	misfits, err := client.handle(message)
	close(done)
	if err != nil {
		slog.Error("nats: message failed, it comes again", append(where, slog.Any("error", err))...)
		err = message.NakWithDelay(pause)
	} else {
		if len(misfits) > 0 {
			slog.Error("nats: skipped a message that does not fit", append(where, slog.String("reason", strings.Join(misfits, "; ")))...)
		}
		err = message.Ack()
	}
	if err != nil {
		slog.Error("nats: the answer did not get through, the message comes again", append(where, slog.Any("error", err))...)
	}
}

// handle runs with a context of its own: a message in work is finished when the service stops. misfits says why handlers
// did not get the message.
func (client *Client) handle(message jetstream.Msg) (misfits []string, err error) {
	defer func() {
		// A panic outside a request would end the whole service.
		if cause := recover(); cause != nil {
			err = fmt.Errorf("panic: %v\\n%s", cause, debug.Stack())
		}
	}()
	isRead := false
	for event, readers := range client.readers {
		if places[event].subject != message.Subject() {
			continue
		}
		isRead = true
		for _, read := range readers {
			call, misfit := read(message.Data())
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
	}
	if !isRead {
		return nil, errors.New("no handler")
	}
	return misfits, nil
}

func read(key, fallback string) string {
	if value := os.Getenv(key); value != "" {
		return value
	}
	return fallback
}

// report writes what the library has to say into the log of the service.
func report(_ *nats.Conn, _ *nats.Subscription, err error) {
	slog.Warn("nats: the connection reports", slog.Any("error", err))
}
`;

/** internal/nats/nats.go. It knows where each event lies, but no data type: genara/gin writes the typed methods and handlers in internal/api that use it. */
export const natsGo = (app: App): string => `${buildHead(app)}${BODY}`;

// Resolved with `go mod tidy` on Go 1.27.5 beside what genara/gin requires: it adds these lines and changes no other.
const DIRECT = ['github.com/nats-io/nats.go v1.56.0'];
const INDIRECT = ['github.com/klauspost/compress v1.20.5 // indirect', 'github.com/nats-io/nkeys v0.4.16 // indirect', 'github.com/nats-io/nuid v1.0.1 // indirect'];
const SUMS = `github.com/klauspost/compress v1.20.5 h1:rJj5VjH4xQxbnLphg6eqUcDxRFCw1jpMdDY9qXlrwSs=
github.com/klauspost/compress v1.20.5/go.mod h1:LUdAzn7YLVvxLpc7y3V1m40wESHTgc1422pwwBSKYuI=
github.com/nats-io/nats.go v1.56.0 h1:z1p2yNGsIEoz1j6QhRMmZi4WEiaPBXBeg6qMIM27wzY=
github.com/nats-io/nats.go v1.56.0/go.mod h1:y+DZoD1oBOYfZTU681eTUiUjI0vbqYGixNVFHcjHJ0k=
github.com/nats-io/nkeys v0.4.16 h1:rd5oAuLOb8mnAycB0xleuEBNS1pVVnN0fv/FF34Eypg=
github.com/nats-io/nkeys v0.4.16/go.mod h1:llLgWoI0o4z/Q57q2R1kHfmocyhGV6VG/U18Glg1Afs=
github.com/nats-io/nuid v1.0.1 h1:5iA8DT8V7q8WK2EScv2padNa/rTESc1KdnPw4TC2paw=
github.com/nats-io/nuid v1.0.1/go.mod h1:19wcPz3Ph3q0Jbyiqsd0kePYG7A95tJPxeL+1OSON2c=`.split('\n');

/** Puts each line where tidy sorts it. One another plugin put there already, such as genara/kafka, stays the only one. */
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
