/**
 * A debug session of a service: it starts, restarts or stops the service with
 * rbm, and shows the journal of the service in the Debug Console for as long as
 * the session lives. A session of the logs alone shows the journal, and leaves
 * the service as it is.
 */

import {
  DebugSession,
  InitializedEvent,
  OutputEvent,
  TerminatedEvent,
  Thread,
} from "@vscode/debugadapter";
import { DebugProtocol } from "@vscode/debugprotocol";
import * as vscode from "vscode";
import { Runner, ok } from "../cli/run.ts";
import { ALL, type Launch } from "./launch.ts";
import { takenOver } from "./sessions.ts";

/** The one thread a service is shown as. */
const THREAD = 1;

export class Session extends DebugSession {
  private following: vscode.CancellationTokenSource | null = null;
  /** The service was started by this session, and runs with it. */
  private live = false;
  private closed = false;

  constructor(
    private readonly launch: Launch,
    private readonly runner: Runner,
  ) {
    super();
  }

  protected override initializeRequest(
    response: DebugProtocol.InitializeResponse,
  ): void {
    response.body = { supportsConfigurationDoneRequest: true };
    this.sendResponse(response);
  }

  protected override launchRequest(
    response: DebugProtocol.LaunchResponse,
  ): void {
    this.sendResponse(response);
    this.sendEvent(new InitializedEvent());
  }

  protected override configurationDoneRequest(
    response: DebugProtocol.ConfigurationDoneResponse,
  ): void {
    this.sendResponse(response);
    void this.go();
  }

  protected override threadsRequest(
    response: DebugProtocol.ThreadsResponse,
  ): void {
    response.body = {
      threads: [
        new Thread(
          THREAD,
          this.launch.service === ALL ? "every service" : this.launch.service,
        ),
      ],
    };
    this.sendResponse(response);
  }

  protected override stackTraceRequest(
    response: DebugProtocol.StackTraceResponse,
  ): void {
    // There is no stack: the session is the journal of the service.
    response.body = { stackFrames: [], totalFrames: 0 };
    this.sendResponse(response);
  }

  protected override scopesRequest(
    response: DebugProtocol.ScopesResponse,
  ): void {
    response.body = { scopes: [] };
    this.sendResponse(response);
  }

  protected override variablesRequest(
    response: DebugProtocol.VariablesResponse,
  ): void {
    response.body = { variables: [] };
    this.sendResponse(response);
  }

  protected override disconnectRequest(
    response: DebugProtocol.DisconnectResponse,
  ): void {
    this.following?.cancel();
    this.following = null;
    this.sendResponse(response);
    // The Stop button ends the service with the session, unless the launch says to leave it, or a new session takes it over.
    if (
      this.live &&
      this.launch.stopOnDisconnect &&
      !takenOver(this.launch.service)
    ) {
      void this.runner.run(["stop", this.launch.service], {
        cwd: this.launch.directory,
        root: true,
      });
    }
    this.closed = true;
  }

  /** What the session is for: the action, then the journal while the session lives. */
  private async go(): Promise<void> {
    const { service, action, directory } = this.launch;
    // Every service: as the option of each command, and the journal of them all.
    const every = service === ALL;
    if (action !== "logs") {
      this.say(`rbm ${action} ${service}`, "console");
      const outcome = await this.runner.run(
        every ? [action, ALL] : [action, service],
        {
          cwd: directory,
          root: true,
          listen: (line, stream) => this.say(line, stream),
        },
      );
      if (!ok(outcome)) {
        this.say(
          `The session ends: rbm ${action} ${service} did not do.`,
          "console",
        );
        this.end();
        return;
      }
      if (action === "stop" || !this.launch.followLogs) {
        this.end();
        return;
      }
    }
    // A session of the logs alone never touched the service: its Stop button ends the session only.
    this.live = action !== "logs";
    this.say(
      `The journal of ${service}, followed until the session ends.`,
      "console",
    );
    this.following = new vscode.CancellationTokenSource();
    await this.runner.run(
      [
        "logs",
        ...(every ? [] : [service]),
        "--lines",
        String(this.launch.lines),
      ],
      {
        cwd: directory,
        root: true,
        token: this.following.token,
        listen: (line, stream) => this.say(line, stream),
      },
    );
  }

  private say(text: string, stream: "out" | "err" | "console"): void {
    if (this.closed) return;
    this.sendEvent(new OutputEvent(`${text}\n`, stream));
  }

  private end(): void {
    if (this.closed) return;
    this.closed = true;
    this.sendEvent(new TerminatedEvent());
  }
}
