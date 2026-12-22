export const PICKED_FILE_READ_ERROR =
  "That photo could not be read from your phone. Please choose the photo again.";

/** Copy picker files into memory before the input is cleared. Android Chrome revokes the original File after reset. */
export async function clonePickedFile(file: File): Promise<File> {
  try {
    const buffer = await file.arrayBuffer();
    if (buffer.byteLength <= 0) {
      throw new Error(PICKED_FILE_READ_ERROR);
    }
    return new File([buffer], file.name || "photo.jpg", {
      type: file.type,
      lastModified: file.lastModified || Date.now(),
    });
  } catch (err) {
    if (err instanceof Error && err.message === PICKED_FILE_READ_ERROR) throw err;
    throw new Error(PICKED_FILE_READ_ERROR);
  }
}

export async function clonePickedFiles(files: File[]): Promise<File[]> {
  const cloned: File[] = [];
  for (const file of files) {
    cloned.push(await clonePickedFile(file));
  }
  return cloned;
}

export function isPickedFileReadError(err: unknown): boolean {
  return err instanceof Error && err.message === PICKED_FILE_READ_ERROR;
}
