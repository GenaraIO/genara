/** A file system the kernel talks to. In-memory in tests, real on disk, remote in a service. */
export type FileStore = {
  read(path: string): string | null;
  write(path: string, content: string): void;
  remove(path: string): void;
  list(): string[];
};
