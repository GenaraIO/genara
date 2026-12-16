/** The 25 keywords of https://go.dev/ref/spec#Keywords (read 2026-11-27). */
export const GO_KEYWORDS: ReadonlySet<string> = new Set([
  'break', 'case', 'chan', 'const', 'continue', 'default', 'defer', 'else', 'fallthrough', 'for', 'func', 'go', 'goto',
  'if', 'import', 'interface', 'map', 'package', 'range', 'return', 'select', 'struct', 'switch', 'type', 'var',
]);

/**
 * The predeclared identifiers of https://go.dev/ref/spec#Predeclared_identifiers (read 2026-11-27). Legal names, but a
 * package-level one shadows the builtin for the whole package: a variable `string` breaks every later `string` type.
 */
export const GO_PREDECLARED: ReadonlySet<string> = new Set([
  'any', 'bool', 'byte', 'comparable', 'complex64', 'complex128', 'error', 'float32', 'float64', 'int', 'int8', 'int16',
  'int32', 'int64', 'rune', 'string', 'uint', 'uint8', 'uint16', 'uint32', 'uint64', 'uintptr',
  'true', 'false', 'iota', 'nil',
  'append', 'cap', 'clear', 'close', 'complex', 'copy', 'delete', 'imag', 'len', 'make', 'max', 'min', 'new', 'panic',
  'print', 'println', 'real', 'recover',
]);

/** Keywords and predeclared identifiers: what an unexported generated name must not be. */
export const GO_RESERVED_WORDS: ReadonlySet<string> = new Set([...GO_KEYWORDS, ...GO_PREDECLARED]);

/**
 * golint's `commonInitialisms` (https://github.com/golang/lint/blob/master/lint.go, read 2026-11-27): Go writes these
 * in one case, `UserID` and `userID`, never `UserId`.
 */
export const GO_INITIALISMS: ReadonlySet<string> = new Set([
  'ACL', 'API', 'ASCII', 'CPU', 'CSS', 'DNS', 'EOF', 'GUID', 'HTML', 'HTTP', 'HTTPS', 'ID', 'IP', 'JSON', 'LHS', 'QPS',
  'RAM', 'RHS', 'RPC', 'SLA', 'SMTP', 'SQL', 'SSH', 'TCP', 'TLS', 'TTL', 'UDP', 'UI', 'UID', 'UUID', 'URI', 'URL', 'UTF8',
  'VM', 'XML', 'XMPP', 'XSRF', 'XSS',
]);

/**
 * The last parts of a file name `go build` reads as a constraint (go/build syslist.go, Go 1.27): `x_test.go` is a test,
 * `x_linux.go` builds on Linux only. A generated file never ends in one of them.
 */
export const GO_FILE_SUFFIXES: ReadonlySet<string> = new Set([
  'test',
  'aix', 'android', 'darwin', 'dragonfly', 'freebsd', 'hurd', 'illumos', 'ios', 'js', 'linux', 'nacl', 'netbsd', 'openbsd',
  'plan9', 'solaris', 'wasip1', 'windows', 'zos',
  '386', 'amd64', 'amd64p32', 'arm', 'armbe', 'arm64', 'arm64be', 'loong64', 'mips', 'mipsle', 'mips64', 'mips64le',
  'mips64p32', 'mips64p32le', 'ppc', 'ppc64', 'ppc64le', 'riscv', 'riscv64', 's390', 's390x', 'sparc', 'sparc64', 'wasm',
]);
