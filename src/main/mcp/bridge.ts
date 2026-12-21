import { randomUUID } from 'node:crypto';
import { lstatSync, readFileSync, writeFileSync } from 'node:fs';
import { connect } from 'node:net';
import { basename, dirname, isAbsolute } from 'node:path';
import { createInterface } from 'node:readline';
import { IPC_CHANNELS as C, type McpDiagnostics, type EditorReply, type EditorRequest } from '../../shared/types/ipc';
import type { ProjectSource } from '../../shared/types/project';
import type { IpcRegistrar } from '../ipc/types';
import type { JobOwner } from '../jobs/job-registry';
import { parseRequest } from '../../shared/types/mcp';

// Never use a supplied argument as a general-purpose socket address.
function isLauncherPipe(pipe: string) {
  if (process.platform === 'win32') return /^\\\\\.\\pipe\\tajtlisha-mcp-[a-f0-9-]{36}$/.test(pipe);
  const dir = dirname(pipe);
  if (!isAbsolute(pipe) || basename(pipe) !== 'editor.sock' || !/^tajtlisha-mcp-\w{6}$/.test(basename(dir))) return false;
  try {
    const parent = lstatSync(dir);
    const socket = lstatSync(pipe);
    return parent.isDirectory() && parent.uid === process.getuid!() && !(parent.mode & 0o077) &&
      socket.isSocket() && socket.uid === parent.uid;
  } catch {
    return false;
  }
}

/** The editor initiates the connection only for an explicit local launcher request. */
export function registerEditorBridge(ipc: IpcRegistrar, openVideo: (path: string) => Promise<ProjectSource>,
  timestampFile: string) {
  let editor: (JobOwner & { isDestroyed?: () => boolean }) | undefined;
  const data: McpDiagnostics = { connections: 0, lastConnected: null, calls: [] };
  try {
    const saved = Number(readFileSync(timestampFile, 'utf8'));
    if (Number.isFinite(new Date(saved).getTime()) && saved > 0) data.lastConnected = saved;
  } catch { /* No previous connection recorded. */ }
  ipc.handle(C.editorDiagnostics, () => data);
  function publish() {
    if (editor && !editor.isDestroyed?.()) editor.send(C.editorDiagnostics, data);
  }
  function notify() {
    if (editor && !editor.isDestroyed?.()) editor.send(C.editorConnected, data.connections > 0);
    publish();
  }
  const pending = new Map<string, (reply: EditorReply) => void>();
  const waiting = new Set<() => void>();

  ipc.handle(C.editorReady, ({ sender }) => {
    editor = sender;
    notify();
    for (const ready of waiting) ready();
    waiting.clear();
  });
  ipc.handle(C.editorReply, ({ sender }, id: string, reply: EditorReply) => {
    if (editor?.id === sender.id) pending.get(id)?.(reply);
  });

  async function execute(command: EditorRequest['command']): Promise<EditorReply> {
    if (command.name === 'export_project' && command.args.outputFolder && !isAbsolute(command.args.outputFolder)) {
      throw new Error('Output folder must be absolute');
    }
    if (!editor) {
      await new Promise<void>((resolve, reject) => {
        const ready = () => { clearTimeout(timer); resolve(); };
        const timer = setTimeout(() => { waiting.delete(ready); reject(new Error('Editor not ready')); }, 20000);
        waiting.add(ready);
      });
    }
    const id = randomUUID();
    const request: EditorRequest = { id, command };
    if (command.name === 'open_video') request.source = await openVideo(command.args.path);
    return new Promise<EditorReply>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Editor timed out')), 30000);
      pending.set(id, (reply) => { clearTimeout(timer); resolve(reply); });
      editor!.send(C.editorRequest, request);
    }).finally(() => pending.delete(id));
  }

  return (pipe: string) => {
    if (!pipe || !isLauncherPipe(pipe)) return;
    const client = connect(pipe, () => {
      data.connections++;
      data.lastConnected = Date.now();
      try {
        writeFileSync(timestampFile, String(data.lastConnected), { mode: 0o600 });
      } catch { /* Diagnostics must never prevent a connection. */ }
      notify();
      client.once('close', () => { data.connections--; notify(); });
    });
    client.on('error', () => client.destroy());
    const lines = createInterface({ input: client });
    lines.on('line', async (line) => {
      let call: McpDiagnostics['calls'][number] | undefined;
      try {
        const { name, args } = JSON.parse(line);
        const command = parseRequest(name, args);
        call = { name: command.name, at: Date.now(), status: 'pending' };
        if (command.name === 'run_ai') call.task = command.args.task;
        data.calls.unshift(call);
        data.calls.length = Math.min(data.calls.length, 30);
        publish();
        const reply = await execute(command);
        call.status = 'error' in reply ? 'failed' : 'accepted';
        client.write(JSON.stringify(reply) + '\n');
      } catch (error) {
        if (call) call.status = 'failed';
        client.write(JSON.stringify({ error: error instanceof Error ? error.message : 'Request failed' }) + '\n');
      } finally {
        publish();
      }
    });
  };
}
