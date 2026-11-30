/**
 * Turns the first page of a PDF floor plan into an image, on this device.
 * pdf.js is loaded only when a PDF is chosen. Scripts and forms in the PDF
 * are not run.
 */

/** Longest side of the image, in pixels: sharp enough to draw on, small enough for a tablet. */
const LONGEST = 2400;

export async function pdfFirstPage(file: File): Promise<Blob> {
  const [pdfjs, worker] = await Promise.all([
    import("pdfjs-dist"),
    import("pdfjs-dist/build/pdf.worker.min.mjs?url"),
  ]);
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  const task = pdfjs.getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
    enableXfa: false,
  });
  try {
    const pdf = await task.promise;
    const page = await pdf.getPage(1);
    const base = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({
      scale: Math.min(4, LONGEST / Math.max(base.width, base.height)),
    });
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    await page.render({ canvas, viewport, background: "#ffffff" }).promise;
    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error("The page could not be turned into an image."));
      }, "image/png");
    });
  } finally {
    await task.destroy();
  }
}
