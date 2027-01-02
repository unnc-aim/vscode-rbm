/**
 * Runs the bundle of the extension against a stand-in for the `vscode` module
 * and a stand-in for rbm (`rbm-fake.sh` beside it): what VS Code alone can
 * exercise — the registration, the providers on a document, the commands, the
 * view, the integrated terminal — goes through here without touching a service. The
 * workspaces and the calls of one run are written in a directory of the
 * system's own, removed at the end (kept with RBM_HARNESS_KEEP, to look into).
 * No rbm runs but the stand-in, and nothing is fetched.
 *
 *   pnpm run build && pnpm run harness
 */
import { createHash } from "node:crypto";
import * as fs from "node:fs";
import { createRequire } from "node:module";
import Module from "node:module";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, "..");
const ROOT = fs.mkdtempSync(path.join(tmpdir(), "rbm-harness-"));
if (!process.env.RBM_HARNESS_KEEP)
  process.on("exit", () => fs.rmSync(ROOT, { recursive: true, force: true }));
const LOG = `${ROOT}/calls.log`;
// The marker of `scripts/dev.sh` is written under the configuration directory
// of the user (`src/dev/reload.ts`): a run of the harness keeps it to itself,
// where no window of the user's would see it.
process.env.XDG_CONFIG_HOME = `${ROOT}/config`;
const manifest = JSON.parse(fs.readFileSync(`${REPO}/package.json`, "utf8"));

// --- the workspaces of the window, written anew
fs.rmSync(`${ROOT}/ws`, { recursive: true, force: true });
fs.rmSync(`${ROOT}/ws2`, { recursive: true, force: true });
fs.mkdirSync(`${ROOT}/ws/src/a`, { recursive: true });
fs.mkdirSync(`${ROOT}/ws/src/b`, { recursive: true });
fs.mkdirSync(`${ROOT}/ws2`, { recursive: true });
fs.writeFileSync(
  `${ROOT}/ws/rbm.toml`,
  `submodules = ["src/a"]

[systemd]
unit_dir = "/etc/systemd/system"
wanted_by = "multi-user.target"

[default]
restart = "on-failure"
restart_sec = 3

[[services]]
name = "talker"
command = "ros2 run demo_nodes_cpp talker"
environment = { RCUTILS_COLORIZED_OUTPUT = "0" }
`,
);
fs.writeFileSync(
  `${ROOT}/ws/src/a/rbm.toml`,
  `[[services]]
name = "driver"
command = "ros2 run a driver"
`,
);
fs.writeFileSync(
  `${ROOT}/ws/src/b/rbm.toml`,
  `[[services]]
name = "loose"
command = "ros2 run b b"
`,
);
fs.writeFileSync(LOG, "");
process.env.RBM_FAKE_LOG = LOG;
// The stand-in for rbm, one without --json, and the first under another path, to have it looked for again: where each writes what it was called with.
fs.mkdirSync(`${ROOT}/bin`);
const fake = fs
  .readFileSync(path.join(HERE, "rbm-fake.sh"), "utf8")
  .replaceAll("__CALLS__", LOG);
for (const name of ["rbm", "rbm-old", "rbm-again"])
  fs.writeFileSync(`${ROOT}/bin/${name}`, fake, { mode: 0o755 });

// --- the stand-in for the module `vscode`
class Disposable {
  constructor(fn) {
    this.fn = fn;
  }
  static from(...items) {
    return new Disposable(() => items.forEach((one) => one?.dispose()));
  }
  dispose() {
    this.fn?.();
  }
}
class Emitter {
  constructor() {
    this.listeners = new Set();
  }
  get event() {
    return (listener, thisArgs, disposables) => {
      const fn = thisArgs ? listener.bind(thisArgs) : listener;
      this.listeners.add(fn);
      const kept = new Disposable(() => this.listeners.delete(fn));
      disposables?.push(kept);
      return kept;
    };
  }
  fire(x) {
    for (const fn of [...this.listeners]) fn(x);
  }
  dispose() {
    this.listeners.clear();
  }
}
class Token {
  constructor(source) {
    this.source = source;
    this.listeners = new Set();
  }
  get isCancellationRequested() {
    return this.source.cancelled;
  }
  onCancellationRequested(listener) {
    this.listeners.add(listener);
    return new Disposable(() => this.listeners.delete(listener));
  }
}
class CancellationTokenSource {
  constructor() {
    this.cancelled = false;
    this.token = new Token(this);
  }
  cancel() {
    if (this.cancelled) return;
    this.cancelled = true;
    for (const fn of [...this.token.listeners]) fn(undefined);
  }
  dispose() {
    this.token.listeners.clear();
  }
}
class Uri {
  constructor(scheme, p) {
    this.scheme = scheme;
    this.path = p;
  }
  static file(p) {
    return new Uri("file", p.startsWith("/") ? p : `/${p}`);
  }
  static parse(s) {
    const m = /^([a-z-]+):\/\/([^/]*)(\/[^#?]*)?/.exec(s);
    return new Uri(m[1], decodeURIComponent(m[3] ?? ""));
  }
  get fsPath() {
    return this.path;
  }
  get authority() {
    return "";
  }
  toString() {
    return `${this.scheme}://${this.path.split("/").map(encodeURIComponent).join("/")}`;
  }
  with(change) {
    return new Uri(change.scheme ?? this.scheme, change.path ?? this.path);
  }
  toJSON() {
    return this.toString();
  }
}
class Position {
  constructor(line, character) {
    this.line = line;
    this.character = character;
  }
}
const before = (a, b) =>
  a.line < b.line || (a.line === b.line && a.character <= b.character);
class Range {
  constructor(...a) {
    if (a.length === 4) {
      this.start = new Position(a[0], a[1]);
      this.end = new Position(a[2], a[3]);
    } else {
      this.start = a[0];
      this.end = a[1];
    }
  }
  get isEmpty() {
    return (
      this.start.line === this.end.line &&
      this.start.character === this.end.character
    );
  }
  contains(p) {
    if (p instanceof Range)
      return this.contains(p.start) && this.contains(p.end);
    return before(this.start, p) && before(p, this.end);
  }
}
class TextEdit {
  constructor(range, newText) {
    this.range = range;
    this.newText = newText;
  }
  static replace(range, newText) {
    return new TextEdit(range, newText);
  }
  static insert(at, newText) {
    return new TextEdit(new Range(at, at), newText);
  }
  static delete(range) {
    return new TextEdit(range, "");
  }
}
class MarkdownString {
  constructor(value = "") {
    this.value = value;
    this.isTrusted = false;
  }
  appendText(t) {
    this.value += t
      .replace(/([\\`*_{}[\]()#+\-.!|~<>])/g, "\\$1")
      .replace(/\n/g, "  \n");
    return this;
  }
  appendMarkdown(t) {
    this.value += t;
    return this;
  }
  appendCodeblock(c, l = "") {
    this.value += `\n\`\`\`${l}\n${c}\n\`\`\`\n`;
    return this;
  }
}
class SnippetString {
  constructor(value = "") {
    this.value = value;
  }
}
class TreeItem {
  constructor(label, collapsibleState) {
    this.label = label;
    this.collapsibleState = collapsibleState;
  }
}
class ThemeIcon {
  constructor(id, color) {
    this.id = id;
    this.color = color;
  }
}
class ThemeColor {
  constructor(id) {
    this.id = id;
  }
}
class WorkspaceEdit {
  constructor() {
    this.changes = new Map();
  }
  replace(uri, range, newText) {
    if (!this.changes.has(uri.toString()))
      this.changes.set(uri.toString(), { uri, edits: [] });
    this.changes
      .get(uri.toString())
      .edits.push(TextEdit.replace(range, newText));
  }
  *entries() {
    for (const { uri, edits } of this.changes.values()) yield [uri, edits];
  }
}
// --- the integrated terminal
const integrations = new Emitter();
const executionsStarted = new Emitter();
const executionsEnded = new Emitter();
const closedTerminals = new Emitter();
// The terminals the window was asked for, and whether the next ones get their shell integration.
const terminals = { all: [], silent: false };
class TerminalShellExecution {
  constructor(terminal, commandLine) {
    this.terminal = terminal;
    this.commandLine = { value: commandLine, confidence: 2, isTrusted: true };
    this.cwd = terminal.shellIntegration?.cwd;
  }
  // The command ends, as the shell says so.
  finish(exitCode) {
    executionsEnded.fire({
      terminal: this.terminal,
      shellIntegration: this.terminal.shellIntegration,
      execution: this,
      exitCode,
    });
  }
  async *read() {}
}
class Terminal {
  constructor(options) {
    Object.assign(this, {
      name: options.name ?? "",
      cwd: options.cwd,
      iconPath: options.iconPath,
      sent: [],
      executed: [],
      execution: null,
      shown: 0,
      shellIntegration: undefined,
      exitStatus: undefined,
      state: { isInteractedWith: false },
    });
    terminals.all.push(this);
  }
  sendText(text, shouldExecute = true) {
    this.sent.push(shouldExecute ? text : { inserted: text });
  }
  show() {
    this.shown += 1;
  }
  dispose() {
    closedTerminals.fire(this);
  }
}

const defaults = {};
for (const [key, spec] of Object.entries(
  manifest.contributes.configuration.properties,
))
  defaults[key] = spec.default;
const overrides = {
  "rbm.binaryPath": `${ROOT}/bin/rbm`,
  "rbm.refreshIntervalSeconds": 0,
};
const configuration = new Emitter();
const configurationOf = (section) => ({
  get(key, fallback) {
    const full = section ? `${section}.${key}` : key;
    return full in overrides
      ? overrides[full]
      : full in defaults
        ? defaults[full]
        : fallback;
  },
  update(key, value) {
    const full = section ? `${section}.${key}` : key;
    overrides[full] = value;
    configuration.fire(full);
  },
  has(key) {
    return (section ? `${section}.${key}` : key) in defaults;
  },
});

let versions = 0;
function documentOf(uri, text, languageId = "rbm") {
  const lines = () => text.split("\n");
  const doc = {
    uri,
    languageId,
    version: ++versions,
    isDirty: false,
    isClosed: false,
    isUntitled: false,
    fileName: uri.fsPath,
    get lineCount() {
      return lines().length;
    },
    getText: (range) =>
      range
        ? text.slice(doc.offsetAt(range.start), doc.offsetAt(range.end))
        : text,
    lineAt(at) {
      const i = typeof at === "number" ? at : at.line;
      const all = lines();
      const line = all[Math.max(0, Math.min(i, all.length - 1))];
      return {
        text: line,
        range: new Range(i, 0, i, line.length),
        rangeIncludingLineBreak: new Range(i, 0, i + 1, 0),
        firstNonWhitespaceCharacterIndex: line.length - line.trimStart().length,
        isEmptyOrWhitespace: /^\s*$/.test(line),
      };
    },
    offsetAt(p) {
      const all = lines();
      let at = 0;
      for (let i = 0; i < Math.min(p.line, all.length - 1); i++)
        at += all[i].length + 1;
      return (
        at + Math.min(p.character, all[Math.min(p.line, all.length - 1)].length)
      );
    },
    positionAt(off) {
      const all = lines();
      let rest = off;
      for (let i = 0; i < all.length; i++) {
        if (rest <= all[i].length) return new Position(i, Math.max(0, rest));
        rest -= all[i].length + 1;
      }
      return new Position(all.length - 1, all[all.length - 1].length);
    },
    validateRange: (r) => r,
    validatePosition: (p) => p,
    getWordRangeAtPosition: () => undefined,
    save: async () => {
      doc.isDirty = false;
      return true;
    },
    set text(t) {
      text = t;
      doc.version = ++versions;
    },
  };
  return doc;
}

const documents = [];
const opened = new Emitter();
const changed = new Emitter();
const closed = new Emitter();
const saved = new Emitter();
const foldersChanged = new Emitter();
async function openTextDocument(at) {
  const uri =
    at instanceof Uri ? at : typeof at === "string" ? Uri.file(at) : at.uri;
  let text = "";
  try {
    text = await fs.promises.readFile(uri.fsPath, "utf8");
  } catch {
    // Not on disk: an empty document, as VS Code makes one.
  }
  const known = documents.find((one) => one.uri.toString() === uri.toString());
  if (known) return known;
  const doc = documentOf(
    uri,
    text,
    uri.path.endsWith("rbm.toml") ? "rbm" : "plaintext",
  );
  documents.push(doc);
  opened.fire(doc);
  return doc;
}
// A document closed as VS Code closes one: gone from the window, and said so.
function closeTextDocument(document) {
  const at = documents.indexOf(document);
  if (at >= 0) documents.splice(at, 1);
  closed.fire(document);
}
async function applyEdit(edit) {
  for (const [uri, edits] of edit.entries()) {
    const doc = documents.find((one) => one.uri.toString() === uri.toString());
    if (!doc) throw new Error(`no document ${uri}`);
    doc.text = applyTo(doc, edits);
    changed.fire({ document: doc, contentChanges: [], reason: 0 });
  }
  return true;
}
function applyTo(doc, edits) {
  let text = doc.getText();
  for (const one of [...edits].sort(
    (a, b) => doc.offsetAt(b.range.start) - doc.offsetAt(a.range.start),
  ))
    text =
      text.slice(0, doc.offsetAt(one.range.start)) +
      one.newText +
      text.slice(doc.offsetAt(one.range.end));
  return text;
}

const FileType = { File: 1, Directory: 2, SymbolicLink: 64 };
const disk = fs.promises;
const kindOf = async (at) => {
  const st = await disk.lstat(at);
  return st.isSymbolicLink()
    ? FileType.SymbolicLink
    : st.isDirectory()
      ? FileType.Directory
      : FileType.File;
};
const workspace = {
  fs: {
    async stat(uri) {
      const type = await kindOf(uri.fsPath);
      const st = await disk.stat(uri.fsPath);
      return { type, ctime: st.ctimeMs, mtime: st.mtimeMs, size: st.size };
    },
    async readDirectory(uri) {
      const out = [];
      for (const name of await disk.readdir(uri.fsPath))
        out.push([
          name,
          await kindOf(path.join(uri.fsPath, name)).catch(() => 0),
        ]);
      return out;
    },
    readFile: (uri) => disk.readFile(uri.fsPath),
    writeFile: (uri, content) => disk.writeFile(uri.fsPath, content),
  },
  getConfiguration: configurationOf,
  get isTrusted() {
    return harness.trusted;
  },
  get workspaceFolders() {
    return harness.folders;
  },
  get textDocuments() {
    return documents;
  },
  onDidOpenTextDocument: opened.event,
  onDidChangeTextDocument: changed.event,
  onDidCloseTextDocument: closed.event,
  onDidSaveTextDocument: saved.event,
  onDidChangeWorkspaceFolders: foldersChanged.event,
  onDidChangeConfiguration(listener) {
    return configuration.event((changed) =>
      listener({
        // True for the key that changed, for the section above it and for the keys below it, as VS Code says it.
        affectsConfiguration: (key) =>
          key === changed ||
          key.startsWith(`${changed}.`) ||
          changed.startsWith(`${key}.`),
      }),
    );
  },
  openTextDocument,
  applyEdit,
  createFileSystemWatcher: () => ({
    onDidCreate: () => new Disposable(),
    onDidChange: () => new Disposable(),
    onDidDelete: () => new Disposable(),
    dispose() {},
  }),
};

const script = {
  picks: [],
  inputs: [],
  buttons: [],
  prompts: [],
  progress: [],
};
const channels = {};
// What this machine remembers from one window to the next, as the extension writes it; `data` is for a check to read, and to wind back.
const memory = {
  data: {},
  get(key, fallback) {
    return key in this.data ? this.data[key] : fallback;
  },
  async update(key, value) {
    if (value === undefined) delete this.data[key];
    else this.data[key] = value;
  },
};
const picks = (items, options) => {
  script.prompts.push({
    pick: options?.title ?? options?.placeHolder,
    placeHolder: options?.placeHolder,
    items: items.map((one) => one.label),
    descriptions: items.map((one) => one.description),
  });
  const next = script.picks.shift();
  if (next === undefined)
    return Promise.resolve(
      options?.canPickMany
        ? items.length > 0
          ? [items[0]]
          : undefined
        : items.length === 1
          ? items[0]
          : undefined,
    );
  return Promise.resolve(next(items));
};
const buttons = (kind, message, rest) => {
  const words = rest.filter((one) => typeof one === "string");
  script.prompts.push({ kind, message, words });
  const next = script.buttons.shift();
  return Promise.resolve(next === undefined ? undefined : next(words));
};
const active = { editor: undefined };
const bars = [];
const views = {};
const visibility = new Emitter();
const window = {
  get activeTextEditor() {
    return active.editor;
  },
  get visibleTextEditors() {
    return active.editor ? [active.editor] : [];
  },
  onDidChangeActiveTextEditor: () => new Disposable(),
  onDidChangeVisibleTextEditors: () => new Disposable(),
  showQuickPick: picks,
  showInputBox: (options) => {
    script.prompts.push({
      kind: "input",
      input: options.title,
      prompt: options.prompt,
      placeHolder: options.placeHolder,
      value: options.value,
    });
    const next = script.inputs.shift();
    return Promise.resolve(
      next === undefined
        ? undefined
        : typeof next === "function"
          ? next(options)
          : next,
    );
  },
  showInformationMessage: (message, ...rest) => buttons("info", message, rest),
  showWarningMessage: (message, ...rest) => buttons("warning", message, rest),
  showErrorMessage: (message, ...rest) => buttons("error", message, rest),
  withProgress: (options, task) => {
    script.progress.push(options.title);
    return task({ report() {} }, new CancellationTokenSource().token);
  },
  createTreeView: (id, options) => {
    const view = {
      id,
      provider: options.treeDataProvider,
      visible: false,
      onDidChangeVisibility: visibility.event,
      selection: [],
      message: undefined,
      async reveal() {},
      dispose() {},
    };
    views[id] = view;
    return view;
  },
  createStatusBarItem: (...args) => {
    const item = {
      args,
      text: "",
      tooltip: "",
      command: "",
      shown: false,
      backgroundColor: undefined,
      show() {
        this.shown = true;
      },
      hide() {
        this.shown = false;
      },
      dispose() {},
    };
    bars.push(item);
    return item;
  },
  // The output channels, by name, for a check to read what was said.
  createOutputChannel: (name) => {
    const channel = {
      name,
      lines: [],
      info(l) {
        this.lines.push(`info ${l}`);
      },
      warn(l) {
        this.lines.push(`warn ${l}`);
      },
      error(l) {
        this.lines.push(`error ${l}`);
      },
      debug(l) {
        this.lines.push(`debug ${l}`);
      },
      trace(l) {
        this.lines.push(`trace ${l}`);
      },
      show() {},
      replace() {},
      dispose() {},
    };
    channels[name] = channel;
    return channel;
  },
  async showTextDocument(document, options) {
    const range = options?.selection ?? new Range(0, 0, 0, 0);
    active.editor = {
      document,
      selection: {
        range,
        start: range.start,
        end: range.end,
        active: range.start,
        anchor: range.start,
      },
    };
  },
  openTextDocument,
  createTerminal: (options) => {
    const terminal = new Terminal(options ?? {});
    // The shell integration comes once the shell is up: at once here, unless the run says the shell has none.
    if (!terminals.silent)
      setTimeout(() => {
        const shellIntegration = {
          cwd: Uri.file(terminal.cwd ?? "/"),
          executeCommand: (commandLine) => {
            const execution = new TerminalShellExecution(terminal, commandLine);
            terminal.execution = execution;
            terminal.executed.push(commandLine);
            executionsStarted.fire({ terminal, shellIntegration, execution });
            return execution;
          },
        };
        terminal.shellIntegration = shellIntegration;
        integrations.fire({ terminal, shellIntegration });
      });
    return terminal;
  },
  get terminals() {
    return terminals.all;
  },
  onDidChangeTerminalShellIntegration: integrations.event,
  onDidStartTerminalShellExecution: executionsStarted.event,
  onDidEndTerminalShellExecution: executionsEnded.event,
  onDidCloseTerminal: closedTerminals.event,
};

const commands = new Map();
const unbound = [];
const context = {};
// What the window is asked to do on its own, as reloading is: nothing runs here.
const workbench = [];
const vscode = {
  Disposable,
  EventEmitter: Emitter,
  CancellationTokenSource,
  Uri,
  Position,
  Range,
  TextEdit,
  MarkdownString,
  SnippetString,
  TreeItem,
  TreeItemCollapsibleState: { None: 0, Collapsed: 1, Expanded: 2 },
  ThemeIcon,
  ThemeColor,
  WorkspaceEdit,
  Diagnostic: class {
    constructor(range, message, severity) {
      this.range = range;
      this.message = message;
      this.severity = severity;
    }
  },
  DiagnosticSeverity: { Error: 0, Warning: 1, Information: 2, Hint: 3 },
  CompletionItem: class {
    constructor(label, kind) {
      this.label = label;
      this.kind = kind;
    }
  },
  CompletionItemKind: new Proxy({}, { get: (_, key) => key }),
  SymbolKind: new Proxy({}, { get: (_, key) => key }),
  FoldingRange: class {
    constructor(start, end, kind) {
      this.start = start;
      this.end = end;
      this.kind = kind;
    }
  },
  FoldingRangeKind: { Comment: 1, Imports: 2, Region: 3 },
  CodeLens: class {
    constructor(range, command) {
      this.range = range;
      this.command = command;
    }
  },
  Hover: class {
    constructor(contents, range) {
      this.contents = contents;
      this.range = range;
    }
  },
  DocumentSymbol: class {
    constructor(name, detail, kind, range, selectionRange) {
      Object.assign(this, {
        name,
        detail,
        kind,
        range,
        selectionRange,
        children: [],
      });
    }
  },
  StatusBarAlignment: { Left: 1, Right: 2 },
  QuickPickItemKind: { Separator: -1, Default: 0 },
  ProgressLocation: { SourceControl: 1, Window: 10, Notification: 15 },
  FileType,
  workspace,
  window,
  commands: {
    registerCommand(id, handler, thisArg) {
      // A method that is not an arrow needs its object: VS Code calls a command with none.
      if (thisArg === undefined && handler.prototype !== undefined)
        unbound.push(id);
      commands.set(id, thisArg ? handler.bind(thisArg) : handler);
      return new Disposable();
    },
    async executeCommand(id, ...args) {
      if (id === "setContext") {
        context[args[0]] = args[1];
        return;
      }
      if (id.startsWith("workbench.")) {
        workbench.push(id);
        return;
      }
      if (!commands.has(id)) throw new Error(`no command ${id}`);
      return commands.get(id)(...args);
    },
  },
  languages: {
    registerCompletionItemProvider: (selector, provider, ...triggers) => (
      (vscode.providers.completion = { selector, provider, triggers }),
      new Disposable()
    ),
    registerHoverProvider: (selector, provider) => (
      (vscode.providers.hover = { selector, provider }),
      new Disposable()
    ),
    registerDocumentSymbolProvider: (selector, provider) => (
      (vscode.providers.symbols = { selector, provider }),
      new Disposable()
    ),
    registerFoldingRangeProvider: (selector, provider) => (
      (vscode.providers.folding = { selector, provider }),
      new Disposable()
    ),
    registerDocumentRangeFormattingEditProvider: (selector, provider) => (
      (vscode.providers.rangeFormat = { selector, provider }),
      new Disposable()
    ),
    registerDocumentFormattingEditProvider: (selector, provider) => (
      (vscode.providers.format = { selector, provider }),
      new Disposable()
    ),
    registerCodeLensProvider: (selector, provider) => (
      (vscode.providers.lenses = { selector, provider }),
      new Disposable()
    ),
    createDiagnosticCollection: () => {
      const mine = new Map();
      return {
        set(uri, list) {
          mine.set(uri.toString(), list);
          vscode.diagnostics.set(uri.toString(), list);
        },
        delete(uri) {
          mine.delete(uri.toString());
          vscode.diagnostics.delete(uri.toString());
        },
        get(uri) {
          return mine.get(uri.toString());
        },
        dispose() {},
      };
    },
  },
  providers: {},
  diagnostics: new Map(),
};
const harness = { trusted: true, folders: [] };
// No installer is ever fetched here.
globalThis.fetch = async () => {
  throw new Error("the harness fetches nothing");
};

const original = Module._load;
Module._load = function (request, ...rest) {
  return request === "vscode" ? vscode : original.call(this, request, ...rest);
};
const require = createRequire(`${REPO}/dist/extension.js`);

// --- checks
const results = [];
const check = (name, ok, detail = "") => {
  results.push({ name, ok: !!ok, detail });
};
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(test, ms = 8000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (test()) return true;
    await sleep(20);
  }
  return test();
}
const calls = () =>
  fs
    .readFileSync(LOG, "utf8")
    .split("\n")
    .filter((line) => line !== "")
    .map((line) => line.split("\t"));
const show = (value) => JSON.stringify(value) ?? "";

try {
  const stale = new Set(
    fs.readdirSync(tmpdir()).filter((name) => name.startsWith("rbm-vscode-")),
  );
  const extension = require(`${REPO}/dist/extension.js`);
  const subscriptions = [];
  extension.activate({
    subscriptions,
    extensionPath: REPO,
    globalState: memory,
    workspaceState: {},
    secrets: {},
  });
  check("activate returns without throwing", true);

  // The manifest and the code say the same commands.
  const declared = manifest.contributes.commands.map((one) => one.command);
  const registered = [...commands.keys()];
  check(
    "every command that is a method is registered with its object",
    unbound.length === 0,
    unbound.join(" "),
  );
  check(
    "every command of the manifest is registered, and no other",
    declared.every((id) => registered.includes(id)) &&
      registered.every((id) => declared.includes(id)),
    `declared ${declared.length}, registered ${registered.length}: ${registered.filter((id) => !declared.includes(id))} ${declared.filter((id) => !registered.includes(id))}`,
  );
  const menus =
    JSON.stringify(manifest.contributes.menus) +
    JSON.stringify(manifest.contributes.viewsWelcome);
  const used = [...menus.matchAll(/command:([a-z.]+)/g)].map((m) => m[1]);
  check(
    "every command a menu or a welcome names is registered",
    used.every((id) => registered.includes(id) || id === "rbm.services.focus"),
    used.filter((id) => !registered.includes(id)).join(" "),
  );
  check(
    "no debugger is contributed",
    manifest.contributes.debuggers === undefined,
    show(Object.keys(manifest.contributes)),
  );
  check(
    "every command the buttons above the file run is registered",
    used.length > 0 &&
      [
        "rbm.services.focus",
        "rbm.install",
        "rbm.services.apply",
        "rbm.services.build",
        "rbm.add",
      ].every((id) => id === "rbm.services.focus" || registered.includes(id)),
  );

  // rbm is found: the fake, with --json.
  check(
    "rbm is looked for when the window starts",
    await until(() => context["rbm.checked"] === true),
  );
  check("rbm.installed is said", context["rbm.installed"] === true);
  check(
    "a newer release is looked for as rbm is found, by a dry run of the upgrade, and nothing is said where there is none",
    (await until(() =>
      channels.RBM.lines.some((one) =>
        one.endsWith("nothing to upgrade: rbm 0.1.2 is the latest release"),
      ),
    )) && script.prompts.length === 0,
    show([channels.RBM.lines, script.prompts]),
  );
  check(
    "the language is registered for every provider",
    [
      "completion",
      "hover",
      "symbols",
      "folding",
      "rangeFormat",
      "format",
      "lenses",
    ].every((one) => vscode.providers[one]?.selector.language === "rbm"),
    Object.keys(vscode.providers).join(" "),
  );
  check(
    "the same object gives the outline and the folding",
    vscode.providers.symbols.provider === vscode.providers.folding.provider,
  );
  check(
    "completion is triggered by characters",
    vscode.providers.completion.triggers.every((t) => typeof t === "string") &&
      vscode.providers.completion.triggers.length > 0,
    show(vscode.providers.completion.triggers),
  );

  // No folder open: nothing to show.
  const tree = views["rbm.services"].provider;
  let items = tree.getChildren();
  check(
    "no folder, no rows, and no workspace context",
    items.length === 0 && context["rbm.workspace"] === false,
  );

  // A folder of the family.
  const ws = Uri.file(`${ROOT}/ws`);
  harness.folders = [{ uri: ws, name: "ws", index: 0 }];
  await commands.get("rbm.refresh")();
  items = tree.getChildren();
  check(
    "the root is one workspace, its own",
    items.length === 1 && items[0].kind === "workspace" && items[0].own,
    show(items.map((one) => one.kind)),
  );
  let row = tree.getTreeItem(items[0]);
  check(
    "its row says what it is and opens its file",
    row.contextValue === "workspace own" &&
      row.description.includes("running") &&
      row.command.command === "rbm.openConfig" &&
      row.command.arguments[0] === `${ROOT}/ws`,
    `${row.contextValue} | ${row.description}`,
  );
  const under = tree.getChildren(items[0]);
  check(
    "under it the service, then the registered and the unregistered workspace",
    show(
      under.map((one) =>
        one.kind === "service"
          ? `service:${one.service.name}`
          : `workspace:${one.node.directory.replace(ROOT, "")}`,
      ),
    ) ===
      show(["service:talker", "workspace:/ws/src/a", "workspace:/ws/src/b"]),
    show(under.map((one) => one.kind)),
  );
  const serviceRow = tree.getTreeItem(under[0]);
  check(
    "the service row shows the state the status read and what its tooltip says",
    serviceRow.contextValue === "service running" &&
      serviceRow.description === "running" &&
      serviceRow.tooltip.value.includes("`rbm start talker`"),
    `${serviceRow.contextValue} | ${serviceRow.description}`,
  );
  const registeredRow = tree.getTreeItem(under[1]);
  const looseRow = tree.getTreeItem(under[2]);
  check(
    "a registered child and one the file above does not know of are told apart",
    registeredRow.contextValue === "workspace child" &&
      looseRow.contextValue === "workspace unregistered" &&
      looseRow.description.includes("not registered") &&
      registeredRow.description.includes(registeredRow.label),
    `${registeredRow.contextValue} | ${looseRow.contextValue} | ${looseRow.description}`,
  );
  check(
    "contexts for the menus",
    context["rbm.workspace"] === true &&
      context["rbm.services"] === true &&
      context["rbm.submodules"] === true,
    show(context),
  );

  // Not trusted: nothing runs.
  harness.trusted = false;
  let count = calls().length;
  await commands.get("rbm.service.start")(ws.toString(), "talker");
  check(
    "in a workspace that is not trusted, no rbm runs and it is said",
    calls().length === count &&
      terminals.all.length === 0 &&
      script.prompts.at(-1)?.message?.includes("not trusted"),
    show(script.prompts.at(-1)),
  );
  harness.trusted = true;

  // Start from a button above the file, and from the row of the view: in the integrated terminal.
  script.prompts.length = 0;
  let made = [];
  const bin = `${ROOT}/bin`;
  const lines = () =>
    terminals.all.map((one) => [one.name, one.cwd, one.executed, one.sent]);
  await commands.get("rbm.service.start")(ws.toString(), "talker");
  const talkerTerminal = terminals.all.at(-1);
  check(
    "Start opens a terminal of the service in its workspace, and runs rbm start there",
    terminals.all.length === 1 &&
      talkerTerminal.name === "RBM: talker" &&
      talkerTerminal.cwd === `${ROOT}/ws` &&
      talkerTerminal.iconPath?.id === "rocket" &&
      talkerTerminal.shown === 1 &&
      talkerTerminal.executed[0] === `${bin}/rbm start talker`,
    show(lines()),
  );
  check(
    "Start ended without a word",
    script.prompts.length === 0,
    show(script.prompts),
  );
  await commands.get("rbm.service.stop")(under[0]);
  check(
    "Stop from the row of the service goes to the terminal of the service",
    terminals.all.length === 1 &&
      talkerTerminal.executed.at(-1) === `${bin}/rbm stop talker`,
    show(lines()),
  );
  count = calls().length;
  talkerTerminal.execution.finish(0);
  check(
    "when the command of a terminal ends, the services are asked what they are doing again",
    await until(
      () =>
        calls()
          .slice(count)
          .some((c) => c[1] === "status --json"),
      1500,
    ),
    show(calls().slice(count)),
  );
  script.picks.push((list) => list.find((one) => one.label === "loose"));
  await commands.get("rbm.service.restart")(under[2]);
  const looseTerminal = terminals.all.at(-1);
  check(
    "Restart from the row of the loose workspace opens a terminal in that one, for the service picked",
    terminals.all.length === 2 &&
      looseTerminal.name === "RBM: loose" &&
      looseTerminal.cwd === `${ROOT}/ws/src/b` &&
      looseTerminal.executed[0] === `${bin}/rbm restart loose`,
    show(lines()),
  );
  count = calls().length;
  await commands.get("rbm.service.enable")(tree.getChildren(under[1])[0]);
  made = calls().slice(count);
  check(
    "Enable from the row of a service of a submodule runs in that one",
    made.some((c) => c[1] === "enable driver" && c[0] === `${ROOT}/ws/src/a`),
    show(made),
  );
  // The journal in a terminal of its own. The refresh an ending asked for may still be landing: a status read is not the command's.
  count = calls().length;
  await commands.get("rbm.service.logs")(ws.toString(), "talker");
  const logsTerminal = terminals.all.find(
    (one) => one.name === "RBM: logs talker",
  );
  check(
    "Show Service Logs follows the journal in a terminal of its own, and nothing else runs",
    logsTerminal?.cwd === `${ROOT}/ws` &&
      logsTerminal.executed[0] === `${bin}/rbm logs talker --lines 100` &&
      calls()
        .slice(count)
        .every((c) => c[1] === "status --json"),
    show([lines(), calls().slice(count)]),
  );
  await commands.get("rbm.service.logs")(ws.toString(), "talker");
  check(
    "followed still, the journal is shown again and not started twice",
    logsTerminal.executed.length === 1 && logsTerminal.shown === 2,
    show([logsTerminal.executed, logsTerminal.shown]),
  );
  // The viewer is quit, the setting says other lines, and the shell was taken elsewhere.
  logsTerminal.execution.finish(0);
  await sleep(100);
  workspace.getConfiguration("rbm.logs").update("lines", 5);
  logsTerminal.shellIntegration.cwd = Uri.file("/elsewhere");
  await commands.get("rbm.service.logs")(ws.toString(), "talker");
  check(
    "the viewer quit, the journal is followed again: the lines the setting says, back in the workspace of the service",
    logsTerminal.executed[1] ===
      `cd ${ROOT}/ws && ${bin}/rbm logs talker --lines 5`,
    show(logsTerminal.executed),
  );
  workspace.getConfiguration("rbm.logs").update("lines", 100);
  logsTerminal.shellIntegration.cwd = Uri.file(`${ROOT}/ws`);
  // A terminal closed is not used again.
  logsTerminal.dispose();
  count = terminals.all.length;
  await commands.get("rbm.service.logs")(ws.toString(), "talker");
  check(
    "a terminal closed is forgotten: a new one follows the journal",
    terminals.all.length === count + 1 &&
      terminals.all.at(-1).name === "RBM: logs talker" &&
      terminals.all.at(-1).executed[0] === `${bin}/rbm logs talker --lines 100`,
    show(lines()),
  );
  // Where the shell has no integration, the line is sent as typed: an action in the terminal of the service, a journal in a new one each time.
  terminals.silent = true;
  const driver = tree.getChildren(under[1])[0];
  await commands.get("rbm.service.restart")(driver);
  const driverTerminal = terminals.all.at(-1);
  check(
    "without the shell integration of a terminal, the line is sent as typed",
    driverTerminal.name === "RBM: driver" &&
      driverTerminal.cwd === `${ROOT}/ws/src/a` &&
      driverTerminal.executed.length === 0 &&
      driverTerminal.sent[0] === `${bin}/rbm restart driver`,
    show(lines()),
  );
  await commands.get("rbm.service.start")(driver);
  check(
    "an action goes to the terminal of the service again, as typed",
    terminals.all.at(-1) === driverTerminal &&
      driverTerminal.sent[1] === `${bin}/rbm start driver`,
    show(lines()),
  );
  count = terminals.all.length;
  await commands.get("rbm.service.logs")(driver);
  await commands.get("rbm.service.logs")(driver);
  check(
    "a journal goes to a new terminal each time where nothing is known of what runs in one",
    terminals.all.length === count + 2 &&
      terminals.all
        .slice(-2)
        .every(
          (one) => one.name === "RBM: logs driver" && one.sent.length === 1,
        ),
    show(lines()),
  );
  terminals.silent = false;

  // Register and unregister from the row.
  count = calls().length;
  await commands.get("rbm.submodule.registerHere")(under[2]);
  made = calls().slice(count);
  check(
    "Register from the row of the unregistered workspace: the file above takes it in",
    made.some((c) => c[1] === "submodule add src/b" && c[0] === `${ROOT}/ws`),
    show(made),
  );
  count = calls().length;
  await commands.get("rbm.submodule.unregisterHere")(under[1]);
  made = calls().slice(count);
  check(
    "Unregister from the row of a registered one, by the entry as written",
    made.some(
      (c) => c[1] === "submodule remove src/a" && c[0] === `${ROOT}/ws`,
    ),
    show(made),
  );
  count = calls().length;
  await commands.get("rbm.submodule.registerHere")(under[1]);
  await commands.get("rbm.submodule.unregisterHere")(under[2]);
  await commands.get("rbm.submodule.registerHere")({ kind: "notice" });
  await commands.get("rbm.submodule.registerHere")();
  check("neither acts on a row that is not its own", calls().length === count);

  // The lists of the view's title.
  script.picks.push(() => undefined);
  count = calls().length;
  await commands.get("rbm.submodule.add")(ws.toString());
  made = calls().slice(count);
  check(
    "Register Submodule… reads what is below from the disk and asks; nothing runs until it is said",
    made.length === 0 &&
      script.prompts.at(-1)?.pick === "Register Submodule" &&
      show(script.prompts.at(-1).items) === show(["src/b"]),
    show(script.prompts.at(-1)),
  );
  script.picks.push((list) => list.slice(0, 1));
  count = calls().length;
  await commands.get("rbm.submodule.add")(ws.toString());
  made = calls().slice(count);
  check(
    "picked, rbm submodule add runs with what was",
    made.some((c) => c[1] === "submodule add src/b"),
    show(made),
  );
  script.picks.push((list) => list.slice(0, 1));
  count = calls().length;
  await commands.get("rbm.submodule.remove")(ws.toString());
  made = calls().slice(count);
  check(
    "Unregister Submodule… lists the registered ones, and runs when said",
    made.some((c) => c[1] === "submodule remove src/a") &&
      script.prompts.at(-1)?.items?.[0] === "src/a",
    show(made),
  );

  // A refusal is shown with the words of rbm.
  process.env.RBM_FAKE_FAIL = "apply";
  script.buttons.push((words) => words[0]);
  await commands.get("rbm.services.apply")(ws.toString());
  delete process.env.RBM_FAKE_FAIL;
  check(
    "a refusal is shown as rbm said it, with the Output offered",
    script.prompts.some(
      (one) =>
        one.message ===
          "rbm apply did not do: error: apply is refused by the fake" &&
        one.words.includes("Show Output"),
    ),
    show(script.prompts.filter((one) => one.message?.includes("did not do"))),
  );

  // The password sudo asks for: asked once in a box, then kept.
  script.inputs.push("right");
  let asked = script.prompts.length;
  await commands.get("rbm.services.apply")(ws.toString());
  const applied = calls().filter((c) => c[1] === "apply");
  const asks = script.prompts
    .slice(asked)
    .filter((one) => one.kind === "input");
  check(
    "apply: asked for the password when the helper left its mark",
    asks.length === 1 &&
      asks[0].prompt.includes("rbm needs root") &&
      applied.length >= 3 &&
      applied.at(-1)[2] === "askpass password",
    show([asks, applied.slice(-2)]),
  );
  process.env.RBM_FAKE_FAIL = "apply";
  script.buttons.push(() => undefined);
  count = calls().length;
  asked = script.prompts.length;
  await commands.get("rbm.services.apply")(ws.toString());
  made = calls().slice(count);
  check(
    "with the password kept, rbm runs once more with it and is not asked again",
    made.filter((c) => c[1] === "apply").length === 1 &&
      made.find((c) => c[1] === "apply")[2] === "askpass password" &&
      !script.prompts.slice(asked).some((one) => one.kind === "input"),
    show([made, script.prompts.slice(asked)]),
  );
  delete process.env.RBM_FAKE_FAIL;
  const helpers = fs
    .readdirSync(tmpdir())
    .filter((name) => name.startsWith("rbm-vscode-") && !stale.has(name));
  const held = helpers.flatMap((name) =>
    fs
      .readdirSync(path.join(tmpdir(), name))
      .map((file) => [
        file,
        fs.readFileSync(path.join(tmpdir(), name, file), "utf8"),
      ]),
  );
  check(
    "one directory of this user alone holds the helper, and no password is in it",
    helpers.length === 1 &&
      (fs.statSync(path.join(tmpdir(), helpers[0])).mode & 0o777) === 0o700 &&
      held.some(
        ([file, body]) =>
          file === "askpass.sh" && body.includes("RBM_SUDO_PASSWORD"),
      ) &&
      !held.some(([, body]) => body.includes("right")),
    show([helpers, held.map(([file]) => file)]),
  );
  count = calls().length;
  asked = script.prompts.length;
  script.picks.push((list) => list.filter((one) => one.label === "src/b"));
  await commands.get("rbm.submodule.add")(items[0]);
  made = calls().slice(count);
  check(
    "a command that needs no root runs without the helper and without the password",
    made.some((c) => c[1] === "submodule add src/b" && c[2] === ""),
    show(made),
  );
  // apply wrote and started everything, and a service did not stay up: rbm says each with a warning, counts them in its error, and ends with 101.
  process.env.RBM_FAKE_UNSETTLED = "1";
  script.buttons.push((words) => words[0]);
  asked = script.prompts.length;
  count = calls().length;
  await commands.get("rbm.services.apply")(ws.toString());
  made = calls().slice(count);
  delete process.env.RBM_FAKE_UNSETTLED;
  check(
    "an apply after which a service did not stay up is said as a warning with the first of them, not as a refusal",
    made.some((c) => c[1] === "apply" && c[2] === "askpass password") &&
      script.prompts.slice(asked).length === 1 &&
      script.prompts[asked].kind === "warning" &&
      script.prompts[asked].message ===
        "rbm apply wrote and started the services, but talker.service did not stay up: exited with status 3, restarting" &&
      show(script.prompts[asked].words) === show(["Show Output"]),
    show([made.map((c) => c.slice(0, 3)), script.prompts.slice(asked)]),
  );
  script.buttons.push(() => undefined);
  count = calls().length;
  await commands.get("rbm.services.uninstall")(ws.toString());
  check(
    "Uninstall asks, and nothing runs when it is not said",
    calls().length === count &&
      script.prompts.at(-1).message.includes("Stop, disable and remove"),
    script.prompts.at(-1).message,
  );

  // The providers on the file of the root.
  const doc = await openTextDocument(Uri.file(`${ROOT}/ws/rbm.toml`));
  await window.showTextDocument(doc);
  const at = (needle) =>
    doc.positionAt(doc.getText().indexOf(needle) + needle.length);
  const completions =
    await vscode.providers.completion.provider.provideCompletionItems(
      doc,
      at("restart_sec = "),
    );
  check(
    "completion where a number is taken offers nothing of lists",
    Array.isArray(completions) && completions.length === 0,
    show(completions?.map((one) => one.label)),
  );
  const policy =
    await vscode.providers.completion.provider.provideCompletionItems(
      doc,
      at('restart = "'),
    );
  check(
    "completion offers the policies of restart, as snippets",
    policy.some(
      (one) =>
        one.label === "on-failure" && one.insertText instanceof SnippetString,
    ),
    show(policy.map((one) => [one.label, one.insertText?.value])),
  );
  const key = at("restart_sec");
  const hover = vscode.providers.hover.provider.provideHover(
    doc,
    new Position(key.line, key.character - 2),
  );
  check(
    "hover on a setting says its meaning in Markdown",
    hover instanceof vscode.Hover &&
      hover.contents.value.length > 10 &&
      hover.range.start.line === key.line,
    hover?.contents?.value?.slice(0, 80),
  );
  const symbols = vscode.providers.symbols.provider.provideDocumentSymbols(doc);
  const names = (list) =>
    list.map(
      (one) => `${one.name}(${one.children.map((c) => c.name).join(",")})`,
    );
  check(
    "the outline is the file's tables and its services",
    show(names(symbols)) ===
      show([
        "submodules()",
        "systemd(unit_dir,wanted_by)",
        "default(restart,restart_sec)",
        "talker(name,command,environment)",
      ]),
    names(symbols).join(" "),
  );
  check(
    "every symbol's selection lies within its range",
    symbols.every(
      (one) =>
        one.range.contains(one.selectionRange.start) &&
        one.range.contains(one.selectionRange.end) &&
        one.range.start.line <= one.range.end.line &&
        one.range.end.line < doc.lineCount,
    ),
  );
  const folds = vscode.providers.folding.provider.provideFoldingRanges(doc);
  check(
    "folding ranges have lines within the file",
    folds.every((one) => one.end < doc.lineCount && one.start <= one.end),
    show(folds),
  );
  const edits =
    vscode.providers.format.provider.provideDocumentFormattingEdits(doc);
  const formatted = applyTo(doc, edits);
  check(
    "formatting lines up the `=` of neighboring settings, and nothing else",
    formatted.includes(
      '[systemd]\nunit_dir  = "/etc/systemd/system"\nwanted_by = "multi-user.target"',
    ) &&
      formatted.includes('restart     = "on-failure"\nrestart_sec = 3') &&
      formatted.replace(/[ =]+/g, " ") === doc.getText().replace(/[ =]+/g, " "),
    show(
      formatted.slice(
        formatted.indexOf("[systemd]"),
        formatted.indexOf("[[services]]"),
      ),
    ),
  );
  const part = new Range(
    at("[default]").line,
    0,
    at("restart_sec = 3").line,
    doc.lineAt(at("restart_sec = 3").line).text.length,
  );
  const some =
    vscode.providers.rangeFormat.provider.provideDocumentRangeFormattingEdits(
      doc,
      part,
    );
  check(
    "formatting a range leaves the lines outside it alone",
    applyTo(doc, some).includes('unit_dir = "/etc/systemd/system"') &&
      applyTo(doc, some).includes('restart     = "on-failure"'),
    show(some.map((one) => one.newText)),
  );
  doc.text = doc
    .getText()
    .replace("restart_sec = 3", "restart_sec = 3\nnonsense = 1");
  changed.fire({ document: doc, contentChanges: [], reason: 0 });
  await sleep(500);
  const found = vscode.diagnostics.get(doc.uri.toString()) ?? [];
  const lineOf = (needle) =>
    doc
      .getText()
      .split("\n")
      .findIndex((l) => l.startsWith(needle));
  check(
    "diagnostics say what rbm refuses, where, as errors of rbm",
    found.some(
      (one) =>
        one.message.startsWith("unknown field `nonsense`") &&
        one.range.start.line === lineOf("nonsense") &&
        one.severity === 0 &&
        one.source === "rbm",
    ),
    show(found.map((one) => [one.message.slice(0, 40), one.range.start.line])),
  );
  doc.text = doc.getText().replace("\nnonsense = 1", "");
  changed.fire({ document: doc, contentChanges: [], reason: 0 });
  await sleep(500);
  check(
    "mended, the diagnostics go",
    (vscode.diagnostics.get(doc.uri.toString()) ?? []).length === 0,
    show(vscode.diagnostics.get(doc.uri.toString())?.map((one) => one.message)),
  );
  // The buttons above the file, by what the service is doing: the fake says talker runs.
  const lensesOf = () =>
    vscode.providers.lenses.provider.provideCodeLenses(doc);
  const lens = (all, id) => all.find((one) => one.command.command === id);
  const titles = (all) => all.map((one) => one.command.title);
  const TOP = [
    "$(cloud-upload) Apply",
    "$(tools) Build",
    "$(list-tree) Status",
    "$(pulse) Doctor",
    "$(add) Service",
  ];
  const talkerAt = lineOf('name = "talker"');
  let lenses = lensesOf();
  check(
    "the buttons above the file: the workspace's, the running service's, and one for the default environment",
    show(titles(lenses)) ===
      show([
        ...TOP,
        "$(debug-stop) Stop",
        "$(debug-restart) Restart",
        "$(output) Logs",
        "$(ellipsis) More",
        "$(add) Environment",
      ]),
    titles(lenses).join(" | "),
  );
  const more = lens(lenses, "rbm.service.edit");
  check(
    "a button names the file and the service, and says what the service is",
    lens(lenses, "rbm.service.stop").command.arguments[1] === "talker" &&
      lens(lenses, "rbm.service.stop").command.tooltip ===
        "rbm stop: talker is running" &&
      more.command.arguments[0] === doc.uri.toString() &&
      more.command.arguments[1] === `service@${talkerAt}` &&
      lens(lenses, "rbm.doctor").command.arguments[0] === doc.uri.toString() &&
      more.range.start.line === talkerAt,
    show(lenses.slice(4).map((one) => one.command.arguments)),
  );
  // What may be done depends on what the service is doing.
  const AS_IT_IS = [
    ["inactive", ["$(debug-start) Start", "$(output) Logs"]],
    [
      "failed",
      ["$(debug-start) Start", "$(debug-stop) Stop", "$(output) Logs"],
    ],
    ["changing", ["$(output) Logs"]],
    // Started again by the manager: stopped or started from the beginning.
    [
      "restarting",
      ["$(debug-stop) Stop", "$(debug-restart) Restart", "$(output) Logs"],
    ],
    ["missing", ["$(cloud-upload) Apply"]],
  ];
  for (const [state, buttons] of AS_IT_IS) {
    process.env.RBM_FAKE_STATE = state;
    await commands.get("rbm.refresh")();
    lenses = lensesOf();
    check(
      `a service that is ${state} has the buttons it can do, and no other`,
      show(titles(lenses)) ===
        show([...TOP, ...buttons, "$(ellipsis) More", "$(add) Environment"]),
      titles(lenses).join(" | "),
    );
  }
  process.env.RBM_FAKE_STATE = "active";
  process.env.RBM_FAKE_NAME = "other";
  await commands.get("rbm.refresh")();
  lenses = lensesOf();
  check(
    "a service nothing was read of keeps every button, saying no state",
    show(titles(lenses)) ===
      show([
        ...TOP,
        "$(debug-start) Start",
        "$(debug-stop) Stop",
        "$(debug-restart) Restart",
        "$(output) Logs",
        "$(ellipsis) More",
        "$(add) Environment",
      ]) && lens(lenses, "rbm.service.start").command.tooltip === "rbm start",
    titles(lenses).join(" | "),
  );
  delete process.env.RBM_FAKE_STATE;
  delete process.env.RBM_FAKE_NAME;
  await commands.get("rbm.refresh")();

  // What the view and the bar say of a health check, and of a service the manager starts again.
  const shownBy = async (state, health) => {
    process.env.RBM_FAKE_STATE = state;
    if (health) process.env.RBM_FAKE_HEALTH = health;
    await commands.get("rbm.refresh")();
    delete process.env.RBM_FAKE_STATE;
    delete process.env.RBM_FAKE_HEALTH;
    const [root] = tree.getChildren();
    const [service] = tree.getChildren(root);
    const item = bars[0];
    return {
      row: tree.getTreeItem(service),
      root: tree.getTreeItem(root),
      bar: {
        text: item.text,
        tooltip: item.tooltip,
        color: item.backgroundColor?.id ?? "",
      },
    };
  };
  const healthy = await shownBy("active", "healthy");
  check(
    "a service that passes its check says so next to its name, in its tooltip and on the root",
    healthy.row.description === "running · healthy" &&
      healthy.row.iconPath.id === "circle-filled" &&
      healthy.row.iconPath.color.id === "testing.iconPassed" &&
      healthy.row.tooltip.value.includes(
        "talker.service: running (running), enabled, up 5m",
      ) &&
      healthy.row.tooltip.value.includes("\n\nHealthy") &&
      healthy.root.description === "1/1 running" &&
      healthy.bar.text === "$(rocket) RBM 1/1" &&
      healthy.bar.color === "",
    show([
      healthy.row.description,
      healthy.row.tooltip.value.slice(-60),
      healthy.root.description,
      healthy.bar,
    ]),
  );
  const starting = await shownBy("active", "starting");
  check(
    "one whose check is still waiting says that",
    starting.row.description === "running · starting" &&
      starting.row.tooltip.value.includes("\n\nBecoming healthy") &&
      starting.bar.text === "$(rocket) RBM 1/1",
    show([starting.row.description, starting.bar]),
  );
  const unhealthy = await shownBy("active", "unhealthy");
  check(
    "one that runs and fails its check is marked so, with what fails; the bar counts it",
    unhealthy.row.description === "running · unhealthy" &&
      unhealthy.row.iconPath.color.id === "testing.iconErrored" &&
      unhealthy.row.tooltip.value.includes(
        "Unhealthy: the line `EtherCAT connected` is not in the log",
      ) &&
      unhealthy.row.tooltip.value.includes(
        "the line `EtherCAT connected` is not in the log · rbm logs talker",
      ) &&
      unhealthy.root.description === "1/1 running, 1 unhealthy" &&
      unhealthy.bar.text === "$(warning) RBM 1/1 (1 unhealthy)" &&
      unhealthy.bar.tooltip ===
        "1 of 1 services running, 1 failing their health check. Show the services." &&
      unhealthy.bar.color === "statusBarItem.warningBackground",
    show([
      unhealthy.row.description,
      unhealthy.row.tooltip.value,
      unhealthy.bar,
    ]),
  );
  const failed = await shownBy("failed");
  check(
    "one that failed says how its last run ended and how often it was started again; the bar counts it failed",
    failed.row.contextValue === "service failed" &&
      failed.row.description === "failed" &&
      failed.row.iconPath.color.id === "testing.iconFailed" &&
      failed.row.tooltip.value.includes(
        "talker.service: failed (failed), enabled, exit status 3, restarted 3 times",
      ) &&
      failed.row.tooltip.value.includes(
        "\n\nexit status 3, restarted 3 times · rbm logs talker",
      ) &&
      failed.bar.text === "$(error) RBM 0/1 (1 failed)" &&
      failed.bar.tooltip ===
        "0 of 1 services running, 1 failed. Show the services." &&
      failed.bar.color === "statusBarItem.errorBackground",
    show([failed.row.description, failed.row.tooltip.value, failed.bar]),
  );
  const sick = await shownBy("failed", "unhealthy");
  check(
    "one that failed and fails its check says both, and the bar counts it failed and unhealthy",
    sick.row.description === "failed" &&
      sick.row.tooltip.value.includes(
        "Unhealthy: the line `EtherCAT connected` is not in the log",
      ) &&
      sick.row.tooltip.value.includes(
        "\n\nthe line `EtherCAT connected` is not in the log · rbm logs talker",
      ) &&
      sick.bar.tooltip ===
        "0 of 1 services running, 1 failed, 1 unhealthy. Show the services.",
    show([sick.row.tooltip.value, sick.bar]),
  );
  const restarting = await shownBy("restarting");
  check(
    "one the manager starts again is said so, with the signal that cut its last run; the bar counts it among the failed",
    restarting.row.contextValue === "service restarting" &&
      restarting.row.description === "restarting" &&
      restarting.row.iconPath.id === "sync" &&
      restarting.row.tooltip.value.includes(
        "talker.service: restarting (auto-restart), enabled, up 4s, signal 9, restarted 15 times",
      ) &&
      restarting.bar.text === "$(error) RBM 0/1 (1 failed)" &&
      restarting.bar.tooltip ===
        "0 of 1 services running, 1 failed, 1 of them restarting. Show the services.",
    show([
      restarting.row.description,
      restarting.row.tooltip.value,
      restarting.bar,
    ]),
  );
  process.env.RBM_FAKE_HEALTH = "unhealthy";
  await commands.get("rbm.refresh")();
  lenses = lensesOf();
  check(
    "a service that runs and fails its check keeps the buttons of one that runs",
    show(titles(lenses)) ===
      show([
        ...TOP,
        "$(debug-stop) Stop",
        "$(debug-restart) Restart",
        "$(output) Logs",
        "$(ellipsis) More",
        "$(add) Environment",
      ]),
    titles(lenses).join(" | "),
  );
  delete process.env.RBM_FAKE_HEALTH;
  await commands.get("rbm.refresh")();

  // Add Environment Variable: into the inline table of the service.
  script.inputs.push("ROS_DOMAIN_ID", "7");
  await commands.get("rbm.environment.add")(
    doc.uri.toString(),
    more.command.arguments[1],
  );
  check(
    "a variable goes into the inline table of the service, as TOML writes an integer",
    doc
      .getText()
      .includes(
        'environment = { RCUTILS_COLORIZED_OUTPUT = "0", ROS_DOMAIN_ID = 7 }',
      ),
    doc
      .getText()
      .split("\n")
      .find((l) => l.includes("environment")),
  );
  script.inputs.push("ROS_LOCALHOST_ONLY", '"1"');
  await commands.get("rbm.environment.add")(doc.uri.toString(), "default");
  check(
    "for [default] a table is made, where the file has the kind",
    doc.getText().includes('environment = { ROS_LOCALHOST_ONLY = "1" }'),
    doc
      .getText()
      .split("\n")
      .filter((l) => l.includes("environment"))
      .join(" / "),
  );
  script.inputs.push("A_B", "x");
  script.picks.push((list) => list.find((one) => one.label.includes("talker")));
  // The cursor where no table is: on the first line.
  await window.showTextDocument(doc, { selection: new Range(0, 0, 0, 0) });
  await commands.get("rbm.environment.add")(doc.uri.toString());
  check(
    "asked which environment when the cursor says",
    doc.getText().includes('ROS_DOMAIN_ID = 7, A_B = "x" }'),
    doc
      .getText()
      .split("\n")
      .find((l) => l.includes("A_B")),
  );
  script.inputs.push(undefined);
  const before_ = doc.getText();
  await commands.get("rbm.environment.add")(doc.uri.toString(), "default");
  check(
    "given no name, nothing is written",
    doc.getText() === before_,
    show(script.prompts.slice(-2)),
  );

  // A file as the latest rbm reads it, outside the family: the sections of launchd and of apply, and a health check.
  fs.mkdirSync(`${ROOT}/standalone`);
  const MAC = `[launchd]
plist_dir = "/Library/LaunchDaemons"

[apply]
confirm_sec = 5

[[services]]
name = "talker"
command = "ros2 run demo_nodes_cpp talker"
healthcheck.test = ["LOG", "EtherCAT connected"]
healthcheck.interval = "5s"

[services.environment]
ROS_DOMAIN_ID = 7
`;
  fs.writeFileSync(`${ROOT}/standalone/rbm.toml`, MAC);
  const mac = await openTextDocument(Uri.file(`${ROOT}/standalone/rbm.toml`));
  await window.showTextDocument(mac);
  const macAt = (needle) =>
    mac.positionAt(mac.getText().indexOf(needle) + needle.length);
  const completionAt = async (document, position) =>
    (await vscode.providers.completion.provider.provideCompletionItems(
      document,
      position,
    )) ?? [];
  const messagesOf = (document) =>
    (vscode.diagnostics.get(document.uri.toString()) ?? []).map((one) => [
      one.message,
      document.getText().split("\n")[one.range.start.line],
    ]);
  check(
    "a file for launchd with a health check is refused by nothing",
    messagesOf(mac).length === 0,
    show(messagesOf(mac)),
  );
  check(
    "its outline has the two sections and the service with its check and its variables",
    show(
      names(vscode.providers.symbols.provider.provideDocumentSymbols(mac)),
    ) ===
      show([
        "launchd(plist_dir)",
        "apply(confirm_sec)",
        "talker(name,command,healthcheck.test,healthcheck.interval,environment)",
      ]),
    names(vscode.providers.symbols.provider.provideDocumentSymbols(mac)).join(
      " | ",
    ),
  );
  const logDir = await completionAt(mac, macAt("[launchd]\n"));
  check(
    "in [launchd] the other setting is offered, and confirm_sec its numbers",
    show(
      logDir.map((one) => [one.label, one.insertText ?? null, one.detail]),
    ) === show([["log_dir", null, "path, default `/Library/Logs/rbm`"]]) &&
      show(
        (await completionAt(mac, macAt("confirm_sec = "))).map(
          (one) => one.label,
        ),
      ) === show(["0", "2", "5"]),
    show(logDir.map((one) => [one.label, one.detail])),
  );
  const hoverOn = (needle) =>
    vscode.providers.hover.provider.provideHover(mac, macAt(needle));
  check(
    "hover says what the sections and their settings are for",
    hoverOn("[launch")?.contents.value.includes(
      "For macOS, where launchd runs the services",
    ) &&
      hoverOn("confirm_se")?.contents.value.includes("Defaults to `2`.") &&
      hoverOn("plist_di")?.contents.value.includes(
        "Defaults to `/Library/LaunchDaemons`.",
      ) &&
      hoverOn('healthcheck.test = ["LO')?.contents.value.startsWith("**LOG**"),
    show([
      hoverOn("[launch")?.contents.value.slice(0, 90),
      hoverOn('healthcheck.test = ["LO')?.contents.value.slice(0, 60),
    ]),
  );
  // In a file for systemd, the keys of the [Unit] section that rbm does not write itself.
  fs.mkdirSync(`${ROOT}/unit`);
  const UNIT = `[systemd]
unit_dir = "/etc/systemd/system"

[[services]]
name = "talker"
command = "ros2 run demo_nodes_cpp talker"
unit.After = "network-online.target"
unit.
`;
  fs.writeFileSync(`${ROOT}/unit/rbm.toml`, UNIT);
  const unit = await openTextDocument(Uri.file(`${ROOT}/unit/rbm.toml`));
  // Right after the dot of the half-written key.
  const unitKeys = await completionAt(unit, unit.positionAt(UNIT.length - 1));
  const afterKey = vscode.providers.hover.provider.provideHover(
    unit,
    unit.positionAt(UNIT.indexOf("unit.Af") + 7),
  );
  check(
    "after `unit.` the keys of the [Unit] section are offered that rbm does not write itself; hover says where systemd takes them",
    show(unitKeys.map((one) => one.label)) ===
      show([
        "After",
        "AssertPathExists",
        "Before",
        "BindsTo",
        "ConditionPathExists",
        "ConditionPathExistsGlob",
        "Conflicts",
        "Documentation",
        "OnFailure",
        "PartOf",
        "StartLimitIntervalSec",
        "Wants",
      ]) &&
      // rbm refuses nothing; the half-written key is TOML's own word.
      messagesOf(unit).every(([, line]) => line === "unit.") &&
      afterKey?.contents.value ===
        '`After = "network-online.target"`\n\n---\nA key of the `[Unit]` section of the unit, as systemd takes it, after the lines rbm writes.',
    show([
      unitKeys.map((one) => one.label),
      messagesOf(unit),
      afterKey?.contents.value,
    ]),
  );
  // What rbm refuses in such a file.
  const type = async (document, text) => {
    document.text = text;
    changed.fire({ document, contentChanges: [], reason: 0 });
    await sleep(450);
  };
  await type(
    mac,
    '[systemd]\nunit_dir = "/x"\n\n[launchd]\nplist_dir = "/y"\n',
  );
  check(
    "a file with a [systemd] section and a [launchd] one is refused: it is for one manager",
    show(messagesOf(mac)) ===
      show([
        [
          "the file has a `[systemd]` section and a `[launchd]` one: it is for one manager",
          "[launchd]",
        ],
      ]),
    show(messagesOf(mac)),
  );
  const sorted = (document) => [...messagesOf(document)].sort();
  await type(
    mac,
    MAC.replace(
      'healthcheck.interval = "5s"\n',
      'healthcheck.interval = "5s"\nrestart = "on-abort"\noptions.Nice = -10\nunit.After = "network-online.target"\n',
    ),
  );
  check(
    "in a file for launchd what is systemd's is refused, and the policies it does not have",
    show(sorted(mac)) ===
      show(
        [
          [
            'talker: `restart = "on-abort"` is a policy of systemd; under launchd it is always, on-failure or never',
            'restart = "on-abort"',
          ],
          [
            "talker: `options` are settings of systemd; launchd has none, `Nice` included",
            "options.Nice = -10",
          ],
          [
            "talker: `unit.After` is a key of systemd's `[Unit]` section; launchd has none",
            'unit.After = "network-online.target"',
          ],
        ].sort(),
      ),
    show(messagesOf(mac)),
  );
  await type(
    mac,
    MAC.replace("confirm_sec = 5", "confirm_sec = 601").replace(
      'healthcheck.test = ["LOG", "EtherCAT connected"]',
      'healthcheck.test = ["LOG", "up", "again"]',
    ),
  );
  check(
    "and what is out of bounds, all of it at once where rbm stops at the first",
    show(sorted(mac)) ===
      show(
        [
          ["`confirm_sec` is 601, and at most 600", "confirm_sec = 601"],
          [
            '`LOG` takes one line, as `["LOG", "EtherCAT connected"]`',
            'healthcheck.test = ["LOG", "up", "again"]',
          ],
        ].sort(),
      ),
    show(messagesOf(mac)),
  );
  await type(mac, MAC);
  check(
    "mended, nothing is refused",
    messagesOf(mac).length === 0,
    show(messagesOf(mac)),
  );

  // The health check from the More list of this service.
  const editMac = () => commands.get("rbm.service.edit")(mac.uri.toString());
  const pickHealth = (list) =>
    list.find((one) => one.label === "$(heart) healthcheck");
  script.picks.push(pickHealth);
  script.picks.push(() => undefined);
  await editMac();
  const healthList = script.prompts.find(
    (one) => one.placeHolder === "What makes it healthy?",
  );
  check(
    "the health check is a list of its keys with what the file says, and a way to take it out",
    healthList?.pick === "Edit Service: talker" &&
      show(healthList.items) ===
        show([
          "$(heart) test",
          "$(heart) interval",
          "$(heart) timeout",
          "$(heart) retries",
          "$(heart) start_period",
          "$(close) Take the check out of this service",
        ]) &&
      show(healthList.descriptions.slice(0, 2)) ===
        show(['["LOG", "EtherCAT connected"]', '"5s"']),
    show(healthList),
  );
  // Leaving that list writes nothing.
  check("leaving the list of the check writes nothing", MAC === mac.getText());
  script.picks.push(pickHealth);
  script.picks.push((list) =>
    list.find((one) => one.label.includes("Take the check out")),
  );
  await editMac();
  check(
    "the check goes with its lines, and apply is offered",
    mac.getText() ===
      MAC.replace(
        'healthcheck.test = ["LOG", "EtherCAT connected"]\nhealthcheck.interval = "5s"\n',
        "",
      ) &&
      script.prompts.some(
        (one) =>
          one.kind === "info" &&
          one.message ===
            "talker: healthcheck taken out. rbm apply brings it to the unit." &&
          show(one.words) === show(["Apply"]),
      ),
    show([mac.getText().split("\n").slice(4, 10), script.prompts.at(-1)]),
  );
  script.picks.push(pickHealth);
  script.picks.push((list) =>
    list.find((one) => one.label === "$(heart) test"),
  );
  script.picks.push((list) => list.find((one) => one.label === "PORT"));
  script.inputs.push("8765");
  await editMac();
  const commandsList = script.prompts.find(
    (one) => one.placeHolder === "The command of the check",
  );
  check(
    "a new check takes its command from the list, then what the command takes",
    commandsList?.pick === "talker: healthcheck.test" &&
      show(commandsList?.items) ===
        show([
          "CMD",
          "CMD-SHELL",
          "LOG",
          "PORT",
          "URL",
          "ROS1-NODE",
          "ROS1-TOPIC",
          "ROS1-SERVICE",
          "ROS2-NODE",
          "ROS2-TOPIC",
          "ROS2-SERVICE",
          "ROS2-ACTION",
        ]) &&
      script.prompts.some(
        (one) =>
          one.kind === "input" &&
          one.input === "talker: healthcheck.test" &&
          one.prompt ===
            "A port that answers: a number for this machine, or `HOST:PORT`.",
      ) &&
      mac
        .getText()
        .includes(
          'ros2 run demo_nodes_cpp talker"\nhealthcheck.test = ["PORT", 8765]\n\n[services.environment]',
        ) &&
      script.prompts.some(
        (one) =>
          one.kind === "info" &&
          one.message ===
            'talker: healthcheck.test = ["PORT", 8765]. rbm apply brings it to the unit, and waits for the service to be healthy.',
      ),
    show([commandsList?.items, mac.getText().split("\n").slice(4, 10)]),
  );
  // Leaving the box of what the command takes writes nothing more.
  script.picks.push(pickHealth);
  script.picks.push((list) =>
    list.find((one) => one.label === "$(heart) test"),
  );
  script.picks.push((list) => list.find((one) => one.label === "LOG"));
  script.inputs.push(undefined);
  const asItWas = mac.getText();
  await editMac();
  check(
    "leaving the box of the command writes nothing",
    mac.getText() === asItWas,
  );
  script.picks.push(pickHealth);
  script.picks.push((list) =>
    list.find((one) => one.label === "$(heart) interval"),
  );
  script.inputs.push("30s");
  await editMac();
  check(
    "a duration of the check goes under the line of its test, in quotes",
    mac
      .getText()
      .includes(
        'healthcheck.test = ["PORT", 8765]\nhealthcheck.interval = "30s"\n',
      ),
    show(mac.getText().split("\n").slice(4, 10)),
  );
  // What is refused as rbm refuses it, before it is written.
  let thrown = null;
  script.picks.push(pickHealth);
  script.picks.push((list) =>
    list.find((one) => one.label === "$(heart) interval"),
  );
  script.inputs.push((options) => {
    thrown = options.validateInput("x") ?? null;
    return undefined;
  });
  await editMac();
  check(
    "a duration that is none is refused in the box, in the words of the file's diagnostics",
    thrown === "A duration, as `30s`, `5m`, `1m30s` or `2h`" &&
      mac.getText().includes('healthcheck.interval = "30s"'),
    show(thrown),
  );
  check(
    "what was written is refused by nothing",
    messagesOf(mac).length === 0,
    show(messagesOf(mac)),
  );
  // The two files outside the family are closed, so the family is the workspace's alone again.
  closeTextDocument(mac);
  closeTextDocument(unit);
  await window.showTextDocument(doc);

  // More: the settings of the service from a list, each with what it has.
  const edit = () =>
    commands.get("rbm.service.edit")(
      doc.uri.toString(),
      more.command.arguments[1],
    );
  script.prompts.length = 0;
  script.picks.push((list) =>
    list.find((one) => one.label === "$(terminal) command"),
  );
  script.inputs.push("ros2 launch demo_nodes_cpp talker.launch.py");
  await edit();
  const listed = script.prompts.find(
    (one) => one.pick === "Edit Service: talker",
  );
  check(
    "the list has every setting of the service, under the heading of its group",
    show(listed?.items) ===
      show([
        "The service",
        "$(terminal) command",
        "$(note) description",
        "$(tag) name",
        "How it starts and stops",
        "$(play) start",
        "$(debug-stop) stop",
        "$(rocket) enable",
        "$(link) requires",
        "$(sync) restart",
        "$(watch) restart_sec",
        "Where it runs",
        "$(account) user",
        "$(organization) group",
        "$(home) home",
        "$(file-code) source_scripts",
        "$(server-environment) environment",
        "What makes it healthy",
        "$(heart) healthcheck",
      ]) &&
      listed?.descriptions[listed.items.indexOf("$(heart) healthcheck")] ===
        "not set",
    show([listed?.items, listed?.descriptions]),
  );
  check(
    "a typed command is written where the command is written",
    doc
      .getText()
      .includes('command = "ros2 launch demo_nodes_cpp talker.launch.py"') &&
      !doc.getText().includes("ros2 run demo_nodes_cpp talker"),
    doc
      .getText()
      .split("\n")
      .find((l) => l.startsWith("command")),
  );
  script.prompts.length = 0;
  script.picks.push((list) =>
    list.find((one) => one.label === "$(play) start"),
  );
  script.picks.push((list) => list.find((one) => one.label === "manual"));
  await edit();
  const picked = script.prompts.find((one) => one.pick === "talker: start");
  const told = script.prompts.find((one) => one.kind === "info");
  check(
    "start is picked from the two it takes, and written where the service is",
    show(picked?.items) === show(["auto", "manual"]) &&
      doc
        .getText()
        .includes(
          'RCUTILS_COLORIZED_OUTPUT = "0", ROS_DOMAIN_ID = 7, A_B = "x" }\nstart = "manual"\n',
        ) &&
      told?.message ===
        'talker: start = "manual". rbm apply brings it to the unit.' &&
      show(told?.words) === show(["Apply"]),
    show([picked?.items, told, doc.getText().split("\n").slice(12, 16)]),
  );
  script.prompts.length = 0;
  script.picks.push((list) =>
    list.find((one) => one.label === "$(play) start"),
  );
  script.picks.push((list) =>
    list.find((one) => one.label.includes("Take it out")),
  );
  await edit();
  const again = script.prompts.find((one) => one.pick === "talker: start");
  check(
    "a setting the service says itself may be taken out, and its line goes with it",
    show(again?.items) ===
      show(["auto", "manual", "$(close) Take it out of this service"]) &&
      !/\nstart = /.test(doc.getText()) &&
      script.prompts.some(
        (one) =>
          one.kind === "info" &&
          one.message ===
            "talker: start taken out. rbm apply brings it to the unit.",
      ),
    show([again?.items, doc.getText().split("\n").slice(12, 16)]),
  );
  script.prompts.length = 0;
  script.picks.push((list) =>
    list.find((one) => one.label === "$(rocket) enable"),
  );
  script.picks.push((list) => list.find((one) => one.label === "false"));
  script.buttons.push((words) => words[0]);
  workspace.getConfiguration("rbm.password").update("cacheMinutes", 60);
  count = calls().length;
  await edit();
  made = calls().slice(count);
  check(
    "enable is picked the same way; Apply, offered after a change, runs rbm apply where the file is",
    doc.getText().includes("\nenable = false\n") &&
      made.some((c) => c[1] === "apply" && c[0] === `${ROOT}/ws`),
    show([
      made.map((c) => c.slice(0, 2)),
      doc.getText().split("\n").slice(12, 17),
    ]),
  );
  script.prompts.length = 0;
  script.picks.push((list) =>
    list.find((one) => one.label === "$(server-environment) environment"),
  );
  script.inputs.push("NEW_VAR", "1");
  await edit();
  check(
    "the environment row asks for a variable, as the button did, into the service's table",
    doc.getText().includes('A_B = "x", NEW_VAR = 1 }') &&
      script.prompts.some((one) => one.input === "Add Environment Variable"),
    doc
      .getText()
      .split("\n")
      .find((l) => l.includes("NEW_VAR")),
  );
  // From the palette, no service named: the one at the cursor.
  script.prompts.length = 0;
  script.picks.push(() => undefined);
  const asWas = doc.getText();
  await edit();
  check("leaving the list writes nothing", doc.getText() === asWas);
  await window.showTextDocument(doc, {
    selection: new Range(talkerAt, 2, talkerAt, 2),
  });
  script.picks.push((list) =>
    list.find((one) => one.label === "$(note) description"),
  );
  script.inputs.push("Talks");
  await commands.get("rbm.service.edit")(doc.uri.toString());
  check(
    "the service at the cursor is the one edited",
    doc.getText().includes('enable = false\ndescription = "Talks"'),
    doc.getText().split("\n").slice(12, 17).join(" | "),
  );
  // Add Service: the wizard on the listing.
  script.picks.push(
    (list) => list[0],
    (list) => [list[0]],
    (list) => list[0],
  );
  script.inputs.push("/dev/ttyUSB1", "referee", "Referees");
  count = calls().length;
  await commands.get("rbm.add")(doc.uri.toString());
  made = calls().slice(count);
  check(
    "the wizard lists the packages, then writes with everything given and --yes",
    made.some((c) => c[1] === "add --list") &&
      made.some(
        (c) =>
          c[1] ===
          "add referee --launch referee_launch.py --argument serial_port:=/dev/ttyUSB1 --name referee --description Referees --yes",
      ),
    show(made.map((c) => c[1])),
  );
  const asked_ = script.prompts
    .slice(-6)
    .flatMap((one) =>
      [one.pick, one.placeHolder, one.input, one.prompt].filter(
        (word) => typeof word === "string",
      ),
    );
  check(
    "it asks the way, the questions or the defaults, the argument, the name and the description",
    asked_.some((t) => t.includes("Tick how to run")) &&
      asked_.some((t) => t.includes("Answer its questions")) &&
      asked_.some((t) => t.includes("serial_port")) &&
      asked_.some((t) => t.includes("Add a Service: referee_launch.py")),
    show(asked_),
  );
  // A workspace that is not built: a build is offered, and the packages are looked for again.
  process.env.RBM_FAKE_BUILT = "0";
  script.buttons.push((words) => {
    delete process.env.RBM_FAKE_BUILT;
    return words[0];
  });
  script.picks.push(
    (list) => list[0],
    (list) => [list[0]],
    (list) => list[0],
  );
  script.inputs.push("/dev/ttyUSB2", "referee_two", "Referees twice");
  count = calls().length;
  await commands.get("rbm.add")(doc.uri.toString());
  made = calls().slice(count);
  check(
    "in a workspace that is not built the wizard offers a build, runs it without root, and goes on with what was built",
    script.prompts.some(
      (one) =>
        one.kind === "warning" &&
        one.message ===
          `${ROOT}/ws is not built: its packages are found in what a build installs. Build it now?` &&
        show(one.words) === show(["Build"]),
    ) &&
      made.some(
        (c) => c[1] === "build" && c[2] === "" && c[0] === `${ROOT}/ws`,
      ) &&
      made.filter((c) => c[1] === "add --list").length === 2 &&
      made.some(
        (c) =>
          c[1] ===
          "add referee --launch referee_launch.py --argument serial_port:=/dev/ttyUSB2 --name referee_two --description Referees twice --yes",
      ),
    show([
      made.map((c) => c.slice(0, 3)),
      script.prompts.filter((one) => one.kind === "warning").slice(-1),
    ]),
  );
  // A way that runs a node: one of the parameter files of its package may be chosen.
  script.picks.push(
    (list) => list[0],
    (list) => list.filter((one) => one.label.includes("Run ")),
    (list) => list.find((one) => one.label.includes("referee_slow")),
  );
  script.inputs.push("referee_node", "Referees slowly");
  count = calls().length;
  await commands.get("rbm.add")(doc.uri.toString());
  made = calls().slice(count);
  const params = script.prompts.find(
    (one) => one.placeHolder === "A parameter file for the node?",
  );
  check(
    "a way that runs a node asks which parameter file of its package it reads, and gives it to rbm",
    made.some(
      (c) =>
        c[1] ===
        "add referee --run referee_node --params-file config/referee_slow.yaml --name referee_node --description Referees slowly --yes",
    ) &&
      show(params?.items) ===
        show([
          "$(circle-outline) No parameter file",
          "$(file-code) config/referee.yaml",
          "$(file-code) config/referee_slow.yaml",
        ]),
    show([made.map((c) => c[1]), params]),
  );

  // The status bar and the reads of the status.
  await commands.get("rbm.refresh")();
  const statusReads = calls().filter((c) => c[1].startsWith("status --json"));
  check(
    "status is read where the folders of the window are",
    statusReads.some((c) => c[0] === `${ROOT}/ws`) &&
      statusReads.every((c) => c[2] === ""),
    show(statusReads.map((c) => c[0])),
  );
  const bar = bars[0];
  check(
    "the status bar counts what runs, and opens the view when picked",
    bar?.text === "$(rocket) RBM 1/1" &&
      bar.command === "rbm.services.focus" &&
      bar.shown,
    `${bar?.text} ${bar?.command}`,
  );

  // rbm doctor: the checks from a list, with what to do about the one picked.
  script.picks.push((list) =>
    list.find((one) => one.label === "$(error) talker.service"),
  );
  script.buttons.push((words) => words[0]);
  count = calls().length;
  await commands.get("rbm.doctor")(ws.toString());
  made = calls().slice(count);
  const doctorList = script.prompts.find(
    (one) => one.pick === "rbm doctor: 3 ok, 1 warnings, 1 errors",
  );
  check(
    "rbm doctor lists the checks with how each came out; what its help says to run is offered, and runs",
    made.some(
      (c) => c[1] === "doctor --json" && c[0] === `${ROOT}/ws` && c[2] === "",
    ) &&
      made.some((c) => c[1] === "apply") &&
      doctorList?.placeHolder === "The machine and the file, checked" &&
      show(doctorList?.items) ===
        show([
          "$(pass) manager",
          "$(pass) ros",
          "$(warning) commands",
          "$(error) talker.service",
          "$(pass) variables",
        ]) &&
      show(doctorList?.descriptions) ===
        show([
          "systemd 255 is running",
          "ROS 2 Jazzy at /opt/ros/jazzy",
          "1 command of the services is not on this machine",
          "talker.service is not installed: its unit file is missing",
          "no variable of the services is unset",
        ]) &&
      script.prompts.some(
        (one) =>
          one.kind === "info" &&
          one.message ===
            "talker.service: talker.service is not installed: its unit file is missing. Run `rbm apply`" &&
          show(one.words) === show(["Apply", "Show Output"]),
      ),
    show([
      made.map((c) => c.slice(0, 3)),
      doctorList,
      script.prompts.slice(-2),
    ]),
  );
  script.picks.push((list) =>
    list.find((one) => one.label === "$(warning) commands"),
  );
  script.buttons.push(() => undefined);
  await commands.get("rbm.doctor")(ws.toString());
  check(
    "a check with nothing to run from here offers the Output alone",
    script.prompts.at(-1).message ===
      "commands: 1 command of the services is not on this machine. Build the workspace for a package of its own, or source the ROS that has the rest" &&
      show(script.prompts.at(-1).words) === show(["Show Output"]),
    show(script.prompts.at(-1)),
  );
  process.env.RBM_FAKE_FAIL = "doctor";
  script.buttons.push(() => undefined);
  await commands.get("rbm.doctor")(ws.toString());
  delete process.env.RBM_FAKE_FAIL;
  check(
    "a doctor that did not run is said as rbm said it",
    script.prompts.at(-1).message ===
      "rbm doctor did not do: error: doctor is refused by the fake" &&
      show(script.prompts.at(-1).words) === show(["Show Output"]),
    show(script.prompts.at(-1)),
  );

  // The defaults of colcon build, one option at a time: read first, then written where colcon reads them.
  script.picks.push((list) =>
    list.find((one) => one.label === "$(layers) --parallel-workers"),
  );
  script.inputs.push("8");
  count = calls().length;
  await commands.get("rbm.set.colcon")();
  made = calls().slice(count);
  const option = script.prompts.find(
    (one) => one.placeHolder === "Which default of colcon build?",
  );
  const workers = script.prompts.find(
    (one) => one.input === "rbm set colcon: --parallel-workers",
  );
  check(
    "rbm set colcon offers its options, those set by --option included, reads what the defaults say now, and writes what is typed, without root",
    option?.pick === "rbm set colcon" &&
      show(option?.items) ===
        show([
          "$(link) --symlink-install",
          "$(split-horizontal) --merge-install",
          "$(debug-continue) --continue-on-error",
          "$(run-all) --executor",
          "$(layers) --parallel-workers",
          "$(output) --event-handlers",
          "$(tools) --cmake-args",
          "$(target) --cmake-target",
          "$(tools) --option cmake-clean-cache",
          "$(add) --option NAME VALUE",
        ]) &&
      option?.descriptions?.[8] === "on" &&
      made.some((c) => c[1] === "set colcon" && c[0] === homedir()) &&
      made.some(
        (c) =>
          c[1] === "set colcon --parallel-workers 8" &&
          c[0] === homedir() &&
          c[2] === "",
      ) &&
      workers?.value === "4" &&
      workers?.prompt ===
        "The most packages built at once, 0 for no limit; empty takes the option out of the defaults" &&
      script.progress.at(-1) === "rbm set colcon --parallel-workers 8" &&
      script.prompts.at(-1).kind === "info" &&
      script.prompts.at(-1).message ===
        "Wrote --parallel-workers 8 into the defaults of colcon build",
    show([
      option?.items,
      option?.descriptions,
      workers,
      made.map((c) => c.slice(0, 3)),
      script.prompts.at(-1),
    ]),
  );
  script.picks.push((list) =>
    list.find((one) => one.label === "$(link) --symlink-install"),
  );
  script.picks.push((list) => list.find((one) => one.label === "off"));
  await commands.get("rbm.set.colcon")();
  const onOff = script.prompts
    .filter((one) => one.placeHolder === "On or off?")
    .at(-1);
  check(
    "a switch is picked on or off, with what it is now marked; off takes it out of the defaults",
    show(onOff?.items) === show(["on", "off"]) &&
      show(onOff?.descriptions) ===
        show([
          "write the option into the defaults, as it is",
          "take the option out of them",
        ]) &&
      calls().some((c) => c[1] === "set colcon --symlink-install off") &&
      script.prompts.at(-1).message ===
        "Took --symlink-install out of the defaults of colcon build",
    show([onOff, script.prompts.at(-1)]),
  );
  script.picks.push((list) =>
    list.find((one) => one.label === "$(run-all) --executor"),
  );
  script.picks.push((list) => list.find((one) => one.label === "sequential"));
  await commands.get("rbm.set.colcon")();
  const executor = script.prompts.find(
    (one) => one.placeHolder === "How does colcon build?",
  );
  check(
    "the executor is picked from the words it takes, with off; off is marked as it is where nothing is set",
    show(executor?.items) === show(["parallel", "sequential", "off"]) &&
      show(executor?.descriptions) ===
        show([
          "the default of colcon: every package that can be built at once",
          "one package at a time",
          "take the option out of them, as it is",
        ]) &&
      calls().some((c) => c[1] === "set colcon --executor sequential") &&
      script.prompts.at(-1).message ===
        "Wrote --executor sequential into the defaults of colcon build",
    show([executor, script.prompts.at(-1)]),
  );
  script.picks.push((list) =>
    list.find((one) => one.label === "$(output) --event-handlers"),
  );
  script.inputs.push("console_direct+ console_stdout-");
  await commands.get("rbm.set.colcon")();
  const handlers = script.prompts.find(
    (one) => one.input === "rbm set colcon: --event-handlers",
  );
  script.picks.push((list) =>
    list.find((one) => one.label === "$(tools) --cmake-args"),
  );
  script.inputs.push("-DA=1 -DB=2");
  await commands.get("rbm.set.colcon")();
  check(
    "the event handlers go one a word to rbm, from what is set; a line of arguments goes as one word, quoted in the notification",
    handlers?.value === "console_direct+ console_cohesion-" &&
      calls().some(
        (c) =>
          c[1] ===
          "set colcon --event-handlers console_direct+ console_stdout-",
      ) &&
      calls().some((c) => c[1] === "set colcon --cmake-args -DA=1 -DB=2") &&
      script.progress.slice(-2).join(" | ") ===
        "rbm set colcon --event-handlers console_direct+ console_stdout- | rbm set colcon --cmake-args '-DA=1 -DB=2'",
    show([
      handlers,
      calls()
        .slice(-4)
        .map((c) => c.slice(0, 3)),
      script.progress.slice(-2),
    ]),
  );
  // Another option: one that is set is picked by its name; a new one is named first.
  script.picks.push((list) =>
    list.find((one) => one.label === "$(tools) --option cmake-clean-cache"),
  );
  script.inputs.push("");
  await commands.get("rbm.set.colcon")();
  const known = script.prompts.find(
    (one) => one.input === "rbm set colcon: --option cmake-clean-cache",
  );
  const took = script.prompts.at(-1)?.message;
  script.picks.push((list) =>
    list.find((one) => one.label === "$(add) --option NAME VALUE"),
  );
  script.inputs.push("packages-select", "a b");
  await commands.get("rbm.set.colcon")();
  const named = script.prompts.filter(
    (one) => one.input === "rbm set colcon: --option",
  );
  check(
    "another option of colcon goes in by its name and its value; one that is set is changed without naming it again, and nothing typed takes it out",
    known?.value === "on" &&
      took ===
        "Took --option cmake-clean-cache out of the defaults of colcon build" &&
      show(named.map((one) => one.prompt)) ===
        show([
          "The name the option has in the file of defaults, without dashes",
          "The value, in the shape colcon reads for it; empty takes the option out of the defaults",
        ]) &&
      show(named.map((one) => one.value)) === show(["", ""]) &&
      calls().some((c) => c[1] === "set colcon --option packages-select a b") &&
      script.prompts.at(-1).message ===
        "Wrote --option packages-select a b into the defaults of colcon build",
    show([
      known,
      named,
      calls()
        .slice(-3)
        .map((c) => c.slice(0, 3)),
      script.prompts.slice(-2),
    ]),
  );
  // A shell pointed at the file of the machine: only --global writes it, offered as that and run with root.
  process.env.RBM_FAKE_MACHINE = "1";
  script.picks.push((list) =>
    list.find((one) => one.label === "$(link) --symlink-install"),
  );
  script.picks.push((list) => list.find((one) => one.label === "on"));
  script.buttons.push((words) => words[0]);
  count = calls().length;
  await commands.get("rbm.set.colcon")();
  delete process.env.RBM_FAKE_MACHINE;
  made = calls().slice(count);
  check(
    "where this shell reads the defaults of the machine, writing is offered for the whole machine and runs with root",
    script.prompts.some(
      (one) =>
        one.kind === "warning" &&
        one.message ===
          "rbm set colcon did not do: error: this shell reads the defaults of the machine from /etc/colcon/defaults.yaml" &&
        show(one.words) === show(["For the whole machine"]),
    ) &&
      made.some(
        (c) => c[1] === "set colcon --symlink-install on" && c[2] === "",
      ) &&
      made.some(
        (c) =>
          c[1] === "set colcon --global --symlink-install on" &&
          c[2].includes("askpass"),
      ) &&
      script.prompts.at(-1).message ===
        "Wrote --symlink-install into the defaults of colcon build of the whole machine",
    show([made.map((c) => c.slice(0, 3)), script.prompts.slice(-2)]),
  );

  // The configuration of catkin build of one workspace: said first where catkin has not initialized it yet.
  fs.rmSync(`${ROOT}/legacy`, { recursive: true, force: true });
  fs.mkdirSync(`${ROOT}/legacy`);
  fs.writeFileSync(
    `${ROOT}/legacy/rbm.toml`,
    '[[services]]\nname = "legacy"\ncommand = "rosrun legacy legacy"\n',
  );
  const legacy = Uri.file(`${ROOT}/legacy`);
  script.buttons.push(() => undefined);
  count = calls().length;
  await commands.get("rbm.set.catkin")(legacy.toString());
  made = calls().slice(count);
  check(
    "where catkin has not initialized the workspace, rbm set catkin says what writing its configuration does, and stops unless told to go on",
    script.prompts.at(-1).kind === "warning" &&
      script.prompts.at(-1).message ===
        "legacy is not a catkin workspace yet: writing its configuration makes catkin initialize it, and from then on rbm builds it with catkin, not with colcon. Continue?" &&
      show(script.prompts.at(-1).words) === show(["Continue"]) &&
      made.length === 0,
    show([script.prompts.at(-1), made.map((c) => c.slice(0, 3))]),
  );
  script.buttons.push((words) => words[0]);
  script.picks.push((list) =>
    list.find((one) => one.label === "$(layers) --jobs"),
  );
  script.inputs.push("4");
  count = calls().length;
  await commands.get("rbm.set.catkin")(legacy.toString());
  made = calls().slice(count);
  const catkinList = script.prompts.find(
    (one) => one.placeHolder === "Which setting of catkin build?",
  );
  const jobs = script.prompts.find(
    (one) => one.input === "rbm set catkin: --jobs",
  );
  check(
    "gone on with, the settings of the workspace are offered, its configuration read first, and what is typed written in the workspace",
    catkinList?.pick === "rbm set catkin" &&
      show(catkinList?.items) ===
        show([
          "$(package) --install",
          "$(split-horizontal) --isolate-install",
          "$(layers) --jobs",
          "$(checklist) --buildlist",
          "$(exclude) --skiplist",
          "$(tools) --cmake-args",
          "$(tools) --make-args",
          "$(wrench) --catkin-make-args",
          "$(add) --option KEY VALUE",
        ]) &&
      made.some((c) => c[1] === "set catkin" && c[0] === `${ROOT}/legacy`) &&
      made.some(
        (c) =>
          c[1] === "set catkin --jobs 4" &&
          c[0] === `${ROOT}/legacy` &&
          c[2] === "",
      ) &&
      jobs?.value === "" &&
      script.prompts.at(-1).message ===
        "Wrote --jobs 4 into the configuration of catkin build",
    show([
      catkinList,
      jobs,
      made.map((c) => c.slice(0, 3)),
      script.prompts.at(-1),
    ]),
  );
  // Once catkin keeps the workspace, nothing is asked before the list, and what is set starts the questions.
  fs.mkdirSync(`${ROOT}/legacy/.catkin_tools`);
  script.picks.push((list) =>
    list.find((one) => one.label === "$(tools) --cmake-args"),
  );
  script.inputs.push("");
  await commands.get("rbm.set.catkin")(legacy.toString());
  const cmake = script.prompts.find(
    (one) => one.input === "rbm set catkin: --cmake-args",
  );
  script.picks.push((list) =>
    list.find((one) => one.label === "$(package) --install"),
  );
  script.picks.push((list) => list.find((one) => one.label === "off"));
  await commands.get("rbm.set.catkin")(legacy.toString());
  const install = script.prompts
    .slice(-4)
    .find((one) => one.placeHolder === "On or off?");
  check(
    "a workspace catkin keeps is asked nothing before its settings; what is set starts the questions, and off is what catkin starts with",
    cmake?.value === "-DCMAKE_BUILD_TYPE=Release" &&
      // The first command left an input and its info; the second two picks and its info.
      script.prompts.at(-4).message ===
        "Set --cmake-args back to what catkin starts with" &&
      show(install?.descriptions) ===
        show([
          "write the setting into the configuration of catkin, as it is",
          "back to what catkin starts with",
        ]) &&
      calls().some((c) => c[1] === "set catkin --cmake-args off") &&
      calls().some((c) => c[1] === "set catkin --install off") &&
      script.prompts.at(-1).message ===
        "Set --install back to what catkin starts with",
    show([cmake, install, script.prompts.slice(-5)]),
  );
  script.picks.push((list) =>
    list.find((one) => one.label === "$(checklist) --buildlist"),
  );
  script.inputs.push("demo other");
  script.picks.push((list) =>
    list.find((one) => one.label === "$(add) --option KEY VALUE"),
  );
  script.inputs.push("devel_layout", "merged");
  count = calls().length;
  await commands.get("rbm.set.catkin")(legacy.toString());
  await commands.get("rbm.set.catkin")(legacy.toString());
  made = calls().slice(count);
  check(
    "the packages of a list go one a word to rbm, and any other key of the configuration by its name",
    made.some((c) => c[1] === "set catkin --buildlist demo other") &&
      made.some((c) => c[1] === "set catkin --option devel_layout merged") &&
      script.prompts.at(-1).message ===
        "Wrote --option devel_layout merged into the configuration of catkin build",
    show([made.map((c) => c.slice(0, 3)), script.prompts.slice(-3)]),
  );
  // Without a place, the workspace is picked, as everywhere else.
  const editing = active.editor;
  active.editor = undefined;
  script.picks.push((list) => list.find((one) => one.label === "ws"));
  script.buttons.push(() => undefined);
  count = calls().length;
  await commands.get("rbm.set.catkin")();
  active.editor = editing;
  made = calls().slice(count);
  check(
    "rbm set catkin without a place asks which workspace, then says what it will do there",
    script.prompts.at(-2).pick === "RBM: workspace" &&
      script.prompts.at(-1).kind === "warning" &&
      script.prompts
        .at(-1)
        .message.startsWith("ws is not a catkin workspace yet:") &&
      made.length === 0,
    show([script.prompts.slice(-2), made.map((c) => c.slice(0, 3))]),
  );
  // The build of a workspace is rbm build, which takes the tool from the workspace itself.
  count = calls().length;
  await commands.get("rbm.services.build")(legacy.toString());
  made = calls().slice(count);
  check(
    "a workspace catkin keeps is built with the same rbm build",
    made.some((c) => c[1] === "build" && c[0] === `${ROOT}/legacy`) &&
      script.progress.at(-1) === "rbm build in legacy" &&
      script.prompts.at(-1).message === "Built the workspace",
    show([made.map((c) => c.slice(0, 3)), script.progress.slice(-1)]),
  );
  fs.rmSync(`${ROOT}/legacy`, { recursive: true, force: true });

  // systemd on in WSL, and the CLI upgraded: asked first, then run with root.
  script.buttons.push(() => undefined);
  count = calls().length;
  await commands.get("rbm.set.wsl")();
  check(
    "rbm set wsl asks before it writes, and nothing runs when it is not said",
    calls().length === count &&
      script.prompts.at(-1).message ===
        "Turn systemd on in WSL? It is written into /etc/wsl.conf, and WSL is restarted for it." &&
      show(script.prompts.at(-1).words) === show(["Turn On"]),
    show(script.prompts.at(-1)),
  );
  script.buttons.push((words) => words[0]);
  count = calls().length;
  await commands.get("rbm.set.wsl")();
  made = calls().slice(count);
  check(
    "said, rbm set wsl runs with the password, and what is left to do is said",
    made.some(
      (c) =>
        c[1] === "set wsl" && c[2] === "askpass password" && c[0] === homedir(),
    ) &&
      script.prompts.at(-1).message ===
        "systemd is on in WSL: restart WSL for it",
    show([made.map((c) => c.slice(0, 3)), script.prompts.at(-1)]),
  );
  script.buttons.push(() => undefined);
  count = calls().length;
  await commands.get("rbm.upgrade")();
  check(
    "rbm upgrade asks before it changes the machine",
    calls().length === count &&
      script.prompts.at(-1).message ===
        "Upgrade the rbm on this machine to its latest release?" &&
      show(script.prompts.at(-1).words) === show(["Upgrade"]),
    show(script.prompts.at(-1)),
  );
  const versions = calls().filter((c) => c[1] === "--version").length;
  script.buttons.push((words) => words[0]);
  count = calls().length;
  await commands.get("rbm.upgrade")();
  made = calls().slice(count);
  check(
    "said, rbm upgrade runs with the password, the version is looked for again, and it is said",
    made.some((c) => c[1] === "upgrade" && c[2] === "askpass password") &&
      made.filter((c) => c[1] === "--version").length === 1 &&
      calls().filter((c) => c[1] === "--version").length === versions + 1 &&
      script.prompts.at(-1).message === "Upgraded rbm",
    show([made.map((c) => c.slice(0, 3)), script.prompts.at(-1)]),
  );

  // A newer release: asked of rbm by a dry run of the upgrade, offered once and put off for a day. rbm under another path has it looked for again.
  const dryRuns = () =>
    calls().filter((c) => c[1] === "upgrade --dry-run").length;
  const offers = () =>
    script.prompts.filter((one) =>
      one.message?.includes("is the latest release."),
    );
  const logged = (words) =>
    channels.RBM.lines.some((one) => one.includes(words));
  script.inputs.length = 0;
  process.env.RBM_FAKE_LATEST = "0.1.3";
  script.buttons.push(() => undefined);
  let dry = dryRuns();
  workspace
    .getConfiguration("rbm")
    .update("binaryPath", `${ROOT}/bin/rbm-again`);
  check(
    "where a release is newer than the rbm of this machine, the upgrade is offered",
    (await until(() => offers().length === 1)) &&
      offers()[0].kind === "info" &&
      offers()[0].message ===
        "rbm 0.1.2 is installed on this machine; 0.1.3 is the latest release." &&
      show(offers()[0].words) === show(["Upgrade", "Later"]) &&
      dryRuns() === dry + 1 &&
      memory.data["upgrade.putOff"]?.release === "0.1.3",
    show([offers(), memory.data, calls().filter((c) => c[1] === "upgrade")]),
  );
  dry = dryRuns();
  workspace.getConfiguration("rbm").update("binaryPath", `${ROOT}/bin/rbm`);
  check(
    "put off, the release is not offered again the same day",
    (await until(() => dryRuns() === dry + 1)) &&
      (await until(() => logged("was put off"))) &&
      offers().length === 1,
    show([
      offers().length,
      channels.RBM.lines.filter((one) => one.includes("put off")),
    ]),
  );
  // A day has passed; the password is typed again, whatever is still kept.
  memory.data["upgrade.putOff"].at -= 2 * 24 * 60 * 60_000;
  script.inputs.push("right");
  script.buttons.push((words) => words[0]);
  dry = dryRuns();
  count = calls().length;
  workspace
    .getConfiguration("rbm")
    .update("binaryPath", `${ROOT}/bin/rbm-again`);
  check(
    "a day later it is offered again, and Upgrade runs rbm upgrade as from the palette",
    (await until(() => dryRuns() === dry + 1)) &&
      (await until(() => script.prompts.at(-1)?.message === "Upgraded rbm")) &&
      offers().length === 2 &&
      calls()
        .slice(count)
        .some((c) => c[1] === "upgrade" && c[2] === "askpass password") &&
      !("upgrade.putOff" in memory.data),
    show([
      offers().length,
      calls()
        .slice(count)
        .map((c) => c.slice(0, 3)),
      script.prompts.slice(-2),
      memory.data,
    ]),
  );
  script.inputs.length = 0;
  // A rbm that did not come from the installer cannot tell: nothing is offered, and the log says why.
  process.env.RBM_FAKE_LATEST = "package";
  dry = dryRuns();
  workspace.getConfiguration("rbm").update("binaryPath", `${ROOT}/bin/rbm`);
  check(
    "a rbm that did not come from the installer is offered nothing, and the log says why",
    (await until(() => dryRuns() === dry + 1)) &&
      (await until(() => logged("did not tell"))) &&
      offers().length === 2 &&
      channels.RBM.lines.some((one) =>
        one.includes("is not where the installer"),
      ),
    show(channels.RBM.lines.filter((one) => one.includes("dry-run"))),
  );
  // Switched off: rbm is not asked.
  workspace.getConfiguration("rbm.upgrade").update("check", false);
  dry = dryRuns();
  count = calls().length;
  workspace
    .getConfiguration("rbm")
    .update("binaryPath", `${ROOT}/bin/rbm-again`);
  await until(() =>
    calls()
      .slice(count)
      .some((c) => c[1] === "--version"),
  );
  await sleep(300);
  check(
    "with the check switched off, rbm is not asked",
    dryRuns() === dry && offers().length === 2,
    show(
      calls()
        .slice(count)
        .filter((c) => c[1].startsWith("upgrade")),
    ),
  );
  workspace.getConfiguration("rbm.upgrade").update("check", true);
  delete process.env.RBM_FAKE_LATEST;
  workspace.getConfiguration("rbm").update("binaryPath", `${ROOT}/bin/rbm`);
  await until(() => context["rbm.installed"] === true);

  // An old rbm: no --json.
  workspace.getConfiguration("rbm").update("binaryPath", `${ROOT}/bin/rbm-old`);
  check(
    "the old rbm is found",
    await until(
      () =>
        context["rbm.installed"] === true &&
        calls().filter((c) => c[1] === "--version").length >= 2,
    ),
  );
  await until(
    () => tree.getChildren().some((one) => one.kind === "notice"),
    8000,
  );
  items = tree.getChildren();
  const notice = tree.getTreeItem(items[0]);
  check(
    "an rbm without --json is said by a row at the top that points at the installer",
    items[0]?.kind === "notice" &&
      notice.command.command === "rbm.install" &&
      notice.tooltip.includes("older") &&
      items[1]?.kind === "workspace",
    show(items.map((one) => one.kind)),
  );
  count = calls().length;
  const had = JSON.parse(JSON.stringify(lines()));
  await commands.get("rbm.service.start")(ws.toString(), "talker");
  const talker = lines().find(([name]) => name === "RBM: talker");
  check(
    "status is not read from an rbm without --json, and a command still runs",
    talker[2].length ===
      had.find(([name]) => name === "RBM: talker")[2].length + 1 &&
      talker[2].at(-1) === `${ROOT}/bin/rbm-old start talker` &&
      !calls()
        .slice(count)
        .some((c) => c[1] === "status --json"),
    show([talker[2], calls().slice(count)]),
  );
  check(
    "the status bar says so and points at the installer",
    bar?.text === "$(warning) RBM" && bar.command === "rbm.install",
    `${bar?.text} ${bar?.command}`,
  );
  const lensesOld = vscode.providers.lenses.provider.provideCodeLenses(doc);
  check(
    "no buttons above the file but the installer's",
    show(lensesOld.map((one) => one.command.title)) ===
      show(["$(cloud-download) Install rbm"]),
    show(lensesOld.map((one) => one.command.title)),
  );
  count = calls().length;
  await commands.get("rbm.add")(doc.uri.toString());
  check(
    "the wizard says what the old rbm lacks",
    calls()
      .slice(count)
      .some((c) => c[1] === "add --list") &&
      script.prompts.at(-1).message.includes("rbm add --list did not do"),
    show(script.prompts.at(-1)),
  );

  // No rbm at all.
  workspace.getConfiguration("rbm").update("binaryPath", `${ROOT}/bin/none`);
  check(
    "without rbm the window knows",
    await until(() => context["rbm.installed"] === false, 8000),
  );
  await until(
    () => tree.getChildren().every((one) => one.kind !== "notice"),
    8000,
  );
  check(
    "the family is still read from the files",
    tree.getChildren().length === 1 &&
      tree.getChildren()[0].kind === "workspace",
    show(tree.getChildren().map((one) => one.kind)),
  );
  check("the status bar hides", bar?.shown === false, show(bar));
  count = calls().length;
  const kept = JSON.parse(JSON.stringify(lines()));
  await commands.get("rbm.service.start")(ws.toString(), "talker");
  check(
    "a command offers the installer and runs nothing",
    calls().length === count &&
      show(lines()) === show(kept) &&
      script.prompts.at(-1).words.includes("Install rbm"),
    show(script.prompts.at(-1)),
  );
  script.buttons.push((words) => words[0]);
  count = calls().length;
  await commands.get("rbm.service.start")(ws.toString(), "talker");
  await sleep(300);
  check(
    "picking Install rbm runs the installer command, which fetches nothing here",
    script.prompts.some(
      (one) =>
        one.kind === "error" && one.message.includes("could not be fetched"),
    ),
    show(script.prompts.slice(-2)),
  );

  // rbm init for a folder without a file, with rbm back.
  workspace.getConfiguration("rbm").update("binaryPath", `${ROOT}/bin/rbm`);
  check(
    "rbm is back",
    await until(() => context["rbm.installed"] === true, 8000),
  );
  harness.folders = [
    { uri: ws, name: "ws", index: 0 },
    { uri: Uri.file(`${ROOT}/ws2`), name: "ws2", index: 1 },
  ];
  await commands.get("rbm.refresh")();
  // What goes into the file is asked: the example of rbm, the two demo nodes of ROS 2, or a short file.
  const KINDS = [
    ["$(note) The example of rbm", "init"],
    ["$(rocket) The two demo nodes of ROS 2", "init --demo"],
    ["$(file) A short file", "init --minimal"],
  ];
  for (const [label, ran] of KINDS) {
    script.picks.push((list) => list.find((one) => one.label === label));
    count = calls().length;
    await commands.get("rbm.init")();
    made = calls()
      .slice(count)
      .filter((c) => c[1].startsWith("init"));
    check(
      `rbm init runs in the folder that has no rbm.toml above it, as picked: ${ran}`,
      made.length === 1 &&
        made[0][1] === ran &&
        made[0][0] === `${ROOT}/ws2` &&
        made[0][2] === "",
      show(made),
    );
  }
  const kindList = script.prompts.find(
    (one) => one.placeHolder === "What goes into the file?",
  );
  check(
    "what goes into the file is picked from three",
    kindList?.pick === "Create rbm.toml" &&
      show(kindList?.items) === show(KINDS.map((one) => one[0])),
    show(kindList),
  );
  script.picks.push(() => undefined);
  count = calls().length;
  await commands.get("rbm.init")();
  check(
    "with no kind picked, nothing is written",
    calls().length === count,
    show(calls().slice(count)),
  );
  check(
    "the one in a workspace already is said, not asked",
    script.prompts.some((one) =>
      one.message?.startsWith(`${ROOT}/ws is in the workspace of`),
    ),
    show(script.prompts.slice(-2)),
  );

  // What the window shows of a family that cannot be read.
  fs.writeFileSync(`${ROOT}/ws/rbm.toml`, "submodules = [");
  await tree.build();
  items = tree.getChildren();
  check(
    "a root the files cannot make a family of is not thrown: the rows say what can be read",
    Array.isArray(items),
    show(items.map((one) => one.kind)),
  );
  fs.writeFileSync(
    `${ROOT}/ws/rbm.toml`,
    'submodules = ["src/a", "../elsewhere"]\n',
  );
  await tree.build();
  items = tree.getChildren();
  check(
    "a registration that is not below is refused by the checker, and the root is said unreadable",
    items.length >= 1 &&
      items[0].kind === "workspace" &&
      tree.getTreeItem(items[0]).description.includes("cannot be read"),
    show(items.map((one) => tree.getTreeItem(one).description)),
  );

  // `scripts/dev.sh` writes the marker after installing a build: the running one takes it.
  const marker = path.join(ROOT, "config", "vscode-rbm", "dev-reload");
  const manifestHash = createHash("sha256")
    .update(fs.readFileSync(`${REPO}/package.json`))
    .digest("hex");
  fs.mkdirSync(path.dirname(marker), { recursive: true });
  fs.writeFileSync(marker, manifestHash);
  check(
    "a marker that names the manifest of this build restarts the extension host",
    (await until(() => workbench.length === 1)) &&
      workbench[0] === "workbench.action.restartExtensionHost",
    workbench.join(" "),
  );
  // Written later than any filesystem keeps its times apart: two seconds is what the extension waits.
  await sleep(2100);
  fs.writeFileSync(marker, "another build");
  check(
    "a marker of another build reloads the window",
    (await until(() => workbench.length === 2)) &&
      workbench[1] === "workbench.action.reloadWindow",
    workbench.join(" "),
  );
  fs.rmSync(marker);

  // The extension goes: what it made of this machine goes.
  for (const one of subscriptions) one.dispose?.();
  check(
    "when the extension goes, the helper goes",
    helpers.every((name) => !fs.existsSync(path.join(tmpdir(), name))),
    show(helpers),
  );
} catch (error) {
  check(
    "the harness ran to its end",
    false,
    String(error.stack).split("\n").slice(0, 8).join("\n"),
  );
}

for (const one of results)
  console.log(
    `${one.ok ? "PASS" : "FAIL"}  ${one.name}${one.ok ? "" : `\n      ${one.detail}`}`,
  );
const failed = results.filter((one) => !one.ok).length;
console.log(`\n${results.length - failed} of ${results.length} checks pass`);
process.exit(failed === 0 ? 0 : 1);
