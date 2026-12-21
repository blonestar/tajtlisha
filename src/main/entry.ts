import { app } from 'electron';

// A harness owns this process. Only the desktop instance takes the profile lock.
if (process.argv.includes('--mcp-stdio')) {
  if (app.isPackaged) process.env.TAJTLISHA_EXECUTABLE = process.env.APPIMAGE || process.execPath;
  process.stdin.once('end', () => app.exit(0));
  await import('./mcp/stdio');
} else {
  await import('./index');
}
