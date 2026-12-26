import assert from "node:assert/strict";
import { test } from "node:test";
import {
  type Value,
  alone,
  chainAt,
  decode,
  entryAt,
  kindOf,
  lineOf,
  lineText,
  literal,
  pairsInside,
  partAt,
  positionAt,
  quote,
  scan,
  tableAt,
} from "../../toml/scan.ts";

const TEXT = `# A file on the go.
submodules = ["src/a", "src/b"]   # two

[default]
restart = "on-failure"
environment.ROS_DOMAIN_ID = 42

[[services]]
name = "talker"
command = "ros2 run demo_nodes_cpp talker"
options = { Nice = -10, CPUAffinity = "1 2" }
`;

const doc = scan(TEXT);

test("the top of the file is a table, and every header makes one", () => {
  assert.deepEqual(
    doc.tables.map((table) => table.name),
    ["", "default", "services"],
  );
  assert.equal(doc.tables[0].header, null);
  assert.equal(doc.tables[1].array, false);
  assert.equal(doc.tables[1].lineStart, TEXT.indexOf("[default]"));
  assert.equal(doc.tables[2].array, true);
  assert.equal(
    TEXT.slice(doc.tables[2].header!.start, doc.tables[2].header!.end),
    "[[services]]",
  );
  // A table ends with the last line of its last setting.
  assert.equal(doc.tables[1].end, TEXT.indexOf("\n\n[[services]]"));
});

test("a setting knows its key, its `=`, its value and the line it is on", () => {
  const [submodules] = doc.tables[0].entries;
  assert.equal(submodules.name, "submodules");
  assert.equal(
    submodules.equals,
    TEXT.indexOf("submodules = ") + "submodules ".length,
  );
  assert.equal(submodules.value?.kind, "array");
  assert.deepEqual(
    submodules.value?.items.map((item) => item.text),
    ["src/a", "src/b"],
  );
  assert.equal(submodules.indent, "");
  // The comment at the end of the line is known, and what line the setting takes.
  assert.equal(
    TEXT.slice(submodules.comment!.start, submodules.comment!.end),
    "# two",
  );
  assert.equal(submodules.lineStart, TEXT.indexOf("submodules"));
  assert.equal(doc.text[submodules.lineEnd], "\n");
});

test("a dotted key is read in parts, and its value as TOML reads it", () => {
  const [, domain] = doc.tables[1].entries;
  assert.equal(domain.name, "environment.ROS_DOMAIN_ID");
  assert.deepEqual(
    domain.parts.map((part) => part.name),
    ["environment", "ROS_DOMAIN_ID"],
  );
  assert.equal(domain.value?.kind, "integer");
  assert.equal(domain.value?.raw, "42");
  // The cursor at the end of a part rests on it.
  const last = domain.parts[1];
  assert.equal(partAt(domain, last.end), last);
  assert.equal(partAt(domain, last.start), last);
  assert.equal(partAt(domain, domain.parts[0].end), domain.parts[0]);
});

test("an inline table is read in pairs, and a setting is found inside one", () => {
  const options = doc.tables[2].entries[2];
  assert.equal(options.value?.kind, "inline-table");
  assert.deepEqual(
    options.value?.pairs.map((pair) => pair.name),
    ["Nice", "CPUAffinity"],
  );
  const nice = options.value!.pairs[0];
  assert.equal(nice.value?.raw, "-10");
  assert.equal(kindOf(nice.value!.raw), "integer");
  // What holds the setting, the outermost first.
  const chain = chainAt(doc.tables[2].entries, nice.start + 1);
  assert.deepEqual(
    chain.map((entry) => entry.name),
    ["options", "Nice"],
  );
  assert.equal(entryAt(doc.tables[2].entries, nice.start + 1), nice);
  assert.equal(entryAt(doc.tables[2].entries, options.start), options);
  // The pairs of an array of inline tables are those of each table.
  const list: Value = {
    kind: "array",
    start: 0,
    end: 0,
    raw: "",
    text: null,
    items: [options.value!],
    pairs: [],
  };
  assert.deepEqual(pairsInside(list), options.value!.pairs);
});

test("the table at an offset is the last one with its header above", () => {
  assert.equal(tableAt(doc, 0), doc.tables[0]);
  // On the line of a header, the cursor is in the table it opens.
  assert.equal(tableAt(doc, TEXT.indexOf("[def")), doc.tables[1]);
  assert.equal(tableAt(doc, TEXT.indexOf("restart")), doc.tables[1]);
  assert.equal(tableAt(doc, TEXT.indexOf("command =")), doc.tables[2]);
});

test("comments are found, and whether one stands alone", () => {
  const [first, second] = doc.comments;
  assert.equal(TEXT.slice(first.start, first.end), "# A file on the go.");
  assert.equal(alone(doc, first), true);
  assert.equal(TEXT.slice(second.start, second.end), "# two");
  assert.equal(alone(doc, second), false);
});

test("lines and offsets find each other", () => {
  assert.equal(lineOf(doc, 0), 0);
  assert.equal(lineOf(doc, TEXT.indexOf("restart")), 4);
  assert.deepEqual(positionAt(doc, TEXT.indexOf("on-failure")), {
    line: 4,
    character: 11,
  });
  assert.equal(lineText(doc, 7), "[[services]]");
  assert.equal(lineText(doc, 8), 'name = "talker"');
});

test("a string is read with its escapes, and written back between quotes", () => {
  assert.equal(decode("a\\tb\\n\\u0041"), "a\tb\nA");
  assert.equal(decode('say \\"hi\\"'), 'say "hi"');
  assert.equal(quote('say "hi"\n'), '"say \\"hi\\"\\n"');
  assert.equal(literal("3"), "3");
  assert.equal(literal("-10"), "-10");
  assert.equal(literal("true"), "true");
  assert.equal(literal("on-failure"), '"on-failure"');
  assert.equal(literal("3.5"), '"3.5"');
  // Typed as TOML writes a string: kept, its quotes and escapes as they are.
  assert.equal(literal('"1"'), '"1"');
  assert.equal(literal("'a\\tb'"), "'a\\tb'");
  assert.equal(literal('"a" # hi'), '"\\"a\\" # hi"');
  assert.equal(literal('"a\nb"'), '"\\"a\\nb\\""');
});

test("what is half written is read as far as it goes", () => {
  // A string that is not closed runs to the end of its line.
  const open = scan('name = "talker\ncommand = "x"');
  const entry = open.tables[0].entries[0];
  assert.equal(entry.value?.kind, "string");
  assert.equal(entry.value?.text, "talker");
  assert.equal(open.text[entry.lineEnd], "\n");
  assert.equal(open.tables[0].entries[1].value?.text, "x");

  // A key without `=` is a setting in the making.
  const bare = scan("restart");
  const alone = bare.tables[0].entries[0];
  assert.equal(alone.equals, -1);
  assert.equal(alone.value, null);
  assert.equal(alone.key.end, "restart".length);

  // A header in the making, and a line break before it.
  const header = scan("[def");
  assert.deepEqual(
    header.tables
      .slice(1)
      .map((table) => [table.name, table.parts.length, table.header?.end]),
    [["def", 1, "[def".length]],
  );

  // Windows line breaks are not part of a line.
  const crlf = scan("a = 1\r\nb = 2\r\n");
  assert.equal(crlf.tables[0].entries[0].lineEnd, "a = 1".length);
  assert.equal(crlf.tables[0].entries[1].lineEnd, "a = 1\r\nb = 2".length);
});
