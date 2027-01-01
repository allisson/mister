import {
  type AssetId,
  type Career,
  type CareerId,
  careerIdSchema,
  worldAssets,
} from "@mister/core";
import {
  type Asset,
  type BaseDatabase,
  type Composition,
  composeWorld,
  type Pack,
} from "@mister/data-packs";
import { type CareerContent, readArchive, writeArchive } from "./archive";
import { type CommandRow, lineage, MisterDatabase, type Save, type SaveKind } from "./database";
import { StorageError } from "./errors";
import { type CareerFormats, careerFormats, readCareer } from "./formats";
import { CareerSession, lockCareer, putCurrent, putSave } from "./session";

/** Careers, packs and images kept on the device. */
export class MisterStorage {
  private readonly database: MisterDatabase;

  constructor(
    name = "mister",
    private readonly formats: CareerFormats = careerFormats,
  ) {
    this.database = new MisterDatabase(name);
  }

  close(): void {
    this.database.close();
  }

  // Packs

  /** The installed packs, in the user's order. */
  async packs(): Promise<Pack[]> {
    return (await this.database.packs.orderBy("position").toArray()).map(({ pack }) => pack);
  }

  /**
   * Makes `packs` the whole list of installed packs: this installs, updates, reorders and removes.
   * Nothing changes unless they all work together. Careers keep the world they started with.
   */
  async setPacks(
    base: BaseDatabase,
    packs: readonly Pack[],
    newAssets: ReadonlyMap<AssetId, Asset> = new Map(),
  ): Promise<Composition> {
    const composition = composeWorld(base, packs);
    if (!composition.ok) return composition;
    const rows = packs.map((pack, position) => ({
      id: pack.manifest.id,
      position,
      pack,
      assets: packAssets(pack),
    }));
    const database = this.database;
    await database.write(async () => {
      await database.assets.bulkPut([...newAssets.values()]);
      await database.requireAssets(rows.flatMap(({ assets }) => assets));
      await database.packs.clear();
      await database.packs.bulkAdd(rows);
      await database.deleteUnusedAssets();
    });
    return composition;
  }

  asset(id: AssetId): Promise<Asset | undefined> {
    return this.database.assets.get(id);
  }

  // Careers

  /** The present of every career, most recently saved first. */
  async careers(): Promise<Save[]> {
    const ids = await this.database.careers.toCollection().primaryKeys();
    const current = await this.database.saves.bulkGet(ids);
    return current.filter((save) => save !== undefined).sort((a, b) => b.savedAt - a.savedAt);
  }

  saves(careerId: CareerId): Promise<Save[]> {
    return this.database.saves.where({ careerId }).sortBy("savedAt");
  }

  /** Stores a career that has not received any command. Its images must be installed already. */
  async createCareer(career: Career): Promise<void> {
    if (career.revision !== 0) throw new RangeError("A new career starts at revision 0");
    await this.addCareer(career, career, [], []);
  }

  openCareer(careerId: CareerId): Promise<CareerSession> {
    return CareerSession.open(this.database, this.formats, careerId);
  }

  /** Fails while any tab has the career open for writing. */
  async deleteCareer(careerId: CareerId): Promise<void> {
    const release = await lockCareer(careerId);
    if (!release) throw new StorageError("careerInUse", careerId);
    const database = this.database;
    try {
      await database.write(async () => {
        const saves = await database.saves.where({ careerId }).primaryKeys();
        await database.contents.bulkDelete(saves);
        await database.saves.bulkDelete(saves);
        await database.commands.where({ careerId }).delete();
        await database.careers.delete(careerId);
        await database.deleteUnusedAssets();
      });
    } finally {
      await release();
    }
  }

  /** Deletes any save except the two that a career cannot exist without. */
  async deleteSave(saveId: string): Promise<void> {
    const database = this.database;
    await database.write(async () => {
      const save = await database.saves.get(saveId);
      const needed: (SaveKind | undefined)[] = [undefined, "current", "initial"];
      if (needed.includes(save?.kind)) throw new StorageError("notFound", saveId);
      await database.saves.delete(saveId);
      await database.contents.delete(saveId);
    });
  }

  // Archives

  /** Writes a .mister file with one save, or with the current state. It needs no free space. */
  async exportCareer(careerId: CareerId, saveId: string = careerId): Promise<Blob> {
    const content = await this.readContent(careerId, saveId);
    for (const json of [content.initial, content.career]) readCareer(json, this.formats);
    // With the ZIP type, Chrome on Android saves the file as ".mister.zip".
    return new Blob([await writeArchive(content)], { type: "application/octet-stream" });
  }

  /** Restores a .mister file as a new career and returns its ID. */
  async importCareer(file: Blob): Promise<CareerId> {
    const { initial, career, commands, assets } = await readArchive(file, this.formats);
    const id = careerIdSchema.parse(crypto.randomUUID());
    await this.addCareer({ ...initial, id }, { ...career, id }, commands, assets);
    return id;
  }

  // Space

  /** Estimates of the browser for everything the site stores, in bytes, when it offers them. */
  async usage(): Promise<{ used: number | undefined; available: number | undefined }> {
    const { usage, quota } = (await navigator.storage?.estimate?.()) ?? {};
    return { used: usage, available: quota };
  }

  private async readContent(careerId: CareerId, saveId: string): Promise<CareerContent> {
    const database = this.database;
    return database.transaction("r", database.tables, async () => {
      const row = await database.careers.get(careerId);
      const save = await database.saves.get(saveId);
      const initial = await database.saves
        .where({ careerId })
        .filter(({ kind }) => kind === "initial")
        .first();
      if (!row || !initial || save?.careerId !== careerId) {
        throw new StorageError("notFound", saveId);
      }
      const [first, last] = await database.contents.bulkGet([initial.id, save.id]);
      if (!first || !last) throw new StorageError("damaged", saveId);

      const commands: CareerContent["commands"] = [];
      let after = 0;
      for (const { branch, revision } of lineage(row, save)) {
        await database.commands
          .where("[careerId+branch+revision]")
          .between([careerId, branch, after], [careerId, branch, revision], false, true)
          .each(({ revision, clock, command }) => commands.push({ revision, clock, command }));
        after = revision;
      }
      const assets = await database.assets.where("id").anyOf(row.assets).toArray();
      return { initial: first.json, career: last.json, commands, assets };
    });
  }

  private async addCareer(
    initial: Career,
    career: Career,
    commands: Pick<CommandRow, "revision" | "clock" | "command">[],
    newAssets: Asset[],
  ): Promise<void> {
    const { id } = career;
    const assets = [...new Set([...worldAssets(initial.world), ...worldAssets(career.world)])];
    const database = this.database;
    await database.write(async () => {
      await database.assets.bulkPut(newAssets);
      await database.requireAssets(assets);
      await database.careers.add({ id, createdAt: Date.now(), assets, branches: [] });
      await putSave(database, initial, { id: crypto.randomUUID(), kind: "initial", branch: 0 });
      await putCurrent(database, career, 0);
      await database.commands.bulkAdd(
        commands.map((command) => ({ ...command, careerId: id, branch: 0 })),
      );
    });
  }
}

function packAssets({ clubs = [], players = [] }: Pack): AssetId[] {
  const ids = [...clubs.map(({ badge }) => badge), ...players.map(({ photo }) => photo)];
  return [...new Set(ids.filter((id) => id !== undefined))] as AssetId[];
}
