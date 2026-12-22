"use client";

import React, { useRef, useState, useSyncExternalStore } from "react";
import { Camera, ImageOff, ImagePlus, Loader2, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { useToast } from "@/hooks/use-toast";
import { AttachmentViewerModal } from "@/components/attachments/AttachmentViewerModal";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { ASSET_PHOTO_FILE_TYPE } from "@/lib/assets";
import { deleteAttachment, uploadAttachment } from "@/lib/attachment-upload";
import { toUploadJpeg } from "@/lib/image-upload";

export type AssetPhotoItem = { id: number; name: string };

// Phones and tablets get a "Take photo" button that opens the camera.
const COARSE = "(pointer: coarse)";
const subscribeCoarse = (cb: () => void) => {
  const mql = window.matchMedia(COARSE);
  mql.addEventListener("change", cb);
  return () => mql.removeEventListener("change", cb);
};
export const useCoarsePointer = () =>
  useSyncExternalStore(
    subscribeCoarse,
    () => window.matchMedia(COARSE).matches,
    () => false,
  );

/**
 * Taking or choosing photos for one asset: re-encodes each as JPEG, uploads
 * it, and reports progress. `inputs` are the hidden file inputs to render;
 * `openCamera` / `openPicker` open them.
 */
export function useAssetPhotoUpload({
  assetId,
  assetNum,
  onChange,
}: {
  assetId: string;
  assetNum: string;
  onChange: () => void;
}) {
  const { toast } = useToast();
  const cameraRef = useRef<HTMLInputElement>(null);
  const pickRef = useRef<HTMLInputElement>(null);
  const [progress, setProgress] = useState<string | null>(null);

  async function upload(files: File[]) {
    let added = 0;
    try {
      for (const [i, file] of files.entries()) {
        setProgress(files.length > 1 ? `Uploading ${i + 1} of ${files.length}…` : "Uploading…");
        let jpeg: File;
        try {
          jpeg = await toUploadJpeg(file);
        } catch (e) {
          toast({ title: "Photo not added", description: e instanceof Error ? e.message : String(e) });
          continue;
        }
        const named = new File([jpeg], `${assetNum} ${new Date().toISOString().slice(0, 10)}.jpg`, { type: "image/jpeg" });
        const res = await uploadAttachment({
          referenceType: ASSET_PHOTO_FILE_TYPE,
          referenceId: assetId,
          file: named,
          description: `Photo of ${assetNum}`,
        });
        if (!res.ok) {
          toast({ title: "Photo not added", description: res.error });
          break;
        }
        added++;
      }
    } finally {
      setProgress(null);
      if (cameraRef.current) cameraRef.current.value = "";
      if (pickRef.current) pickRef.current.value = "";
      if (added > 0) {
        toast({ title: added === 1 ? "Photo added" : `${added} photos added` });
        onChange();
      }
    }
  }

  const inputs = (
    <>
      <input
        ref={cameraRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={(e) => void upload(Array.from(e.target.files ?? []))}
      />
      <input
        ref={pickRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={(e) => void upload(Array.from(e.target.files ?? []))}
      />
    </>
  );

  return {
    progress,
    setProgress,
    inputs,
    openCamera: () => cameraRef.current?.click(),
    openPicker: () => pickRef.current?.click(),
  };
}

/**
 * An asset's photos: thumbnails to view, and (when allowed) take or upload
 * more, or remove one. Photos are re-encoded as JPEG in the browser first,
 * so a phone's camera shot uploads quickly. The parent owns the list and
 * refreshes it through `onChange`.
 */
export function AssetPhotos({
  assetId,
  assetNum,
  photos,
  canEdit,
  onChange,
  compact = false,
  lockedReason,
}: {
  assetId: string;
  assetNum: string;
  photos: AssetPhotoItem[];
  canEdit: boolean;
  onChange: () => void;
  /** Smaller thumbnails and buttons, for a row in a list. */
  compact?: boolean;
  /** Why photos can't change (shown instead of the buttons). */
  lockedReason?: string;
}) {
  const { toast } = useToast();
  const coarse = useCoarsePointer();
  const { progress, setProgress, inputs, openCamera, openPicker } = useAssetPhotoUpload({ assetId, assetNum, onChange });
  const [viewing, setViewing] = useState<AssetPhotoItem | null>(null);
  const [removing, setRemoving] = useState<AssetPhotoItem | null>(null);

  async function remove(photo: AssetPhotoItem) {
    setProgress("Removing…");
    const error = await deleteAttachment(photo.id);
    setProgress(null);
    if (error) {
      toast({ title: "Photo not removed", description: error });
      return;
    }
    toast({ title: "Photo removed" });
    onChange();
  }

  const thumb = compact ? "size-14" : "size-24";
  const busy = progress !== null;
  const editable = canEdit && !lockedReason;

  return (
    <div className="min-w-0">
      <div className="flex flex-wrap items-center gap-2">
        {photos.map((photo) => (
          <div key={photo.id} className={cn("group relative shrink-0 overflow-hidden rounded-md border bg-muted", thumb)}>
            <button
              type="button"
              onClick={() => setViewing(photo)}
              className="block size-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              aria-label={`View ${photo.name}`}
            >
              {/* Served through the authenticated attachment route; cached a day. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`/api/attachment/${photo.id}`} alt={photo.name} loading="lazy" className="size-full object-cover" />
            </button>
            {editable && (
              <button
                type="button"
                onClick={() => setRemoving(photo)}
                disabled={busy}
                aria-label={`Remove ${photo.name}`}
                className="absolute right-1 top-1 inline-flex size-6 items-center justify-center rounded-full bg-background/90 text-muted-foreground shadow-sm transition hover:text-red-600 sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100"
              >
                <X className="size-3.5" />
              </button>
            )}
          </div>
        ))}

        {photos.length === 0 && !editable && (
          <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
            <ImageOff className="size-3.5" />
            No photo
          </span>
        )}

        {editable && (
          <div className={cn("flex gap-2", compact ? "flex-row" : "flex-wrap")}>
            {coarse && (
              <button
                type="button"
                onClick={openCamera}
                disabled={busy}
                className={cn(
                  "inline-flex flex-col items-center justify-center gap-1 rounded-md border border-dashed bg-background text-[11px] font-medium text-foreground transition hover:bg-muted disabled:opacity-50",
                  thumb,
                )}
              >
                <Camera className={compact ? "size-4" : "size-5"} />
                Take photo
              </button>
            )}
            <button
              type="button"
              onClick={openPicker}
              disabled={busy}
              className={cn(
                "inline-flex flex-col items-center justify-center gap-1 rounded-md border border-dashed bg-background text-[11px] font-medium text-muted-foreground transition hover:bg-muted hover:text-foreground disabled:opacity-50",
                thumb,
              )}
            >
              <ImagePlus className={compact ? "size-4" : "size-5"} />
              {coarse ? "Gallery" : "Add photo"}
            </button>
          </div>
        )}
      </div>

      {progress && (
        <p className="mt-1.5 inline-flex items-center gap-1.5 text-xs text-muted-foreground">
          <Loader2 className="size-3 animate-spin" />
          {progress}
        </p>
      )}
      {lockedReason && canEdit && <p className="mt-1.5 text-xs text-muted-foreground">{lockedReason}</p>}

      {inputs}

      <AttachmentViewerModal
        open={viewing !== null}
        onOpenChange={(open) => !open && setViewing(null)}
        attachment={viewing && { id: viewing.id, description: `Photo of ${assetNum}`, originalName: viewing.name, mimeType: "image/jpeg" }}
      />

      <AlertDialog open={removing !== null} onOpenChange={(open) => !open && setRemoving(null)}>
        <AlertDialogContent className="bg-card">
          <AlertDialogHeader>
            <AlertDialogTitle>Remove this photo?</AlertDialogTitle>
            <AlertDialogDescription>It&apos;s deleted from {assetNum}. You can add another afterwards.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="gap-2">
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => removing && void remove(removing)}
              className="bg-red-700 hover:bg-red-800"
            >
              Remove
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
