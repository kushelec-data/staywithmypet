import {
  CROP_MAX_INPUT_BYTES,
  CROP_MAX_OUTPUT_BYTES,
  compressImageForUpload,
  cropOutputMimeType,
} from "@/lib/image-crop";

export const PET_PHOTO_MAX_INPUT_BYTES = 25 * 1024 * 1024;
export const PET_PHOTO_ACCEPT =
  "image/jpeg,image/png,image/webp,image/heic,image/heif,image/gif,.jpg,.jpeg,.png,.webp,.heic,.heif,video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov";

const JPEG_MIME = "image/jpeg";
const PNG_MIME = "image/png";
const WEBP_MIME = "image/webp";
const HEIC_MIMES = new Set([
  "image/heic",
  "image/heif",
  "image/heic-sequence",
  "image/heif-sequence",
]);
const VIDEO_MIMES = new Set(["video/mp4", "video/webm", "video/quicktime"]);
const IMAGE_EXTENSIONS = new Set(["jpg", "jpeg", "png", "webp", "heic", "heif"]);
const VIDEO_EXTENSIONS = new Set(["mp4", "webm", "mov"]);

export type SniffedMediaKind = "jpeg" | "png" | "webp" | "heic" | "gif" | "video" | "unknown";

function fileExtension(file: File): string {
  const fromName = file.name.split(".").pop()?.toLowerCase() ?? "";
  return fromName === file.name.toLowerCase() ? "" : fromName;
}

function ascii(bytes: Uint8Array, start: number, length: number): string {
  return String.fromCharCode(...bytes.slice(start, start + length));
}

export function sniffMediaKind(bytes: Uint8Array, file?: Pick<File, "name" | "type">): SniffedMediaKind {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "jpeg";
  }
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    return "png";
  }
  if (bytes.length >= 12 && ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 4) === "WEBP") {
    return "webp";
  }
  if (bytes.length >= 6 && (ascii(bytes, 0, 6) === "GIF87a" || ascii(bytes, 0, 6) === "GIF89a")) {
    return "gif";
  }
  if (bytes.length >= 12 && ascii(bytes, 4, 4) === "ftyp") {
    const brand = ascii(bytes, 8, 4).toLowerCase();
    if (["heic", "heif", "mif1", "msf1", "heix", "hevc", "hevx"].includes(brand)) {
      return "heic";
    }
  }

  const mime = (file?.type || "").toLowerCase();
  if (mime === JPEG_MIME || mime === "image/jpg") return "jpeg";
  if (mime === PNG_MIME) return "png";
  if (mime === WEBP_MIME) return "webp";
  if (HEIC_MIMES.has(mime)) return "heic";
  if (mime === "image/gif") return "gif";
  if (VIDEO_MIMES.has(mime) || mime.startsWith("video/")) return "video";

  const ext = file ? fileExtension(file as File) : "";
  if (ext === "jpg" || ext === "jpeg") return "jpeg";
  if (ext === "png") return "png";
  if (ext === "webp") return "webp";
  if (ext === "heic" || ext === "heif") return "heic";
  if (ext === "gif") return "gif";
  if (VIDEO_EXTENSIONS.has(ext)) return "video";
  return "unknown";
}

export async function sniffFileMediaKind(file: File): Promise<SniffedMediaKind> {
  const buffer = await file.slice(0, 32).arrayBuffer();
  return sniffMediaKind(new Uint8Array(buffer), file);
}

export function isLikelyPetVideoFile(file: File): boolean {
  const mime = (file.type || "").toLowerCase();
  if (VIDEO_MIMES.has(mime) || mime.startsWith("video/")) return true;
  return VIDEO_EXTENSIONS.has(fileExtension(file));
}

export function isLikelyPetImageFile(file: File): boolean {
  if (isLikelyPetVideoFile(file)) return false;
  const mime = (file.type || "").toLowerCase();
  if (
    mime === JPEG_MIME ||
    mime === "image/jpg" ||
    mime === PNG_MIME ||
    mime === WEBP_MIME ||
    HEIC_MIMES.has(mime) ||
    mime === "image/gif"
  ) {
    return true;
  }
  const ext = fileExtension(file);
  if (IMAGE_EXTENSIONS.has(ext) || ext === "gif") return true;
  return !mime || mime === "application/octet-stream";
}

function mimeForKind(kind: SniffedMediaKind): string | null {
  if (kind === "jpeg") return JPEG_MIME;
  if (kind === "png") return PNG_MIME;
  if (kind === "webp") return WEBP_MIME;
  return null;
}

function withMimeType(file: File, mimeType: string, name = file.name): File {
  if (file.type === mimeType && file.name === name) return file;
  return new File([file], name, { type: mimeType, lastModified: file.lastModified });
}

async function loadImageFromFile(file: File): Promise<{ image: HTMLImageElement; revoke: () => void }> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        if (img.naturalWidth <= 0 || img.naturalHeight <= 0) {
          reject(new Error("decode failed"));
          return;
        }
        resolve(img);
      };
      img.onerror = () => reject(new Error("decode failed"));
      img.src = objectUrl;
    });
    return {
      image,
      revoke: () => URL.revokeObjectURL(objectUrl),
    };
  } catch (err) {
    URL.revokeObjectURL(objectUrl);
    throw err;
  }
}

async function decodeFileToJpeg(file: File): Promise<File> {
  const loaded = await loadImageFromFile(file);
  try {
    const blob = await compressImageForUpload(loaded.image, JPEG_MIME, CROP_MAX_INPUT_BYTES);
    const base = file.name.replace(/\.[^.]+$/, "") || "photo";
    return new File([blob], `${base}.jpg`, { type: JPEG_MIME });
  } finally {
    loaded.revoke();
  }
}

async function convertHeicToJpeg(file: File): Promise<File> {
  try {
    return await decodeFileToJpeg(file);
  } catch {
    // Chrome and many Android browsers cannot decode HEIC natively.
  }

  if (typeof window === "undefined") {
    throw new Error("HEIC conversion is only available in the browser.");
  }
  const heicModule = await import("heic2any");
  const heic2any = heicModule.default;
  const converted = await heic2any({
    blob: file,
    toType: JPEG_MIME,
    quality: 0.9,
  });
  const blob = Array.isArray(converted) ? converted[0] : converted;
  if (!blob) {
    throw new Error("This HEIC photo could not be converted. Please choose a JPEG or PNG image.");
  }
  const base = file.name.replace(/\.[^.]+$/, "") || "photo";
  return new File([blob], `${base}.jpg`, { type: JPEG_MIME });
}

async function compressIfNeeded(file: File): Promise<File> {
  if (file.size <= CROP_MAX_INPUT_BYTES) return file;
  const loaded = await loadImageFromFile(file);
  try {
    const mime = cropOutputMimeType(file.type);
    const blob = await compressImageForUpload(loaded.image, mime, CROP_MAX_INPUT_BYTES);
    const ext = mime === PNG_MIME ? "png" : mime === WEBP_MIME ? "webp" : "jpg";
    const base = file.name.replace(/\.[^.]+$/, "") || "photo";
    return new File([blob], `${base}.${ext}`, { type: mime });
  } finally {
    loaded.revoke();
  }
}

export async function compressPetImageForStorage(file: File): Promise<File> {
  const allowed =
    file.type === JPEG_MIME || file.type === PNG_MIME || file.type === WEBP_MIME;
  if (allowed && file.size <= CROP_MAX_OUTPUT_BYTES) {
    return file;
  }

  try {
    const loaded = await loadImageFromFile(file);
    try {
      const mime = cropOutputMimeType(file.type);
      const blob = await compressImageForUpload(loaded.image, mime, CROP_MAX_OUTPUT_BYTES);
      const outputMime = blob.type === PNG_MIME || blob.type === WEBP_MIME ? blob.type : JPEG_MIME;
      const ext = outputMime === PNG_MIME ? "png" : outputMime === WEBP_MIME ? "webp" : "jpg";
      const base = file.name.replace(/\.[^.]+$/, "") || "photo";
      return new File([blob], `${base}.${ext}`, { type: outputMime });
    } finally {
      loaded.revoke();
    }
  } catch {
    throw new Error("Photo could not be loaded. Please try another image.");
  }
}

export async function normalizePetImageFile(file: File): Promise<File> {
  if (file.size <= 0) {
    throw new Error("That photo could not be read. Please choose another image.");
  }
  if (file.size > PET_PHOTO_MAX_INPUT_BYTES) {
    throw new Error("Photo is too large. Choose an image under 25 MB.");
  }

  const kind = await sniffFileMediaKind(file);
  if (kind === "gif") {
    throw new Error("GIF photos are not supported. Please choose a JPEG, PNG, WebP, or HEIC image.");
  }
  if (kind === "video") {
    throw new Error("That file is a video. Please choose a photo, or upload MP4/WebM from the gallery.");
  }
  if (kind === "unknown") {
    throw new Error("Please choose a JPEG, PNG, WebP, or HEIC photo.");
  }

  let next = file;
  if (kind === "heic") {
    try {
      next = await convertHeicToJpeg(file);
    } catch {
      throw new Error("This HEIC photo could not be converted. Please choose a JPEG or PNG image.");
    }
  } else {
    const mime = mimeForKind(kind);
    if (!mime) {
      throw new Error("Please choose a JPEG, PNG, WebP, or HEIC photo.");
    }
    next = withMimeType(file, mime);
  }

  try {
    return await compressIfNeeded(next);
  } catch {
    throw new Error("Photo could not be loaded. Please try another image.");
  }
}

export async function normalizePetVideoFile(file: File): Promise<File> {
  const mime = (file.type || "").toLowerCase();
  if (VIDEO_MIMES.has(mime)) return file;
  const ext = fileExtension(file);
  if (ext === "webm") return withMimeType(file, "video/webm");
  if (ext === "mov") return withMimeType(file, "video/quicktime");
  if (ext === "mp4") return withMimeType(file, "video/mp4");
  if (mime.startsWith("video/")) return file;
  throw new Error("Videos must be MP4, WebM, or MOV.");
}
