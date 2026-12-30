/**
 * `keyword.kwlist` of CPython 3.12. Soft keywords (`match`, `case`, `type`, `_`) are left out on
 * purpose: they are legal names. Unlike TypeScript, Python rejects these as attribute names too.
 */
export const PYTHON_RESERVED_WORDS: ReadonlySet<string> = new Set([
  'False', 'None', 'True', 'and', 'as', 'assert', 'async', 'await', 'break', 'class', 'continue',
  'def', 'del', 'elif', 'else', 'except', 'finally', 'for', 'from', 'global', 'if', 'import',
  'in', 'is', 'lambda', 'nonlocal', 'not', 'or', 'pass', 'raise', 'return', 'try', 'while',
  'with', 'yield',
]);

/**
 * Every public name of the `builtins` module, as `dir(builtins)` lists it in CPython 3.14, plus
 * `frozendict` and `sentinel` from https://docs.python.org/3/library/functions.html (read
 * 2026-11-20). A module-level function or class with one of these names shadows it for the rest of
 * the module: a handler `list` turns the next `-> list[X]` into a TypeError at import.
 */
export const PYTHON_BUILTIN_NAMES: ReadonlySet<string> = new Set([
  // Functions and types (library/functions.html).
  'abs', 'aiter', 'all', 'anext', 'any', 'ascii', 'bin', 'bool', 'breakpoint', 'bytearray', 'bytes',
  'callable', 'chr', 'classmethod', 'compile', 'complex', 'delattr', 'dict', 'dir', 'divmod',
  'enumerate', 'eval', 'exec', 'filter', 'float', 'format', 'frozendict', 'frozenset', 'getattr',
  'globals', 'hasattr', 'hash', 'help', 'hex', 'id', 'input', 'int', 'isinstance', 'issubclass',
  'iter', 'len', 'list', 'locals', 'map', 'max', 'memoryview', 'min', 'next', 'object', 'oct',
  'open', 'ord', 'pow', 'print', 'property', 'range', 'repr', 'reversed', 'round', 'sentinel', 'set',
  'setattr', 'slice', 'sorted', 'staticmethod', 'str', 'sum', 'super', 'tuple', 'type', 'vars', 'zip',
  // Constants (library/constants.html), the site module's among them.
  'Ellipsis', 'NotImplemented', 'copyright', 'credits', 'exit', 'license', 'quit',
  // Exceptions and warnings (library/exceptions.html).
  'ArithmeticError', 'AssertionError', 'AttributeError', 'BaseException', 'BaseExceptionGroup',
  'BlockingIOError', 'BrokenPipeError', 'BufferError', 'BytesWarning', 'ChildProcessError',
  'ConnectionAbortedError', 'ConnectionError', 'ConnectionRefusedError', 'ConnectionResetError',
  'DeprecationWarning', 'EOFError', 'EncodingWarning', 'EnvironmentError', 'Exception',
  'ExceptionGroup', 'FileExistsError', 'FileNotFoundError', 'FloatingPointError', 'FutureWarning',
  'GeneratorExit', 'IOError', 'ImportError', 'ImportWarning', 'IndentationError', 'IndexError',
  'InterruptedError', 'IsADirectoryError', 'KeyError', 'KeyboardInterrupt', 'LookupError',
  'MemoryError', 'ModuleNotFoundError', 'NameError', 'NotADirectoryError', 'NotImplementedError',
  'OSError', 'OverflowError', 'PendingDeprecationWarning', 'PermissionError', 'ProcessLookupError',
  'PythonFinalizationError', 'RecursionError', 'ReferenceError', 'ResourceWarning', 'RuntimeError',
  'RuntimeWarning', 'StopAsyncIteration', 'StopIteration', 'SyntaxError', 'SyntaxWarning',
  'SystemError', 'SystemExit', 'TabError', 'TimeoutError', 'TypeError', 'UnboundLocalError',
  'UnicodeDecodeError', 'UnicodeEncodeError', 'UnicodeError', 'UnicodeTranslateError',
  'UnicodeWarning', 'UserWarning', 'ValueError', 'Warning', 'ZeroDivisionError',
]);

/**
 * Type names the Python mappings import into the generated module (`from datetime import date`).
 * A field `date: date | None = None` binds `date` to None for the class body, exactly as a builtin would.
 */
export const PYTHON_IMPORTED_TYPE_NAMES: ReadonlySet<string> = new Set([
  'date', 'datetime', 'time', 'Decimal', 'UUID', 'Any', 'Annotated', 'Field', 'ConfigDict', 'BaseModel',
  'EmailStr', 'AnyUrl', 'SQLModel', 'Enum',
]);

/**
 * The public names of pydantic's BaseModel that start with `model_`, as `dir(BaseModel)` lists them in 2.14. A field
 * `model_config` stops the import, one of the methods too, and the others hide what pydantic itself reads.
 */
export const PYDANTIC_MODEL_NAMES: ReadonlySet<string> = new Set([
  'model_computed_fields', 'model_config', 'model_construct', 'model_copy', 'model_dump', 'model_dump_json',
  'model_extra', 'model_fields', 'model_fields_set', 'model_json_schema', 'model_parametrized_name',
  'model_post_init', 'model_rebuild', 'model_validate', 'model_validate_json', 'model_validate_strings',
]);

/**
 * The builtin types an annotation names. A data type keeps its spec name for the round trip, so
 * only these are escaped there: a class `list` turns every later `list[X]` into its own subscript.
 */
export const PYTHON_ANNOTATION_BUILTINS: ReadonlySet<string> = new Set([
  'bool', 'bytearray', 'bytes', 'complex', 'dict', 'float', 'frozenset', 'int', 'list', 'memoryview',
  'object', 'set', 'str', 'tuple', 'type',
]);
