"use client";

import { PhotoCropModal } from "@/components/media/PhotoCropModal";
import { PositionedPhoto } from "@/components/media/PositionedPhoto";
import { isCropSupportedImageFile, validateCropSourceFile } from "@/lib/image-crop";
import {
  compressPetImageForStorage,
  isLikelyPetImageFile,
  isLikelyPetVideoFile,
  normalizePetImageFile,
  normalizePetVideoFile,
  PET_PHOTO_ACCEPT,
} from "@/lib/pet-image-file";
import { MAX_PET_PHOTOS } from "@/lib/pet-photos";
import {
  DEFAULT_PHOTO_POSITION,
  normalizePhotoPosition,
  type PhotoCropSaveResult,
  type PhotoObjectPosition,
} from "@/lib/photo-position";
import { useLanguage } from "@/context/LanguageContext";
import { resolvePetPhotoUploadMode } from "@/lib/pet-photo-upload-mode";
import { clonePickedFiles, isPickedFileReadError } from "@/lib/picked-file";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";

export type ExistingPetPhotoItem = {
  id: string;
  url: string;
  isPrimary: boolean;
  mediaType: "image" | "video";
  position?: PhotoObjectPosition;
};

type UploadStatus = "uploading" | "saved" | "failed";

type PendingUploadItem = {
  localId: string;
  previewUrl: string;
  file: File;
  status: UploadStatus;
  error?: string;
};

type PetPhotoUploadProps = {
  petId?: string | null;
  /**
   * Open the cropper and call onUploadPhoto before a pet id exists.
   * The caller creates the pet from the cropped file.
   */
  uploadBeforePetId?: boolean;
  disabled?: boolean;
  uploadDisabledMessage?: string;
  existingPhotos?: ExistingPetPhotoItem[];
  /** Local files for new pets before a profile exists. */
  pendingFiles?: File[];
  pendingPhotoPositions?: PhotoObjectPosition[];
  onPendingFilesChange?: (files: File[], positions: PhotoObjectPosition[]) => void;
  onUploadPhoto?: (file: File, position?: PhotoObjectPosition) => Promise<void>;
  onReplaceExistingPhoto?: (
    photoId: string,
    file: File,
    position?: PhotoObjectPosition,
  ) => Promise<void>;
  onRemoveExistingPhoto?: (photoId: string) => Promise<void>;
  onSetPrimaryExistingPhoto?: (photoId: string) => Promise<void>;
  existingPhotoBusy?: boolean;
};

type CropSession = {
  file?: File;
  url?: string;
  replaceIndex?: number;
  replaceExistingId?: string;
} | null;

function StarIcon({ filled }: { filled: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={`h-4 w-4 ${filled ? "fill-brand-teal text-brand-teal" : "fill-none text-foreground/80"}`}
      aria-hidden
    >
      <path
        d="M12 2.5l2.86 5.8 6.4.93-4.63 4.52 1.09 6.37L12 17.77l-5.72 3.01 1.09-6.37-4.63-4.52 6.4-.93L12 2.5Z"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function UploadStatusBadge({ status, errorLabel }: { status: UploadStatus; errorLabel?: string }) {
  const { t } = useLanguage();
  const copy = t.account.petsPage;

  if (status === "uploading") {
    return (
      <span className="absolute inset-x-2 bottom-2 rounded-lg bg-black/65 px-2 py-1 text-center text-[0.65rem] font-semibold text-white">
        {copy.photoUploading}
      </span>
    );
  }

  if (status === "failed") {
    return (
      <span
        className="absolute inset-x-2 bottom-2 rounded-lg bg-brand-pink/90 px-2 py-1 text-center text-[0.65rem] font-semibold text-white"
        title={errorLabel}
      >
        {errorLabel || copy.photoUploadFailed}
      </span>
    );
  }

  return (
    <span className="absolute inset-x-2 bottom-2 rounded-lg bg-brand-teal/90 px-2 py-1 text-center text-[0.65rem] font-semibold text-white">
      {copy.photoSaved}
    </span>
  );
}

export function PetPhotoUpload({
  petId,
  uploadBeforePetId = false,
  disabled,
  uploadDisabledMessage,
  existingPhotos = [],
  pendingFiles = [],
  pendingPhotoPositions = [],
  onPendingFilesChange,
  onUploadPhoto,
  onReplaceExistingPhoto,
  onRemoveExistingPhoto,
  onSetPrimaryExistingPhoto,
  existingPhotoBusy = false,
}: PetPhotoUploadProps) {
  const { t } = useLanguage();
  const pathname = usePathname();
  const copy = t.account.petsPage;
  const inputRef = useRef<HTMLInputElement>(null);
  const pendingImagesRef = useRef<File[]>([]);
  const cropPathnameRef = useRef<string | null>(null);
  const handlingFilesRef = useRef(false);
  const handleFilesSelectedRef = useRef<(selected: FileList | null) => Promise<void>>(
    async () => undefined,
  );
  const [localPreviews, setLocalPreviews] = useState<string[]>([]);
  const [pickError, setPickError] = useState<string | null>(null);
  const [cropSession, setCropSession] = useState<CropSession>(null);
  const [cropSaving, setCropSaving] = useState(false);
  const [removingExistingId, setRemovingExistingId] = useState<string | null>(null);
  const [settingPrimaryId, setSettingPrimaryId] = useState<string | null>(null);
  const [pendingUploads, setPendingUploads] = useState<PendingUploadItem[]>([]);
  const [activeUploadCount, setActiveUploadCount] = useState(0);
  const [preparingPhotos, setPreparingPhotos] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<{ current: number; total: number } | null>(
    null,
  );
  const existingPhotoCountRef = useRef(existingPhotos.length);

  const uploadMode = resolvePetPhotoUploadMode({
    petId,
    hasUploadHandler: Boolean(onUploadPhoto),
    hasPendingHandler: Boolean(onPendingFilesChange),
    uploadBeforePetId,
  });
  const immediateSaveEnabled = uploadMode === "immediate";
  const localModeEnabled = uploadMode === "local";
  const pendingUploadCount = pendingUploads.filter((item) => item.status !== "saved").length;
  const totalCount = existingPhotos.length + pendingFiles.length + pendingUploadCount;
  const slotsLeft = MAX_PET_PHOTOS - totalCount;
  const busy =
    disabled ||
    cropSaving ||
    existingPhotoBusy ||
    preparingPhotos ||
    activeUploadCount > 0 ||
    Boolean(removingExistingId) ||
    Boolean(settingPrimaryId);
  const canDeleteExisting = totalCount > 1;
  const canDeleteLocal = totalCount > 1;

  function dismissCropSession() {
    pendingImagesRef.current = [];
    setCropSession(null);
    cropPathnameRef.current = null;
  }

  useEffect(() => {
    if (cropSession) {
      if (!cropPathnameRef.current) cropPathnameRef.current = pathname;
    } else {
      cropPathnameRef.current = null;
    }
  }, [cropSession, pathname]);

  useEffect(() => {
    if (!cropSession || !cropPathnameRef.current) return;
    if (pathname !== cropPathnameRef.current) {
      dismissCropSession();
    }
  }, [pathname, cropSession]);

  useEffect(() => {
    return () => {
      pendingImagesRef.current = [];
      cropPathnameRef.current = null;
    };
  }, []);

  useEffect(() => {
    const recoverSelectedFiles = () => {
      const input = inputRef.current;
      if (!input?.files?.length) return;
      void handleFilesSelectedRef.current(input.files);
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") recoverSelectedFiles();
    };

    window.addEventListener("focus", recoverSelectedFiles);
    window.addEventListener("pageshow", recoverSelectedFiles);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("focus", recoverSelectedFiles);
      window.removeEventListener("pageshow", recoverSelectedFiles);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  useEffect(() => {
    if (existingPhotos.length > existingPhotoCountRef.current) {
      setPendingUploads((current) => {
        const saved = current.filter((item) => item.status === "saved");
        saved.forEach((item) => URL.revokeObjectURL(item.previewUrl));
        return current.filter((item) => item.status !== "saved");
      });
    }
    existingPhotoCountRef.current = existingPhotos.length;
  }, [existingPhotos.length]);

  useEffect(() => {
    if (!localModeEnabled) {
      setLocalPreviews((current) => (current.length === 0 ? current : []));
      return;
    }
    const urls = pendingFiles.map((file) => URL.createObjectURL(file));
    setLocalPreviews(urls);
    return () => {
      urls.forEach((url) => URL.revokeObjectURL(url));
    };
  }, [pendingFiles, localModeEnabled]);

  function openNextPendingImage() {
    const next = pendingImagesRef.current.shift();
    if (next) {
      setCropSession({ file: next });
    } else {
      setCropSession(null);
    }
  }

  function updatePendingUpload(localId: string, patch: Partial<PendingUploadItem>) {
    setPendingUploads((current) =>
      current.map((item) => (item.localId === localId ? { ...item, ...patch } : item)),
    );
  }

  function removePendingUpload(localId: string) {
    setPendingUploads((current) => {
      const target = current.find((item) => item.localId === localId);
      if (target) URL.revokeObjectURL(target.previewUrl);
      return current.filter((item) => item.localId !== localId);
    });
  }

  async function uploadFileImmediately(file: File, position?: PhotoObjectPosition) {
    if (!onUploadPhoto || !immediateSaveEnabled) {
      throw new Error(uploadDisabledMessage ?? copy.mediaRequiresPet);
    }

    const localId = crypto.randomUUID();
    const previewUrl = URL.createObjectURL(file);
    setPendingUploads((current) => [
      ...current,
      { localId, previewUrl, file, status: "uploading" },
    ]);
    setActiveUploadCount((count) => count + 1);
    setPickError(null);

    try {
      await onUploadPhoto(file, position);
      updatePendingUpload(localId, { status: "saved" });
    } catch (err) {
      const message = err instanceof Error ? err.message : copy.photoUploadFailed;
      updatePendingUpload(localId, { status: "failed", error: message });
      setPickError(message);
      throw err instanceof Error ? err : new Error(message);
    } finally {
      setActiveUploadCount((count) => Math.max(0, count - 1));
    }
  }

  async function retryUpload(localId: string) {
    const item = pendingUploads.find((entry) => entry.localId === localId);
    if (!item || item.status !== "failed") return;
    removePendingUpload(localId);
    try {
      await uploadFileImmediately(item.file);
    } catch {
      // Failure state and message are already shown on the pending preview.
    }
  }

  function addLocalFile(file: File, position: PhotoObjectPosition = DEFAULT_PHOTO_POSITION) {
    if (!onPendingFilesChange) return;
    const nextFiles = [...pendingFiles, file].slice(0, MAX_PET_PHOTOS - existingPhotos.length);
    const nextPositions = [...pendingPhotoPositions, position].slice(0, nextFiles.length);
    onPendingFilesChange(nextFiles, nextPositions);
  }

  function removeLocalAt(index: number) {
    if (!onPendingFilesChange || !canDeleteLocal) {
      if (!canDeleteLocal) setPickError(copy.cannotDeleteLastPhoto);
      return;
    }
    setPickError(null);
    const nextFiles = pendingFiles.filter((_, i) => i !== index);
    const nextPositions = pendingPhotoPositions.filter((_, i) => i !== index);
    onPendingFilesChange(nextFiles, nextPositions);
  }

  function setLocalPrimary(index: number) {
    if (!onPendingFilesChange || index <= 0 || index >= pendingFiles.length) return;
    const nextFiles = [...pendingFiles];
    const nextPositions = [...pendingPhotoPositions];
    const [picked] = nextFiles.splice(index, 1);
    const [pickedPosition] = nextPositions.splice(index, 1);
    if (!picked) return;
    nextFiles.unshift(picked);
    nextPositions.unshift(pickedPosition ?? DEFAULT_PHOTO_POSITION);
    onPendingFilesChange(nextFiles, nextPositions);
  }

  async function handleFilesSelected(selected: FileList | null) {
    if (!selected?.length) return;
    if (disabled) {
      setPickError(uploadDisabledMessage ?? copy.photoUploadFailed);
      return;
    }
    if (handlingFilesRef.current) return;

    const picked = Array.from(selected);
    handlingFilesRef.current = true;
    setPickError(null);
    setPreparingPhotos(true);
    setUploadProgress(null);

    try {
      const incoming = await clonePickedFiles(picked);
      if (inputRef.current) inputRef.current.value = "";

      const videos = incoming.filter((file) => isLikelyPetVideoFile(file));
      const images = incoming.filter((file) => isLikelyPetImageFile(file));
      const unsupported = incoming.filter(
        (file) => !videos.includes(file) && !images.includes(file),
      );

      if (unsupported.length > 0) {
        setPickError(copy.invalidMediaTypeError);
      }

      const slotsLeftNow = MAX_PET_PHOTOS - totalCount;
      if (slotsLeftNow <= 0) {
        setPickError(copy.maxFilesError.replace("{max}", String(MAX_PET_PHOTOS)));
        return;
      }

      const nextVideos: File[] = [];
      for (const file of videos.slice(0, slotsLeftNow)) {
        try {
          nextVideos.push(await normalizePetVideoFile(file));
        } catch (err) {
          setPickError(err instanceof Error ? err.message : copy.invalidMediaTypeError);
        }
      }

      const validImages: File[] = [];
      for (const file of images) {
        if (nextVideos.length + validImages.length >= slotsLeftNow) break;
        try {
          const normalized = await normalizePetImageFile(file);
          validateCropSourceFile(normalized);
          validImages.push(normalized);
        } catch (err) {
          setPickError(err instanceof Error ? err.message : t.media.openEditorError);
        }
      }

      if (nextVideos.length === 0 && validImages.length === 0) {
        setPickError((current) => current ?? copy.invalidMediaTypeError);
        return;
      }

      if (immediateSaveEnabled) {
        const uploadTotal = nextVideos.length + validImages.length;
        let uploadIndex = 0;
        for (const video of nextVideos) {
          uploadIndex += 1;
          setUploadProgress({ current: uploadIndex, total: uploadTotal });
          try {
            await uploadFileImmediately(video);
          } catch {
            // Failure state and message are already shown on the pending preview.
          }
        }
        for (const image of validImages) {
          uploadIndex += 1;
          setUploadProgress({ current: uploadIndex, total: uploadTotal });
          try {
            const prepared = await compressPetImageForStorage(image);
            await uploadFileImmediately(prepared);
          } catch (err) {
            setPickError(err instanceof Error ? err.message : copy.photoUploadFailed);
          }
        }
      } else if (localModeEnabled) {
        for (const video of nextVideos) {
          addLocalFile(video);
        }
        if (validImages.length > 0) {
          pendingImagesRef.current = [...pendingImagesRef.current, ...validImages];
          if (!cropSession) openNextPendingImage();
        }
      }
    } catch (err) {
      setPickError(
        isPickedFileReadError(err)
          ? copy.photoReadError
          : err instanceof Error
            ? err.message
            : copy.photoReadError,
      );
    } finally {
      handlingFilesRef.current = false;
      setPreparingPhotos(false);
      setUploadProgress(null);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  handleFilesSelectedRef.current = handleFilesSelected;

  async function removeExisting(photoId: string) {
    if (!onRemoveExistingPhoto || disabled || existingPhotoBusy || removingExistingId) return;
    setPickError(null);
    setRemovingExistingId(photoId);
    try {
      await onRemoveExistingPhoto(photoId);
    } catch (err) {
      setPickError(err instanceof Error ? err.message : copy.deletePhotoError);
    } finally {
      setRemovingExistingId(null);
    }
  }

  async function setExistingPrimary(photoId: string) {
    if (!onSetPrimaryExistingPhoto || disabled || existingPhotoBusy || settingPrimaryId) return;
    const photo = existingPhotos.find((item) => item.id === photoId);
    if (!photo || photo.isPrimary) return;
    setPickError(null);
    setSettingPrimaryId(photoId);
    try {
      await onSetPrimaryExistingPhoto(photoId);
    } catch (err) {
      setPickError(err instanceof Error ? err.message : copy.setMainPhotoError);
    } finally {
      setSettingPrimaryId(null);
    }
  }

  function openEditNewFile(index: number) {
    const file = pendingFiles[index];
    if (!file || !isCropSupportedImageFile(file) || disabled || cropSaving) return;
    setPickError(null);
    setCropSession({ file, replaceIndex: index });
  }

  function openEditExistingPhoto(photo: ExistingPetPhotoItem) {
    if (photo.mediaType !== "image" || disabled || cropSaving || !onReplaceExistingPhoto) return;
    setPickError(null);
    setCropSession({ url: photo.url, replaceExistingId: photo.id });
  }

  async function saveCroppedPhoto({ file, position }: PhotoCropSaveResult) {
    const normalizedPosition = normalizePhotoPosition(position);
    setCropSaving(true);
    setPickError(null);
    try {
      if (cropSession?.replaceExistingId && onReplaceExistingPhoto) {
        await onReplaceExistingPhoto(cropSession.replaceExistingId, file, normalizedPosition);
        setCropSession(null);
        return;
      }

      if (typeof cropSession?.replaceIndex === "number" && onPendingFilesChange) {
        const nextFiles = [...pendingFiles];
        const nextPositions = [...pendingPhotoPositions];
        nextFiles[cropSession.replaceIndex] = file;
        nextPositions[cropSession.replaceIndex] = normalizedPosition;
        onPendingFilesChange(nextFiles, nextPositions);
        setCropSession(null);
        if (pendingImagesRef.current.length > 0) openNextPendingImage();
        return;
      }

      if (immediateSaveEnabled) {
        await uploadFileImmediately(file, normalizedPosition);
      } else if (localModeEnabled) {
        addLocalFile(file, normalizedPosition);
      }

      if (pendingImagesRef.current.length > 0) {
        openNextPendingImage();
      } else {
        setCropSession(null);
      }
    } catch (err) {
      setPickError(err instanceof Error ? err.message : t.media.savePhotoError);
    } finally {
      setCropSaving(false);
    }
  }

  const hint = immediateSaveEnabled
    ? copy.galleryHintAutosave
    : copy.galleryHintSaveFirst;

  return (
    <>
      <div className="sm:col-span-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="form-field-label">{copy.photosVideos}</span>
          <span className="text-xs text-muted">
            {totalCount}/{MAX_PET_PHOTOS}
          </span>
        </div>
        <p className="mt-1 text-xs text-muted">{hint}</p>

        {!immediateSaveEnabled && uploadDisabledMessage ? (
          <p className="mt-2 rounded-xl border border-black/8 bg-cream/40 px-3 py-2 text-xs text-muted">
            {uploadDisabledMessage}
          </p>
        ) : null}

        {preparingPhotos ? (
          <p className="mt-2 text-xs font-medium text-brand-teal" role="status">
            {copy.photoPreparing}
          </p>
        ) : null}

        {activeUploadCount > 0 || uploadProgress ? (
          <p className="mt-2 text-xs font-medium text-brand-teal" role="status">
            {uploadProgress && uploadProgress.total > 1
              ? copy.photoUploadProgress
                  .replace("{current}", String(uploadProgress.current))
                  .replace("{total}", String(uploadProgress.total))
              : copy.photoUploading}
          </p>
        ) : null}

        {pickError ? (
          <p className="mt-2 rounded-xl border border-brand-pink/30 bg-brand-pink/10 px-3 py-2 text-sm text-brand-pink" role="alert">
            {pickError}
          </p>
        ) : null}

        {existingPhotos.length > 0 || pendingUploads.length > 0 || localPreviews.length > 0 ? (
          <ul className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
            {existingPhotos.map((photo) => (
              <li
                key={photo.id}
                className={`relative aspect-square overflow-hidden rounded-2xl border ${
                  photo.isPrimary ? "border-brand-teal ring-2 ring-brand-teal/20" : "border-black/5"
                }`}
              >
                {photo.mediaType === "video" ? (
                  <video src={photo.url} className="h-full w-full object-cover" muted playsInline />
                ) : (
                  <PositionedPhoto
                    src={photo.url}
                    alt=""
                    position={photo.position}
                    useAppImage={false}
                    className="block h-full w-full"
                  />
                )}
                {photo.isPrimary ? (
                  <span className="absolute left-2 top-2 rounded-full bg-brand-teal px-2 py-0.5 text-[0.65rem] font-semibold text-white">
                    {copy.mainPhoto}
                  </span>
                ) : null}
                {onSetPrimaryExistingPhoto ? (
                  <button
                    type="button"
                    disabled={busy || photo.isPrimary}
                    onClick={() => void setExistingPrimary(photo.id)}
                    className="absolute right-2 top-2 flex h-8 w-8 items-center justify-center rounded-full bg-surface/95 shadow-sm ring-1 ring-black/5"
                    aria-label={copy.setMainPhoto}
                    title={copy.setMainPhoto}
                  >
                    <StarIcon filled={photo.isPrimary} />
                  </button>
                ) : null}
                {!photo.isPrimary && onRemoveExistingPhoto && canDeleteExisting ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void removeExisting(photo.id)}
                    className="absolute right-2 top-11 flex h-7 min-w-[4.5rem] items-center justify-center rounded-full bg-surface/95 px-2 text-[0.65rem] font-semibold text-brand-pink shadow-sm ring-1 ring-black/5"
                    aria-label={copy.deletePhoto}
                    title={copy.deletePhoto}
                  >
                    {copy.deletePhoto}
                  </button>
                ) : null}
                {photo.mediaType === "image" && onReplaceExistingPhoto ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => openEditExistingPhoto(photo)}
                    className="absolute bottom-2 left-2 rounded-lg bg-surface/95 px-2 py-1 text-[0.65rem] font-semibold text-foreground shadow-sm ring-1 ring-black/5"
                  >
                    {t.media.editPhoto}
                  </button>
                ) : null}
              </li>
            ))}
            {pendingUploads.map((item) => (
              <li
                key={item.localId}
                className="relative aspect-square overflow-hidden rounded-2xl border border-black/5"
              >
                {item.file.type.startsWith("video/") ? (
                  <video src={item.previewUrl} className="h-full w-full object-cover" muted playsInline />
                ) : (
                  <img src={item.previewUrl} alt="" className="h-full w-full object-cover" />
                )}
                <UploadStatusBadge status={item.status} errorLabel={item.error} />
                {item.status === "failed" ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void retryUpload(item.localId)}
                    className="absolute right-2 top-2 rounded-full bg-surface/95 px-2 py-1 text-[0.65rem] font-semibold text-brand-teal shadow-sm ring-1 ring-black/5"
                  >
                    {copy.photoRetry}
                  </button>
                ) : null}
              </li>
            ))}
            {localPreviews.map((src, index) => {
              const isMain = existingPhotos.length === 0 && index === 0;
              return (
                <li
                  key={src}
                  className={`relative aspect-square overflow-hidden rounded-2xl border ${
                    isMain ? "border-brand-teal ring-2 ring-brand-teal/20" : "border-black/5"
                  }`}
                >
                  {pendingFiles[index]?.type.startsWith("video/") ? (
                    <video src={src} className="h-full w-full object-cover" muted playsInline />
                  ) : (
                    <img src={src} alt="" className="h-full w-full object-cover" />
                  )}
                  {isMain ? (
                    <span className="absolute left-2 top-2 rounded-full bg-brand-teal px-2 py-0.5 text-[0.65rem] font-semibold text-white">
                      {copy.mainPhoto}
                    </span>
                  ) : null}
                  <button
                    type="button"
                    disabled={busy || isMain}
                    onClick={() => setLocalPrimary(index)}
                    className="absolute right-2 top-2 flex h-8 w-8 items-center justify-center rounded-full bg-surface/95 shadow-sm ring-1 ring-black/5"
                    aria-label={copy.setMainPhoto}
                    title={copy.setMainPhoto}
                  >
                    <StarIcon filled={isMain} />
                  </button>
                  {canDeleteLocal ? (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => removeLocalAt(index)}
                      className="absolute right-2 top-11 flex h-7 min-w-[4.5rem] items-center justify-center rounded-full bg-surface/95 px-2 text-[0.65rem] font-semibold text-brand-pink shadow-sm ring-1 ring-black/5"
                      aria-label={copy.deletePhoto}
                      title={copy.deletePhoto}
                    >
                      {copy.deletePhoto}
                    </button>
                  ) : null}
                  {pendingFiles[index] && isCropSupportedImageFile(pendingFiles[index]!) ? (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => openEditNewFile(index)}
                      className="absolute bottom-2 left-2 rounded-lg bg-surface/95 px-2 py-1 text-[0.65rem] font-semibold text-foreground shadow-sm ring-1 ring-black/5"
                    >
                      {t.media.editPhoto}
                    </button>
                  ) : null}
                </li>
              );
            })}
          </ul>
        ) : null}

        {slotsLeft > 0 ? (
          <label
            className={`relative mt-3 flex min-h-[120px] flex-col items-center justify-center overflow-hidden rounded-2xl border border-dashed border-black/10 bg-mint/20 px-4 py-6 text-center transition-colors ${
              busy ? "cursor-not-allowed opacity-60" : "cursor-pointer hover:bg-mint/35"
            }`}
          >
            <span className="text-sm font-medium text-brand-teal">{copy.uploadPhotosVideos}</span>
            <span className="mt-1 text-xs text-muted">{copy.uploadHint}</span>
            <input
              ref={inputRef}
              type="file"
              accept={PET_PHOTO_ACCEPT}
              multiple
              disabled={busy}
              className="absolute inset-0 z-10 h-full w-full cursor-pointer opacity-0"
              onChange={(e) => void handleFilesSelected(e.target.files)}
              onInput={(e) => void handleFilesSelected(e.currentTarget.files)}
            />
          </label>
        ) : null}
      </div>

      <PhotoCropModal
        open={Boolean(cropSession)}
        sourceFile={cropSession?.file}
        sourceUrl={cropSession?.url}
        initialPosition={
          cropSession?.replaceExistingId
            ? existingPhotos.find((photo) => photo.id === cropSession.replaceExistingId)?.position
            : typeof cropSession?.replaceIndex === "number"
              ? pendingPhotoPositions[cropSession.replaceIndex]
              : undefined
        }
        shape="rounded-square"
        saving={cropSaving || existingPhotoBusy}
        onClose={() => {
          if (cropSaving || existingPhotoBusy) return;
          dismissCropSession();
        }}
        onSave={saveCroppedPhoto}
      />
    </>
  );
}
