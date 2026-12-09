import { readFile, rename, writeFile } from "node:fs/promises";
import { cleanName, isHomeId } from "@domusvox/core";

/** A home the DomusVox server knows: its id and the name people gave it. */
export interface ServerHome {
  readonly id: string;
  readonly name: string;
}

/**
 * The homes on the DomusVox server (#52), so a second device, such as the tablet
 * in the hallway, finds the homes set up on another one. Only ids and names:
 * the houses themselves are in each home's versions.
 */
export interface HomeDirectory {
  list(): Promise<readonly ServerHome[]>;
  /** Adds a home or renames it; an empty name keeps the one it has. */
  put(id: string, name: string): Promise<void>;
  /**
   * Takes a home off the list, so no device adds it again (#685). Its versions
   * stay in the data folder, as a backup.
   */
  remove(id: string): Promise<void>;
}

function parse(raw: unknown): ServerHome[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((h: unknown): ServerHome[] => {
    if (typeof h !== "object" || h === null) return [];
    const { id, name } = h as Record<string, unknown>;
    return isHomeId(id) && typeof name === "string" ? [{ id, name: cleanName(name) || id }] : [];
  });
}

/** Keeps the homes in memory, or in a JSON file when given one (homes/index.json in the data folder). */
export class JsonHomeDirectory implements HomeDirectory {
  readonly #file: string | undefined;
  #homes: ServerHome[] | undefined;
  #queue: Promise<unknown> = Promise.resolve();

  constructor(file?: string) {
    this.#file = file;
  }

  async #load(): Promise<ServerHome[]> {
    if (this.#homes) return this.#homes;
    let raw: unknown = [];
    if (this.#file) {
      try {
        // The data folder is the person's own choice (--data or DOMUSVOX_DATA).
        // eslint-disable-next-line security/detect-non-literal-fs-filename
        raw = JSON.parse(await readFile(this.#file, "utf8"));
      } catch {
        // No homes yet, or a file that cannot be read: start with none.
      }
    }
    this.#homes = parse(raw);
    return this.#homes;
  }

  async list(): Promise<readonly ServerHome[]> {
    await this.#queue;
    return [...(await this.#load())];
  }

  put(id: string, name: string): Promise<void> {
    return this.#change((homes) => {
      if (!isHomeId(id)) return false;
      const clean = cleanName(name);
      const known = homes.findIndex((h) => h.id === id);
      if (known >= 0) {
        if (!clean || homes[known]?.name === clean) return false;
        homes[known] = { id, name: clean };
      } else {
        homes.push({ id, name: clean || id });
      }
      return true;
    });
  }

  remove(id: string): Promise<void> {
    return this.#change((homes) => {
      const known = homes.findIndex((h) => h.id === id);
      if (known < 0) return false;
      homes.splice(known, 1);
      return true;
    });
  }

  /** Runs a change of the list after the ones before; writes the file if it changed anything. */
  #change(change: (homes: ServerHome[]) => boolean): Promise<void> {
    const run = this.#queue.then(async () => {
      const homes = await this.#load();
      if (!change(homes) || !this.#file) return;
      // Written next to it first, so a crash never leaves half a file.
      const next = `${this.#file}.next`;
      // eslint-disable-next-line security/detect-non-literal-fs-filename
      await writeFile(next, `${JSON.stringify(homes, null, 2)}\n`);
      // eslint-disable-next-line security/detect-non-literal-fs-filename
      await rename(next, this.#file);
    });
    this.#queue = run.catch(() => undefined);
    return run;
  }
}
