/**
 * `canvas.toBlob` for the screen thread. Android's WebView starts the encoding only when the page
 * is idle, and while nothing on it moves it never counts as idle: every call then waits out a
 * four second limit first. Asking for frames until the picture is there ends that wait. In the
 * background no frame comes, and the picture arrives after the limit as before.
 *
 * Rejects where `toBlob` throws (a canvas that may not be read back).
 */
export async function canvasToBlob(
  canvas: HTMLCanvasElement,
  type: string,
  quality?: number,
): Promise<Blob | null> {
  let frame = requestAnimationFrame(function next() {
    frame = requestAnimationFrame(next)
  })
  try {
    return await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality))
  } finally {
    cancelAnimationFrame(frame)
  }
}
