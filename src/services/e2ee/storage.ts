import { Directory, File, Paths } from 'expo-file-system';

export interface KeyValueAdapter {
  get<T = unknown>(key: string): Promise<T | undefined>;
  set<T = unknown>(key: string, value: T): Promise<void>;
  remove(key: string): Promise<void>;
  keys(): Promise<string[]>;
}

export class MemoryKeyValueAdapter implements KeyValueAdapter {
  private map = new Map<string, unknown>();

  async get<T = unknown>(key: string): Promise<T | undefined> {
    return this.map.get(key) as T | undefined;
  }

  async set<T = unknown>(key: string, value: T): Promise<void> {
    this.map.set(key, value);
  }

  async remove(key: string): Promise<void> {
    this.map.delete(key);
  }

  async keys(): Promise<string[]> {
    return Array.from(this.map.keys());
  }
}

const SIGNAL_DIRECTORY = new Directory(Paths.document, 'callink-e2ee');

function sanitizeUserId(userId: string): string {
  return userId.replace(/[^A-Za-z0-9_-]/g, '_');
}

function ensureSignalDirectory(): void {
  if (!SIGNAL_DIRECTORY.exists) {
    SIGNAL_DIRECTORY.create({ idempotent: true, intermediates: true });
  }
}

export class FileKeyValueAdapter implements KeyValueAdapter {
  private readonly file: File;
  private data: Record<string, unknown> | null = null;

  constructor(userId: string) {
    ensureSignalDirectory();
    this.file = new File(
      SIGNAL_DIRECTORY,
      `signal-${sanitizeUserId(userId)}.json`
    );
  }

  private load(): Record<string, unknown> {
    if (this.data) return this.data;

    ensureSignalDirectory();

    try {
      if (!this.file.exists) {
        this.file.create({ intermediates: true, overwrite: true });
        this.data = {};
        return this.data;
      }

      const raw = this.file.textSync();
      this.data = raw
        ? (JSON.parse(raw) as Record<string, unknown>)
        : {};
    } catch {
      this.data = {};
    }

    return this.data;
  }

  private persist(): void {
    if (!this.data) return;

    if (!this.file.exists) {
      this.file.create({ intermediates: true, overwrite: true });
    }
    this.file.writeSync(JSON.stringify(this.data));
  }

  async get<T = unknown>(key: string): Promise<T | undefined> {
    return this.load()[key] as T | undefined;
  }

  async set<T = unknown>(key: string, value: T): Promise<void> {
    const data = this.load();
    data[key] = value;
    this.persist();
  }

  async remove(key: string): Promise<void> {
    const data = this.load();
    if (!(key in data)) return;
    delete data[key];
    this.persist();
  }

  async keys(): Promise<string[]> {
    return Object.keys(this.load());
  }
}
