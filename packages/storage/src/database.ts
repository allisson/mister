import type { AssetId, CareerId, CareerTitle, Instant } from "@mister/core";
import type { Asset, Pack } from "@mister/data-packs";
import { Dexie, type Table } from "dexie";
import { StorageError } from "./errors";

/**
 * - `current`: the career as of the last accepted command.
 * - `initial`: the career before any command, with its packs already applied.
 * - `manual` and `auto`: points to go back to. Only the three newest `auto` remain.
 * - `damaged` and `outdated`: what `current` was before a recovery or a migration replaced it.
 */
export type SaveKind = "current" | "initial" | "manual" | "auto" | "damaged" | "outdated";

/** Finds the commands that led to a point of the career, following each line back to its parent. */
export function lineage(
  { branches }: CareerRow,
  { branch, revision }: { branch: number; revision: number },
): { branch: number; revision: number }[] {
  const origin = branches[branch - 1];
  const here = { branch, revision };
  return origin
    ? [...lineage({ branches } as CareerRow, { ...origin, branch: origin.parent }), here]
    : [here];
}

/** Everything about a save except the career itself, so that listing saves stays cheap. */
export interface Save {
  id: string;
  careerId: CareerId;
  kind: SaveKind;
  name?: string;
  revision: number;
  clock: Instant;
  /** Device time, in milliseconds. */
  savedAt: number;
  /** Which line of commands led here. Going back to an older save starts another line. */
  branch: number;
  /** Length of the stored text. */
  size: number;
  /** Lets a list name the career without reading it, even when it is damaged. */
  title: CareerTitle;
}

export interface CareerRow {
  id: CareerId;
  createdAt: number;
  assets: AssetId[];
  /** Where each line of commands left another one. The first line has no parent. */
  branches: { parent: number; revision: number }[];
}

export interface CommandRow {
  careerId: CareerId;
  branch: number;
  /** The career's revision after the command. */
  revision: number;
  /** The simulated time when the command arrived. */
  clock: Instant;
  /** JSON of the accepted command. */
  command: string;
}

export interface PackRow {
  id: string;
  position: number;
  pack: Pack;
  assets: AssetId[];
}

export class MisterDatabase extends Dexie {
  careers!: Table<CareerRow, CareerId>;
  saves!: Table<Save, string>;
  /** The career of each save, as JSON. */
  contents!: Table<{ id: string; json: string }, string>;
  commands!: Table<CommandRow, [CareerId, number, number]>;
  packs!: Table<PackRow, string>;
  assets!: Table<Asset, AssetId>;

  constructor(name: string) {
    super(name);
    this.version(1).stores({
      careers: "id",
      saves: "id, careerId",
      contents: "id",
      commands: "[careerId+branch+revision], careerId",
      packs: "id, position",
      assets: "id",
    });
  }

  /** Runs a transaction over every table. It is applied whole or not at all. */
  async write<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await this.transaction("rw", this.tables, work);
    } catch (error) {
      if (isQuotaError(error)) throw new StorageError("storageFull");
      throw error;
    }
  }

  /** Deletes the images that no career and no installed pack uses. */
  async deleteUnusedAssets(): Promise<void> {
    const used = new Set<AssetId>();
    for (const table of [this.careers, this.packs]) {
      await table.each((row: { assets: AssetId[] }) => {
        for (const id of row.assets) used.add(id);
      });
    }
    const stored = await this.assets.toCollection().primaryKeys();
    await this.assets.bulkDelete(stored.filter((id) => !used.has(id)));
  }

  async requireAssets(ids: readonly AssetId[]): Promise<void> {
    const found = new Set(
      await this.assets
        .where("id")
        .anyOf([...ids])
        .primaryKeys(),
    );
    const missing = ids.find((id) => !found.has(id));
    if (missing) throw new StorageError("missingAsset", missing);
  }
}

// Browsers report a full disk on the request or only when the transaction ends. Dexie then wraps
// the original error.
function isQuotaError(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  const { name, inner } = error as { name?: string; inner?: unknown };
  return name === "QuotaExceededError" || (inner !== error && isQuotaError(inner));
}
