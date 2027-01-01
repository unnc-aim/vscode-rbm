/**
 * What a word of an rbm.toml means, for the cursor resting on it: the setting
 * it names and what rbm does with it, or the service a name refers to.
 */

import {
  type Entry,
  type KeyPart,
  type Span,
  type Value,
  chainAt,
  partAt,
  scalar,
  tableAt,
} from "../toml/scan.ts";
import {
  type RbmFile,
  defaultScopes,
  leavesOf,
  owns,
  setting,
} from "./file.ts";
import {
  type Command,
  type Setting,
  OWN_KEYS,
  SAID_OF,
  fieldsAt,
} from "./schema.ts";

export interface Info {
  /** The word the information is about. */
  span: Span;
  markdown: string;
}

/** A setting as it is written, and what it means. */
function signature(field: Setting, written: string): string {
  const lines = ["```toml", written, "```", "---", field.doc];
  if (field.fallback) lines.push("", `Defaults to ${field.fallback}.`);
  return lines.join("\n");
}

/** What a value says: a string as it reads, the rest as it is written. */
function textOf(value: Value | null | undefined): string {
  return scalar(value) ?? value?.raw.slice(0, 200) ?? "";
}

/** A variable of an environment: its value, and what `[default]` says when a service has one of its own. */
function variable(file: RbmFile, entry: Entry, part: KeyPart): Info {
  // As it is written, quotes and all.
  const value = entry.value?.raw ?? "";
  const lines = [`\`${part.name} = ${value}\``, ""];
  if (file.services.some((service) => owns(service, entry))) {
    lines.push("A variable of the environment the service runs with.");
    // What `[default]` writes there, as it is written.
    const inherited = defaultScopes(file)
      .flatMap((scope) => leavesOf(scope.entries, scope.above))
      .find(
        (leaf) =>
          leaf.path.length === 2 &&
          leaf.path[0] === "environment" &&
          leaf.path[1] === part.name,
      )?.value?.raw;
    if (inherited !== undefined) {
      const same = inherited === value ? "" : " This one takes its own value.";
      lines.push(
        "",
        `\`[default]\` says \`${part.name} = ${inherited}\` for every service.${same}`,
      );
    }
  } else {
    lines.push(
      "A variable for every service, unless one of them says otherwise.",
    );
  }
  return { span: part, markdown: lines.join("\n") };
}

/** The service a `requires` item names. */
function required(file: RbmFile, item: Value, name: string): Info | null {
  const unit = name.replace(/\.service$/, "");
  const service = file.services.find(
    (one) => one.name?.value?.text?.replace(/\.service$/, "") === unit,
  );
  if (!service) return null;
  const description = textOf(setting(service.leaves, "description")?.value);
  const lines = [`**${unit}**${description ? ` — ${description}` : ""}`];
  const command = textOf(service.command?.value);
  if (command) lines.push("", "```bash", command, "```");
  return { span: item, markdown: lines.join("\n") };
}

/** What stands at `at`. */
export function hoverAt(file: RbmFile, at: number): Info | null {
  const table = tableAt(file.doc, at);
  // A table header says what the table is for.
  if (table.header && table.header.start <= at && at <= table.header.end) {
    const index = table.parts.findIndex(
      (part) => part.start <= at && at <= part.end,
    );
    const part = table.parts[index];
    const fields = fieldsAt(table.parts.slice(0, index).map((one) => one.name));
    const field =
      fields.kind === "struct"
        ? fields.settings.find((f) => f.name === part?.name)
        : undefined;
    return field && part
      ? {
          span: part,
          markdown: signature(
            field,
            file.text.slice(table.header.start, table.header.end),
          ),
        }
      : null;
  }

  const chain = chainAt(table.entries, at);
  const entry = chain.at(-1);
  if (!entry || at < entry.start || at > entry.end) return null;
  // The path of the scope, from the top of the file, and the parts of the key.
  const path = [
    ...table.parts.map((one) => one.name),
    ...chain.slice(0, -1).map((one) => one.parts.at(-1)?.name ?? ""),
  ];
  const names = entry.parts.map((one) => one.name);

  // A part of the key: the setting it names, a variable, or a setting of a unit.
  const part = partAt(entry, at);
  // As it is written, quotes and all.
  const raw = entry.value?.raw ?? "";
  if (part) {
    const index = entry.parts.indexOf(part);
    const fields = fieldsAt([...path, ...names.slice(0, index)]);
    if (fields.kind === "variables") return variable(file, entry, part);
    if (fields.kind === "unit") {
      return {
        span: part,
        markdown: `\`${part.name} = ${raw}\`\n\n---\nA setting of the \`[Service]\` section of the unit, as systemd takes it.`,
      };
    }
    if (fields.kind === "unit-keys") {
      const own = part.name in OWN_KEYS ? ` ${OWN_KEYS[part.name]}.` : "";
      return {
        span: part,
        markdown: `\`${part.name} = ${raw}\`\n\n---\nA key of the \`[Unit]\` section of the unit, as systemd takes it, after the lines rbm writes.${own}`,
      };
    }
    const field =
      fields.kind === "struct"
        ? fields.settings.find((f) => f.name === part.name)
        : undefined;
    return field
      ? {
          span: part,
          markdown: signature(
            field,
            file.text.slice(entry.key.start, entry.end),
          ),
        }
      : null;
  }

  // A value: the command of a health check, the service a name refers to, and the unit a name becomes.
  const value = entry.value;
  if (!value || at < value.start || at > value.end) return null;
  const last = names.at(-1);
  const checked = path.at(-1) === "healthcheck" || names[0] === "healthcheck";
  if (last === "test" && checked && value.kind === "array") {
    const word = value.items[0];
    const command =
      word && word.start <= at && at <= word.end ? scalar(word) : null;
    return command && command in SAID_OF
      ? {
          span: word,
          markdown: `**${command}**\n\n${SAID_OF[command as Command]}`,
        }
      : null;
  }
  if (last === "requires" && value.kind === "array") {
    const item = value.items.find((one) => one.start <= at && at <= one.end);
    const name = item ? scalar(item) : null;
    return item && name !== null ? required(file, item, name) : null;
  }
  if (
    last === "name" &&
    value.kind === "string" &&
    path.length === 1 &&
    path[0] === "services"
  ) {
    const short = (value.text ?? "").replace(/\.service$/, "");
    return {
      span: value,
      markdown: `The unit \`${short}.service\`, started with \`rbm start ${short}\`.`,
    };
  }
  return null;
}
