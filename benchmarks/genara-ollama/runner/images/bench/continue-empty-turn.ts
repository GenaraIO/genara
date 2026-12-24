// Ollama 0.40 sometimes ends a turn with thinking only (ollama/ollama#18916); Pi takes that as done.
const NUDGE = 'Continue.';
const LIMIT = 3;
// Accepts Ollama's tool-call parser errors such as "expected element type <function> but have <parameter>"; any other error stays an error.
const PARSE_ERROR = /expected element type|tool call parsing failed/;

function isEmptyStop(message: any): boolean {
  if (message.stopReason !== 'stop') return false;
  return !(message.content ?? []).some((c: any) => c.type === 'toolCall' || (c.type === 'text' && c.text.trim() !== ''));
}

function isParseError(message: any): boolean {
  return message.stopReason === 'error' && PARSE_ERROR.test(message.errorMessage ?? '');
}

export default function (pi: any) {
  let sent = 0;
  pi.on('agent_end', (event: any) => {
    const last = [...(event.messages ?? [])].reverse().find((m: any) => m.role === 'assistant');
    if (!last || sent >= LIMIT || !(isEmptyStop(last) || isParseError(last))) return;
    sent += 1;
    pi.sendUserMessage(NUDGE, { deliverAs: 'followUp' });
  });
}
