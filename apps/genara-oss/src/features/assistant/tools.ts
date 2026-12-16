"use client";

import { errorText, translate } from "@/i18n";
import { assistantField, assistantFields } from "./fieldRegistry";
import { requestChoice, type ChoiceOption } from "./askUser";
import type { ToolDefinition, ToolResult } from "./types";

// Browser-tab tools only; everything touching the project comes from the Genara MCP server.
const FIELD_VALUE_LIMIT = 4000;

let choiceCounter = 0;

export const assistantTools: ToolDefinition[] = [
  {
    type: "function",
    function: {
      name: "list_fields",
      description:
        "List the form fields that are currently open on the user's screen and can be " +
        "filled in. Call this before fill_field to learn the valid fieldId values.",
      parameters: { type: "object", properties: {}, required: [] },
    },
  },
  {
    type: "function",
    function: {
      name: "fill_field",
      description:
        "Write a value into one of the form fields returned by list_fields. This only " +
        "fills the field in the browser — the user still has to save the form.",
      parameters: {
        type: "object",
        properties: {
          fieldId: { type: "string", description: "The id from list_fields." },
          value: { type: "string", description: "The text to put into the field." },
        },
        required: ["fieldId", "value"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "ask_user",
      description:
        "Put a decision to the user as clickable options instead of asking in prose. Use it " +
        "when the answer changes what you build and you cannot decide it yourself. The user " +
        "can also type an answer of their own.",
      parameters: {
        type: "object",
        properties: {
          question: { type: "string" },
          options: {
            type: "array",
            minItems: 2,
            maxItems: 4,
            items: {
              type: "object",
              properties: {
                label: { type: "string", description: "Short, 1-5 words." },
                description: { type: "string", description: "One line on what it means." },
              },
              required: ["label"],
            },
          },
          multiSelect: {
            type: "boolean",
            description: "true when several options may be picked at once.",
          },
        },
        required: ["question", "options"],
      },
    },
  },];

// showDetail puts the reason on screen too; otherwise the activity list shows identical lines.
function failed(
  code: Parameters<typeof errorText>[0],
  detail: string,
  showDetail = false,
): ToolResult {
  const text = errorText(code);
  return {
    content: JSON.stringify({ error: detail }),
    display: showDetail && detail ? `${text} — ${detail.slice(0, 200)}` : text,
    failed: true,
  };
}

async function runTool(
  name: string,
  args: Record<string, unknown>,
): Promise<ToolResult> {
  if (name === "list_fields") {
    const fields = assistantFields().map((field) => ({
      fieldId: field.id,
      label: field.label,
      group: field.group,
      description: field.description,
      multiline: field.multiline,
      maxLength: field.maxLength,
      readOnly: field.readOnly,
      currentValue: field.read(),
    }));
    return {
      content: JSON.stringify({ fields }),
      display: translate("assistant", "display.readFields", { count: fields.length }),
    };
  }

  if (name === "fill_field") {
    const fieldId = typeof args.fieldId === "string" ? args.fieldId : "";
    const value = typeof args.value === "string" ? args.value : "";
    const field = assistantField(fieldId);
    if (!field) {
      return failed("ERR_CLIENT_ASSISTANT_FIELD_UNKNOWN", `No open field with id "${fieldId}".`);
    }
    if (field.readOnly) {
      return failed("ERR_CLIENT_ASSISTANT_FIELD_READ_ONLY", `"${field.label}" is set by the user.`);
    }
    const limit = Math.min(field.maxLength ?? FIELD_VALUE_LIMIT, FIELD_VALUE_LIMIT);
    const trimmed = value.slice(0, limit);
    field.write(trimmed);
    return {
      content: JSON.stringify({ ok: true, fieldId, written: trimmed.length }),
      display: translate("assistant", "display.filled", { label: field.label }),
    };
  }

  if (name === "ask_user") {
    const options: ChoiceOption[] = (Array.isArray(args.options) ? args.options : [])
      .map((entry) => entry as Record<string, unknown>)
      .map((entry) => ({
        label: typeof entry.label === "string" ? entry.label : "",
        description: typeof entry.description === "string" ? entry.description : undefined,
      }))
      .filter((option) => Boolean(option.label))
      .slice(0, 4);

    if (options.length < 2) {
      return failed("ERR_CLIENT_ASSISTANT_TOOL_FAILED", "ask_user needs at least two options.");
    }

    choiceCounter += 1;
    const picked = await requestChoice({
      id: `choice-${choiceCounter}`,
      question: typeof args.question === "string" ? args.question : "",
      options,
      multiSelect: args.multiSelect === true,
      });

    if (!picked) {
      return {
        content: JSON.stringify({ dismissed: true }),
        display: errorText("ERR_CLIENT_ASSISTANT_CHOICE_DISMISSED"),
        failed: true,
      };
    }
    return {
      content: JSON.stringify({ answer: picked }),
      display: translate("assistant", "display.answered", { answer: picked.join(", ") }),
    };
  }

  return failed("ERR_CLIENT_ASSISTANT_TOOL_FAILED", `Unknown tool "${name}".`);
}

export async function executeTool(name: string, rawArguments: string): Promise<ToolResult> {
  let args: Record<string, unknown> = {};
  try {
    args = rawArguments ? (JSON.parse(rawArguments) as Record<string, unknown>) : {};
  } catch {
    return failed("ERR_CLIENT_ASSISTANT_TOOL_FAILED", "Arguments were not valid JSON.");
  }
  try {
    return await runTool(name, args);
  } catch {
    return failed("ERR_CLIENT_ASSISTANT_TOOL_FAILED", `Tool "${name}" failed.`);
  }
}
