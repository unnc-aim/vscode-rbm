/**
 * What can be done to one service: started, stopped, restarted, its journal
 * followed in a debug session, enabled on boot or not.
 */

import { type Launch, TYPE } from "../debug/launch.ts";
import { startSession } from "../debug/sessions.ts";
import { report, ready, saved } from "./common.ts";
import type { Targets } from "./common.ts";
import type { Tools } from "./tools.ts";

export class ServiceCommands {
  constructor(
    private readonly tools: Tools,
    private readonly targets: Targets,
  ) {}

  start = (...args: unknown[]): Promise<void> => this.act(args, "start");
  stop = (...args: unknown[]): Promise<void> => this.act(args, "stop");
  restart = (...args: unknown[]): Promise<void> => this.act(args, "restart");

  /** `rbm start`, `stop` or `restart` for a service. */
  private async act(
    args: unknown[],
    action: "start" | "stop" | "restart",
  ): Promise<void> {
    if (!ready(this.tools.binary)) return;
    const item = await this.targets.service(args);
    if (!item) return;
    await saved(item.node.directory);
    const name = item.service.name;
    const outcome = await this.tools.runner.run([action, name], {
      cwd: item.node.directory,
      root: true,
      title: `rbm ${action} ${name}`,
    });
    await report(outcome, `${action} ${name}`, this.tools.log);
  }

  /** The journal of a service in a debug session, which lives until it is stopped; the service is left as it is. */
  logs = async (...args: unknown[]): Promise<void> => {
    if (!ready(this.tools.binary)) return;
    const item = await this.targets.service(args);
    if (!item) return;
    const name = item.service.name;
    const launch: Launch = {
      type: TYPE,
      request: "launch",
      name: `Logs ${name}`,
      service: name,
      action: "logs",
      directory: item.node.directory,
      followLogs: true,
      stopOnDisconnect: false,
      lines: this.tools.lines(),
    };
    await startSession(launch);
  };

  enable = (...args: unknown[]): Promise<void> => this.boot(args, "enable");
  disable = (...args: unknown[]): Promise<void> => this.boot(args, "disable");

  /** `rbm enable` or `disable`: whether the service starts on boot. */
  private async boot(
    args: unknown[],
    action: "enable" | "disable",
  ): Promise<void> {
    if (!ready(this.tools.binary)) return;
    const item = await this.targets.service(args);
    if (!item) return;
    const name = item.service.name;
    const outcome = await this.tools.runner.run([action, name], {
      cwd: item.node.directory,
      root: true,
      title: `rbm ${action} ${name}`,
    });
    await report(outcome, `${action} ${name}`, this.tools.log);
  }
}
