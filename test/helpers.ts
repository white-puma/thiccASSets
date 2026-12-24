import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { onTestFinished } from 'vitest';
import { type Config, loadConfig } from '../src/server/config.ts';
import { type Running, start } from '../src/server/lifecycle.ts';
import type { Role } from '../src/shared/access.ts';
import type {
  Asset,
  AssetFile,
  BulkChange,
  FileKind,
  HouseholdSettings,
} from '../src/shared/schemas.ts';

export const PASSWORD = 'correct horse battery';
export const SETTINGS: HouseholdSettings = {
  name: 'Peach Street',
  currency: 'AUD',
  timeZone: 'Australia/Sydney',
  dateFormat: 'dd/MM/yyyy',
  timeFormat: '12h',
  measurementSystem: 'metric',
};

export function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'thicc-test-'));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

export function testConfig(dir: string, env: Record<string, string> = {}): Config {
  return loadConfig({ DATA_DIR: dir, LOG_LEVEL: 'silent', TZ: 'Australia/Sydney', ...env });
}

interface CallOptions {
  body?: unknown;
  headers?: Record<string, string>;
}

/** A browser stand-in: keeps cookies and sends the header browsers add to every change. */
export class Client {
  readonly server: TestServer;
  readonly cookies = new Map<string, string>();

  constructor(server: TestServer) {
    this.server = server;
  }

  async call(method: string, path: string, { body, headers = {} }: CallOptions = {}) {
    const response = await this.server.running.app.inject({
      method: method as 'GET',
      url: path.startsWith('/api') || path === '/healthz' ? path : `/api/v1${path}`,
      headers: {
        host: 'home.test',
        origin: 'http://home.test',
        cookie: [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; '),
        ...headers,
      },
      ...(body === undefined ? {} : { payload: body as object }),
    });
    for (const { name, value, maxAge } of response.cookies as {
      name: string;
      value: string;
      maxAge?: number;
    }[]) {
      if (maxAge === 0) this.cookies.delete(name);
      else this.cookies.set(name, encodeURIComponent(value));
    }
    const json = String(response.headers['content-type']).startsWith('application/json');
    return {
      status: response.statusCode,
      headers: response.headers,
      // biome-ignore lint/suspicious/noExplicitAny: tests look at many differently shaped answers.
      body: (json ? JSON.parse(response.body) : null) as any,
      file: response.rawPayload,
    };
  }

  get = (path: string, options?: CallOptions) => this.call('GET', path, options);
  post = (path: string, body: unknown = {}, headers?: Record<string, string>) =>
    this.call('POST', path, { body, ...(headers && { headers }) });
  put = (path: string, body: unknown) => this.call('PUT', path, { body });
  patch = (path: string, body: unknown) => this.call('PATCH', path, { body });
  delete = (path: string) => this.call('DELETE', path);

  signIn = (email: string, password = PASSWORD) => this.post('/session', { email, password });
}

export class TestServer {
  readonly dir: string;
  readonly env: Record<string, string>;
  readonly config: Config;
  running!: Running;
  restarts = 0;

  private constructor(dir: string, env: Record<string, string>) {
    this.dir = dir;
    this.env = env;
    this.config = testConfig(dir, env);
  }

  static async start(env: Record<string, string> = {}, dir = tempDir()): Promise<TestServer> {
    const server = new TestServer(dir, env);
    await server.boot();
    onTestFinished(() => server.running.stop().catch(() => {}));
    return server;
  }

  async boot(): Promise<void> {
    this.running = await start(() => testConfig(this.dir, this.env), {
      onRestart: () => {
        this.restarts += 1;
      },
    });
  }

  async reboot(): Promise<void> {
    await this.running.stop();
    await this.boot();
  }

  client(): Client {
    return new Client(this);
  }

  /** Runs first-start setup and returns the administrator, signed in. */
  async setUp(household: Partial<HouseholdSettings> = {}) {
    const admin = this.client();
    const response = await admin.post('/setup', {
      account: { name: 'Alex', email: 'alex@example.com', password: PASSWORD },
      household: { ...SETTINGS, ...household },
    });
    if (response.status !== 201) throw new Error(JSON.stringify(response.body));
    return { admin, householdId: response.body.id as string };
  }

  /** Invites somebody new and returns them, signed in. */
  async addMember(admin: Client, householdId: string, role: Role, name: string) {
    const invite = await admin.post(`/households/${householdId}/invitations`, { role });
    const member = this.client();
    const email = `${name.toLowerCase()}@example.com`;
    const joined = await member.post(`/invitations/${invite.body.token}/register`, {
      name,
      email,
      password: PASSWORD,
    });
    if (joined.status !== 201) throw new Error(JSON.stringify(joined.body));
    return member;
  }
}

/** A household to put things in, with short ways to add them, also as somebody else. */
export async function openHousehold() {
  const server = await TestServer.start();
  const { admin, householdId } = await server.setUp();
  const base = `/households/${householdId}`;
  const as = (client: Client) => {
    /** Sends something that has to work. */
    const send = async (method: 'post' | 'put', path: string, body: unknown) => {
      const answer = await client[method](`${base}${path}`, body);
      if (answer.status >= 300) throw new Error(`${path}: ${JSON.stringify(answer.body)}`);
      return answer.body;
    };
    const place = async (name: string, parentId: string | null = null): Promise<string> =>
      (await send('post', '/locations', { name, parentId })).id;
    const add = (name: string, body: Record<string, unknown> = {}): Promise<Asset> =>
      send('post', '/assets', { name, ...body });
    const get = async (path: string) => (await client.get(`${base}${path}`)).body;
    const change = (ids: string[], change: BulkChange) =>
      client.post(`${base}/assets/bulk`, { ids, change });
    const attach = async (assetId: string, kind: FileKind, name: string): Promise<AssetFile> => {
      const body =
        kind === 'photo'
          ? await sharp({ create: { width: 40, height: 40, channels: 3, background: '#c33' } })
              .png()
              .toBuffer()
          : Buffer.from(`%PDF-1.4\n${name}`);
      const answer = await client.call(
        'POST',
        `${base}/assets/${assetId}/files?kind=${kind}&name=${encodeURIComponent(name)}`,
        { body, headers: { 'content-type': 'application/octet-stream' } },
      );
      if (answer.status !== 201) throw new Error(JSON.stringify(answer.body));
      return answer.body;
    };
    return { send, place, add, get, change, attach };
  };
  return { server, admin, householdId, base, as, ...as(admin) };
}
