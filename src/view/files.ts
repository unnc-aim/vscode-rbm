/**
 * The file system as the family of a workspace is read through: every call
 * goes by VS Code, so it is the server's files over Remote-SSH.
 */

import * as vscode from "vscode";
import type { FileSystem } from "../rbm/family.ts";

export const files: FileSystem = {
  async kind(path: string): Promise<"file" | "directory" | "none"> {
    try {
      const type = (await vscode.workspace.fs.stat(vscode.Uri.file(path))).type;
      if ((type & vscode.FileType.Directory) !== 0) return "directory";
      return (type & vscode.FileType.File) !== 0 ? "file" : "none";
    } catch {
      return "none";
    }
  },

  async read(path: string): Promise<string> {
    return new TextDecoder().decode(
      await vscode.workspace.fs.readFile(vscode.Uri.file(path)),
    );
  },

  async entries(directory: string): Promise<[string, "file" | "directory"][]> {
    try {
      const entries = await vscode.workspace.fs.readDirectory(
        vscode.Uri.file(directory),
      );
      return entries.map(([name, type]): [string, "file" | "directory"] => [
        name,
        (type & vscode.FileType.Directory) !== 0 ? "directory" : "file",
      ]);
    } catch {
      return [];
    }
  },
};
