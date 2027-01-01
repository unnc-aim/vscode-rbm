import assert from "node:assert/strict";
import { test } from "node:test";
import { read } from "../../rbm/file.ts";
import { hoverAt } from "../../rbm/hover.ts";
import {
  CHECKED,
  DOTTED,
  EXAMPLE,
  INLINE,
  MAC,
  TABLED,
  TABLES,
  after,
} from "./fixtures.ts";

test("a setting says what it means, as it is written in the file", () => {
  const file = read(EXAMPLE);
  const info = hoverAt(file, EXAMPLE.indexOf("restart =") + 2);
  assert.ok(info);
  assert.equal(EXAMPLE.slice(info.span.start, info.span.end), "restart");
  assert.ok(
    info.markdown.startsWith(
      '```toml\nrestart = "on-failure"\n```\n---\n`Restart=` of the units',
    ),
  );
  assert.ok(info.markdown.includes("Defaults to `on-failure`."));
  // A part of a dotted key: the last part is the setting.
  const dotted = hoverAt(read(DOTTED), after(DOTTED, "environment.ROS_DO"));
  assert.ok(dotted);
  assert.equal(dotted.span.start, DOTTED.indexOf("ROS_DO"));
});

test("a header says what its table is for", () => {
  const file = read(EXAMPLE);
  const info = hoverAt(file, EXAMPLE.indexOf("[sys") + 2);
  assert.ok(info);
  assert.equal(EXAMPLE.slice(info.span.start, info.span.end), "systemd");
  assert.ok(
    info.markdown.startsWith(
      "```toml\n[systemd]\n```\n---\nWhere the unit files go, and what brings them up at boot.",
    ),
  );
});

test("a variable says whose it is, and what `[default]` says when a service has its own", () => {
  const file = read(TABLES);
  const own = hoverAt(file, after(TABLES, "A_V"));
  assert.ok(own);
  assert.equal(
    own.markdown,
    '`A_VAR = "x"`\n\nA variable of the environment the service runs with.',
  );
  const shared = hoverAt(file, after(TABLES, "RCUTILS"));
  assert.ok(shared);
  assert.ok(
    shared.markdown.includes(
      "A variable for every service, unless one of them says otherwise.",
    ),
  );
  // The service writes a variable of its own where `[default]` has one too.
  const text = TABLES.replace('A_VAR = "x"', 'A_VAR = "x"\nROS_DOMAIN_ID = 1');
  const over = hoverAt(read(text), text.indexOf("ROS_DOMAIN_ID = 1") + 3);
  assert.ok(over);
  assert.ok(over.markdown.includes("`ROS_DOMAIN_ID = 1`"));
  assert.ok(
    over.markdown.includes(
      "`[default]` says `ROS_DOMAIN_ID = 0` for every service. This one takes its own value.",
    ),
  );
});

test("the value of a name says which unit it becomes, and how it is started", () => {
  const info = hoverAt(read(INLINE), after(INLINE, 'name = "'));
  assert.ok(info);
  assert.equal(INLINE.slice(info.span.start, info.span.end), '"talker"');
  assert.equal(
    info.markdown,
    "The unit `talker.service`, started with `rbm start talker`.",
  );
  const suffixed = '[[services]]\nname = "a.service"\ncommand = "x"\n';
  const withSuffix = hoverAt(read(suffixed), after(suffixed, 'name = "'));
  assert.ok(withSuffix);
  assert.ok(
    withSuffix.markdown.startsWith(
      "The unit `a.service`, started with `rbm start a`.",
    ),
  );
});

test("a service that another requires says what it does", () => {
  const text = DOTTED.replace(
    'command = "ros2 run a a"',
    'command = "ros2 run a a"\ndescription = "Does a"',
  ).replace(
    'environment.B_VAR = "y"',
    'environment.B_VAR = "y"\nrequires = ["a"]',
  );
  const info = hoverAt(read(text), after(text, 'requires = ["'));
  assert.ok(info);
  assert.equal(text.slice(info.span.start, info.span.end), '"a"');
  assert.equal(
    info.markdown,
    `**a** — Does a

\`\`\`bash
ros2 run a a
\`\`\``,
  );
  // A service that is not in the file says nothing.
  const other = DOTTED.replace(
    'environment.B_VAR = "y"',
    'environment.B_VAR = "y"\nrequires = ["nope"]',
  );
  assert.equal(hoverAt(read(other), after(other, 'requires = ["')), null);
});

test("a setting of a unit says where systemd takes it", () => {
  const text = '[[services]]\nname = "a"\ncommand = "x"\noptions.Nice = -10\n';
  const info = hoverAt(read(text), after(text, "options."));
  assert.ok(info);
  assert.equal(text.slice(info.span.start, info.span.end), "Nice");
  assert.equal(
    info.markdown,
    "`Nice = -10`\n\n---\nA setting of the `[Service]` section of the unit, as systemd takes it.",
  );
});

test("a key of the `[Unit]` section says where systemd takes it, and what rbm writes itself says so", () => {
  const file = read(CHECKED);
  const afterKey = hoverAt(file, after(CHECKED, "unit.Af"));
  assert.ok(afterKey);
  assert.equal(CHECKED.slice(afterKey.span.start, afterKey.span.end), "After");
  assert.equal(
    afterKey.markdown,
    '`After = "network-online.target"`\n\n---\nA key of the `[Unit]` section of the unit, as systemd takes it, after the lines rbm writes.',
  );
  const text =
    '[[services]]\nname = "a"\ncommand = "x"\nunit.Description = "x"\n';
  const own = hoverAt(read(text), after(text, "unit."));
  assert.ok(own);
  assert.equal(
    own.markdown,
    '`Description = "x"`\n\n---\nA key of the `[Unit]` section of the unit, as systemd takes it, after the lines rbm writes. `description` of the service is written as `Description=`.',
  );
});

test("a health check says what each of its keys is for, and its command what it takes", () => {
  const file = read(CHECKED);
  const period = hoverAt(file, after(CHECKED, "healthcheck.start_pe"));
  assert.ok(period);
  assert.equal(
    CHECKED.slice(period.span.start, period.span.end),
    "start_period",
  );
  assert.ok(
    period.markdown.startsWith(
      '```toml\nhealthcheck.start_period = "10s"\n```\n---\nA failed run this long after a start does not count.',
    ),
  );
  assert.ok(period.markdown.includes("Defaults to `0s`."));
  // The word of the command; nothing on what the command takes.
  const port = hoverAt(file, after(CHECKED, 'healthcheck.test = ["PO'));
  assert.ok(port);
  assert.equal(CHECKED.slice(port.span.start, port.span.end), '"PORT"');
  assert.equal(
    port.markdown,
    "**PORT**\n\nA port that answers: a number for this machine, or `HOST:PORT`.",
  );
  assert.equal(hoverAt(file, after(CHECKED, '"PORT", 87')), null);
  // The same under a table of the check, whose header says what the table is for.
  const table = read(TABLED);
  const shell = hoverAt(table, after(TABLED, 'test = ["CM'));
  assert.ok(shell);
  assert.equal(TABLED.slice(shell.span.start, shell.span.end), '"CMD-SHELL"');
  assert.ok(
    shell.markdown.startsWith(
      "**CMD-SHELL**\n\nOne line, read by the shell of the service",
    ),
  );
  const header = hoverAt(table, TABLED.indexOf("healthcheck]"));
  assert.ok(header);
  assert.ok(
    header.markdown.startsWith(
      "```toml\n[services.healthcheck]\n```\n---\nWhat makes the service healthy:",
    ),
  );
  // And in a file for launchd, where the check is an inline table.
  const mac = read(MAC);
  const log = hoverAt(mac, after(MAC, 'test = ["LO'));
  assert.ok(log);
  assert.equal(MAC.slice(log.span.start, log.span.end), '"LOG"');
  assert.equal(
    log.markdown,
    "**LOG**\n\nA line of the service's log: it passes once the service wrote a line holding it since it was started.",
  );
});

test("the sections of launchd and of apply say what they are for", () => {
  const file = read(MAC);
  const header = hoverAt(file, MAC.indexOf("[launchd]") + 2);
  assert.ok(header);
  assert.ok(
    header.markdown.startsWith(
      "```toml\n[launchd]\n```\n---\nFor macOS, where launchd runs the services:",
    ),
  );
  const logs = hoverAt(file, after(MAC, "log_di"));
  assert.ok(logs);
  assert.equal(MAC.slice(logs.span.start, logs.span.end), "log_dir");
  assert.ok(logs.markdown.includes("Defaults to `/Library/Logs/rbm`."));
  const apply = hoverAt(file, MAC.indexOf("[apply]") + 2);
  assert.ok(apply);
  assert.ok(
    apply.markdown.startsWith(
      "```toml\n[apply]\n```\n---\nWhat `rbm apply` waits for",
    ),
  );
  const confirm = hoverAt(file, after(MAC, "confirm_se"));
  assert.ok(confirm);
  assert.equal(MAC.slice(confirm.span.start, confirm.span.end), "confirm_sec");
  assert.ok(confirm.markdown.includes("Defaults to `2`."));
});

test("where there is nothing to say, nothing is", () => {
  const file = read(EXAMPLE);
  assert.equal(hoverAt(file, 0), null);
  assert.equal(hoverAt(file, after(EXAMPLE, "on-fa")), null);
  assert.equal(hoverAt(file, EXAMPLE.length), null);
  // The comment at the end of a line is no setting.
  assert.equal(hoverAt(file, after(EXAMPLE, "# tells")), null);
});
