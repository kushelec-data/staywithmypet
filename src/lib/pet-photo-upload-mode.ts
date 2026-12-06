export type PetPhotoUploadMode = "immediate" | "local" | "dropped";

/**
 * The cropper runs only for an immediate save (pet id, or an explicit
 * upload-before-id path) or for pending files. Anything else drops the file.
 */
export function resolvePetPhotoUploadMode(input: {
  petId?: string | null;
  hasUploadHandler: boolean;
  hasPendingHandler: boolean;
  uploadBeforePetId?: boolean;
}): PetPhotoUploadMode {
  const immediate =
    input.hasUploadHandler && (Boolean(input.petId) || input.uploadBeforePetId === true);
  if (immediate) return "immediate";
  if (input.hasPendingHandler) return "local";
  return "dropped";
}
