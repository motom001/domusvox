/**
 * Photos for the house memory (#410): made smaller on this device, then kept
 * on the DomusVox server at home. Drawing the picture anew keeps only what is
 * seen: what the camera wrote into the file (place, device, time) stays here.
 */

/** The longer side of a kept photo, in pixels: a type plate stays readable. */
export const PHOTO_SIDE = 1600;

/** The size a picture is drawn at so its longer side is at most `side`. */
export function shrunkSize(
  width: number,
  height: number,
  side = PHOTO_SIDE,
): { width: number; height: number } {
  const scale = Math.min(1, side / Math.max(width, height, 1));
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

export class PhotoProblem extends Error {
  constructor(readonly problem: "read" | "server" | "big" | "type") {
    super(problem);
    this.name = "PhotoProblem";
  }
}

/** Draws the picture anew as a JPEG, at most PHOTO_SIDE pixels on its longer side. */
export async function shrinkPhoto(file: Blob): Promise<Blob> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    throw new PhotoProblem("read");
  }
  const { width, height } = shrunkSize(bitmap.width, bitmap.height);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new PhotoProblem("read");
  context.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  const blob = await new Promise<Blob | null>((done) => {
    canvas.toBlob(done, "image/jpeg", 0.85);
  });
  if (!blob) throw new PhotoProblem("read");
  return blob;
}

/** Keeps a photo on the DomusVox server and gives its id. */
export async function keepPhoto(homeId: string, photo: Blob): Promise<string> {
  let response: Response;
  try {
    response = await fetch(`./api/homes/${encodeURIComponent(homeId)}/photos`, {
      method: "POST",
      headers: { "Content-Type": photo.type || "application/octet-stream" },
      body: photo,
    });
  } catch {
    throw new PhotoProblem("server");
  }
  if (response.status === 413) throw new PhotoProblem("big");
  if (response.status === 415) throw new PhotoProblem("type");
  const body = (await response.json().catch(() => undefined)) as { id?: unknown } | undefined;
  if (!response.ok || typeof body?.id !== "string") throw new PhotoProblem("server");
  return body.id;
}
