/** Why a file could not be imported. "not-usd" covers any file that is not a room scan. */
export type ImportErrorCode = "not-usd" | "no-room" | "compressed";

/** A file that cannot be imported, with a code that the user interface translates. */
export class RoomPlanImportError extends Error {
  constructor(
    readonly code: ImportErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "RoomPlanImportError";
  }
}
