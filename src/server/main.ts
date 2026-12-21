import { createBackup, listBackups, requestRestore } from './backup/archive.ts';
import { loadConfig } from './config.ts';
import { createDb, openSqlite } from './db/client.ts';
import { type Running, start } from './lifecycle.ts';
import { createResetLink } from './services/accounts.ts';

const HELP = `ThiccASSets

  serve                     Start the application (the default)
  backup                    Make a backup now
  backups                   List the backups
  restore <backup name>     Restore a backup the next time the application starts
  reset-link <email>        Create a one-time link for choosing a new password
`;

async function serve(): Promise<void> {
  let running: Running;
  let busy = false;

  async function run(): Promise<void> {
    running = await start(loadConfig, { onRestart: () => void restart() });
    const { host, port } = loadConfig();
    await running.app.listen({ host, port });
    running.scheduler.start();
  }
  async function restart(): Promise<void> {
    if (busy) return;
    busy = true;
    try {
      await running.stop();
      await run();
      busy = false;
    } catch (error) {
      console.error(error);
      process.exit(1);
    }
  }
  for (const signal of ['SIGTERM', 'SIGINT'] as const) {
    process.once(signal, async () => {
      busy = true;
      await running?.stop();
      process.exit(0);
    });
  }
  await run();
}

async function main([command = 'serve', argument]: string[]): Promise<void> {
  if (command === 'serve') return serve();
  const config = loadConfig();
  switch (command) {
    case 'backup': {
      const sqlite = openSqlite(config.paths.database);
      const backup = await createBackup(config, sqlite, 'manual');
      sqlite.close();
      console.log(`Made ${backup.name}`);
      return;
    }
    case 'backups':
      for (const backup of await listBackups(config)) {
        console.log(`${backup.name}  ${(backup.sizeBytes / 1024 / 1024).toFixed(1)} MB`);
      }
      return;
    case 'restore': {
      if (!argument) throw new Error('Say which backup to restore. "backups" lists them.');
      await requestRestore(config, { name: argument, requestedBy: 'Command line' });
      console.log('This backup is ready. Restart ThiccASSets to restore it.');
      return;
    }
    case 'reset-link': {
      if (!argument) throw new Error('Say which email address the link is for.');
      const sqlite = openSqlite(config.paths.database);
      const link = createResetLink(
        createDb(sqlite),
        { id: null, name: 'Command line' },
        { email: argument.trim().toLowerCase() },
      );
      sqlite.close();
      console.log(`Open this address on your ThiccASSets server within 24 hours:`);
      console.log(`${config.publicUrl ?? 'http://<your server>'}/reset/${link.token}`);
      return;
    }
    default:
      console.log(HELP);
      process.exitCode = command === 'help' || command === '--help' ? 0 : 1;
  }
}

main(process.argv.slice(2)).catch((error: Error) => {
  console.error(error.message);
  if (process.env.LOG_LEVEL === 'debug') console.error(error);
  process.exit(1);
});
