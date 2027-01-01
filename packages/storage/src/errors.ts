/** `reason` is a code that the interface translates. */
export class StorageError extends Error {
  override name = "StorageError";
  constructor(
    readonly reason:
      | "storageFull"
      | "careerInUse"
      | "readOnly"
      | "staleWriter"
      | "notFound"
      | "damaged"
      | "newerVersion"
      | "missingAsset"
      | "incompatiblePacks"
      | "invalidArchive"
      | "archiveTooLarge",
    readonly detail?: string,
  ) {
    super(detail ? `${reason}: ${detail}` : reason);
  }
}
