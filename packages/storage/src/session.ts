import { type Career, type CareerId, careerTitle } from "@mister/core";
import { lineage, type MisterDatabase, type Save, type SaveKind } from "./database";
import { StorageError } from "./errors";
import { type CareerFormats, readCareer } from "./formats";

const autosaveLimit = 3;

/** What the user must be told after an interruption damaged the latest revision. */
export interface Rollback {
  lostRevision: number;
  revision: number;
  savedAt: number;
}

/** One open career. Only one session in the whole browser can write to it. */
export class CareerSession {
  private constructor(
    private readonly database: MisterDatabase,
    private readonly formats: CareerFormats,
    readonly careerId: CareerId,
    /** Absent when another tab is writing. */
    private release: Release | undefined,
    private state: Career,
    private branch: number,
    readonly rollback: Rollback | undefined,
  ) {}

  /** The last revision stored by this session, or read when it opened. */
  get career(): Career {
    return this.state;
  }

  get readOnly(): boolean {
    return this.release === undefined;
  }

  static async open(
    database: MisterDatabase,
    formats: CareerFormats,
    careerId: CareerId,
  ): Promise<CareerSession> {
    const release = await lockCareer(careerId);
    try {
      const saves = await database.saves.where({ careerId }).toArray();
      const current = saves.find(({ kind }) => kind === "current");
      if (!current) throw new StorageError("notFound", careerId);
      const { save, career, migrated } = await readLatest(database, formats, current, saves);

      let { branch } = save;
      if (release && (migrated || save !== current)) {
        branch = await database.write(async () => {
          // The replaced text stays, in case a later version of the game can read it.
          await copySave(database, current, save === current ? "outdated" : "damaged");
          const next = save === current ? branch : await addBranch(database, careerId, save);
          await putCurrent(database, career, next);
          return next;
        });
      }
      const rollback =
        save === current
          ? undefined
          : {
              lostRevision: current.revision,
              revision: save.revision,
              savedAt: save.savedAt,
            };
      return new CareerSession(database, formats, careerId, release, career, branch, rollback);
    } catch (error) {
      await release?.();
      throw error;
    }
  }

  /**
   * Stores the career after one accepted command, together with the command. If it fails, the
   * previous revision is still there and this session still shows it.
   */
  async commit(next: Career): Promise<void> {
    const receipt = next.receipts.at(-1);
    if (
      next.id !== this.careerId ||
      next.revision !== this.state.revision + 1 ||
      receipt?.response.revision !== next.revision
    ) {
      throw new RangeError("A commit takes the result of exactly one accepted command");
    }
    await this.write(async () => {
      await this.database.commands.add({
        careerId: this.careerId,
        branch: this.branch,
        revision: next.revision,
        clock: this.state.clock,
        command: receipt.command,
      });
      await putCurrent(this.database, next, this.branch);
    });
    this.state = next;
  }

  /**
   * Stores where the manager is in a match, in the place of the same revision. It is not a command,
   * because watching changes nothing in the world.
   */
  async note(match: NonNullable<Career["match"]>): Promise<void> {
    if (!this.state.match) throw new RangeError("No open match");
    const next = { ...this.state, match };
    await this.write(() => putCurrent(this.database, next, this.branch));
    this.state = next;
  }

  /** Keeps the stored revision under a name until the user deletes it. */
  saveAs(name: string): Promise<Save> {
    return this.write((current) => copySave(this.database, current, "manual", name));
  }

  /** Keeps the stored revision, replacing the oldest automatic save when there are three. */
  autosave(): Promise<Save> {
    return this.write((current) => addAutosave(this.database, current));
  }

  /** Goes back to another save of this career. The present becomes an automatic save. */
  async load(saveId: string): Promise<void> {
    const save = await this.database.saves.get(saveId);
    if (save?.careerId !== this.careerId) throw new StorageError("notFound", saveId);
    const { career } = await readSave(this.database, this.formats, save);
    this.branch = await this.write(async (current) => {
      await addAutosave(this.database, current);
      const branch = await addBranch(this.database, this.careerId, save);
      await putCurrent(this.database, career, branch);
      return branch;
    });
    this.state = career;
  }

  /** Lets another tab write. */
  async close(): Promise<void> {
    const { release } = this;
    this.release = undefined;
    await release?.();
  }

  private write<T>(work: (current: Save) => Promise<T>): Promise<T> {
    if (this.readOnly) return Promise.reject(new StorageError("readOnly"));
    return this.database.write(async () => {
      const current = await this.database.saves.get(this.careerId);
      // The lock already keeps other tabs out. This protects the career if a lock is ever lost.
      if (current?.revision !== this.state.revision || current.branch !== this.branch) {
        throw new StorageError("staleWriter");
      }
      return work(current);
    });
  }
}

type Release = () => Promise<void>;

/** A page that was just reloaded or left can hold the career for a moment after the next one starts. */
const lockWaitMs = 2_000;

/** Returns the function that frees the career, or undefined when another session keeps it. */
export function lockCareer(careerId: CareerId): Promise<Release | undefined> {
  return new Promise((resolve, reject) => {
    const signal = AbortSignal.timeout(lockWaitMs);
    // Settles only once the lock is free again.
    const released: Promise<void> = navigator.locks
      .request(`mister:career:${careerId}`, { signal }, async () => {
        // The browser frees the lock by itself when the tab closes or crashes.
        await new Promise<void>((release) => {
          resolve(() => {
            release();
            return released;
          });
        });
      })
      .then(() => {});
    released.catch((error) => (error === signal.reason ? resolve(undefined) : reject(error)));
  });
}

export async function readSave(database: MisterDatabase, formats: CareerFormats, save: Save) {
  const content = await database.contents.get(save.id);
  if (!content) throw new StorageError("damaged", save.id);
  return readCareer(content.json, formats);
}

/** Reads the current revision or, when it is damaged, the newest save that is not. */
async function readLatest(
  database: MisterDatabase,
  formats: CareerFormats,
  current: Save,
  saves: readonly Save[],
) {
  const row = await database.careers.get(current.careerId);
  if (!row) throw new StorageError("notFound", current.careerId);
  const line = lineage(row, current);
  const isPast = (save: Save) =>
    line.some(({ branch, revision }) => save.branch === branch && save.revision <= revision);
  // Saves from a line that the user left are the last resort.
  const older = saves
    .filter(({ kind }) => kind === "auto" || kind === "manual" || kind === "initial")
    .sort(
      (a, b) =>
        Number(isPast(b)) - Number(isPast(a)) || b.revision - a.revision || b.savedAt - a.savedAt,
    );
  for (const save of [current, ...older]) {
    try {
      return { save, ...(await readSave(database, formats, save)) };
    } catch (error) {
      // A career from a newer version of the game is not damaged, and must not be rolled back.
      if (!(error instanceof StorageError) || error.reason !== "damaged") throw error;
    }
  }
  throw new StorageError("damaged", current.careerId);
}

/** `current` uses the career's ID as its own, so there is never more than one. */
export async function putCurrent(
  database: MisterDatabase,
  career: Career,
  branch: number,
): Promise<void> {
  await putSave(database, career, { id: career.id, kind: "current", branch });
}

export async function putSave(
  database: MisterDatabase,
  career: Career,
  place: { id: string; kind: SaveKind; branch: number },
): Promise<void> {
  const json = JSON.stringify(career);
  const { id: careerId, revision, clock } = career;
  await database.contents.put({ id: place.id, json });
  await database.saves.put({
    ...place,
    careerId,
    revision,
    clock,
    savedAt: Date.now(),
    size: json.length,
    title: careerTitle(career),
  });
}

async function copySave(
  database: MisterDatabase,
  source: Save,
  kind: SaveKind,
  name?: string,
): Promise<Save> {
  const id = crypto.randomUUID();
  const save: Save = { ...source, id, kind, savedAt: Date.now(), ...(name && { name }) };
  const content = await database.contents.get(source.id);
  if (content) await database.contents.add({ ...content, id: save.id });
  await database.saves.add(save);
  return save;
}

async function addAutosave(database: MisterDatabase, current: Save): Promise<Save> {
  const save = await copySave(database, current, "auto");
  const others = await database.saves
    .where({ careerId: current.careerId })
    .filter(({ id, kind }) => kind === "auto" && id !== save.id)
    .sortBy("savedAt");
  const expired = others.slice(0, Math.max(0, others.length + 1 - autosaveLimit));
  const ids = expired.map(({ id }) => id);
  await database.saves.bulkDelete(ids);
  await database.contents.bulkDelete(ids);
  return save;
}

/** Starts another line of commands at `save`, so that the abandoned one stays intact. */
async function addBranch(
  database: MisterDatabase,
  careerId: CareerId,
  { branch: parent, revision }: Save,
): Promise<number> {
  const row = await database.careers.get(careerId);
  if (!row) throw new StorageError("notFound", careerId);
  await database.careers.put({ ...row, branches: [...row.branches, { parent, revision }] });
  // The first line of commands is number 0 and has no entry.
  return row.branches.length + 1;
}
