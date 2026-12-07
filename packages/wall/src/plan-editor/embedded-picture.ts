/** The largest picture taken in whole: an aerial photo of a plot is far smaller. */
const MAX_BYTES = 6_000_000;

/**
 * A picture from an open map service as a data address (#552), so it is kept
 * inside the editor's project and goes along when the project is saved or
 * packed. Undefined if the service does not hand it to the page (no CORS),
 * answers with something else, or the picture is too large.
 */
export async function embeddedPicture(
  url: string,
  fetch: typeof globalThis.fetch = globalThis.fetch.bind(globalThis),
): Promise<string | undefined> {
  try {
    const response = await fetch(url, { credentials: "omit", referrerPolicy: "no-referrer" });
    if (!response.ok) return undefined;
    const type = (response.headers.get("content-type") ?? "").split(";")[0]?.trim() ?? "";
    if (!/^image\/(png|jpeg|gif|webp)$/.test(type)) return undefined;
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.length === 0 || bytes.length > MAX_BYTES) return undefined;
    let text = "";
    for (let i = 0; i < bytes.length; i += 0x8000) {
      text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    }
    return `data:${type};base64,${btoa(text)}`;
  } catch {
    return undefined;
  }
}
