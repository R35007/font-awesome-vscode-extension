import * as vscode from "vscode";

let channel: vscode.LogOutputChannel | undefined;
let problems = 0;

const getChannel = () => (channel ??= vscode.window.createOutputChannel("Font Awesome", { log: true }));

const format = (message: string, error?: unknown) => {
  if (error === undefined) return message;
  return `${message}: ${error instanceof Error ? error.stack ?? error.message : String(error)}`;
};

/**
 * Writes to the "Font Awesome" output channel. Failures are logged here; a message is only shown to the user
 * for something the user started (a command, a button) or after a problem that needs their attention.
 */
export const logger = {
  info: (message: string) => getChannel().info(message),
  warn: (message: string, error?: unknown) => {
    problems++;
    getChannel().warn(format(message, error));
  },
  error: (message: string, error?: unknown) => {
    problems++;
    getChannel().error(format(message, error));
  },
  /** How many warnings and errors were logged so far, to find out whether an operation had problems. */
  get problemCount() {
    return problems;
  },
  show: () => getChannel().show(true),
  dispose: () => {
    channel?.dispose();
    channel = undefined;
  },
};
