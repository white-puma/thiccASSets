import { ChevronLeft, ChevronRight, Download, EllipsisVertical, FileText, X } from 'lucide-react';
import { Dialog as RadixDialog } from 'radix-ui';
import { type ReactNode, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  type Asset,
  type AssetFile,
  FILE_KINDS,
  type FileKind,
  type FileSize,
  updateFileSchema,
} from '../../shared/schemas.ts';
import { api } from '../lib/api.ts';
import { useClock } from '../lib/clock.ts';
import { errorText, useForm } from '../lib/form.ts';
import { refresh } from '../lib/queries.ts';
import { formatBytes } from '../lib/regional.ts';
import { useHousehold } from './Shell.tsx';
import {
  Button,
  type Confirmation,
  ConfirmDialog,
  Dialog,
  Menu,
  Notice,
  Panel,
  SelectField,
  TextField,
  useReturnFocus,
  useToast,
} from './ui.tsx';

/** All that this needs to know of an asset. */
type Files = Pick<Asset, 'id' | 'files'>;

/** The address of a photo or document, for a picture or a link. Guests have one of their own. */
export function useFileUrl() {
  const { household, can } = useHousehold();
  const files = can('assets.read') ? 'files' : 'shared/files';
  return (fileId: string, size: FileSize, download = false) =>
    `/api/v1/households/${household.id}/${files}/${fileId}/${size}${download ? '?download=true' : ''}`;
}

// Adding ----------------------------------------------------------------------

/** Sends files one after another, and says at the end which ones the server refused. */
export function useUpload() {
  const { t } = useTranslation();
  const { household } = useHousehold();
  const toast = useToast();
  const stop = useRef<AbortController>(null);
  const [progress, setProgress] = useState<{ done: number; total: number; sent: number } | null>(
    null,
  );

  // Leaving the page does not stop it: whatever was chosen still arrives.
  async function send(assetId: string, files: File[], kind: FileKind) {
    const sending = new AbortController();
    stop.current = sending;
    const failed: { name: string; reason: string }[] = [];
    for (const [done, file] of files.entries()) {
      const show = (sent: number) => setProgress({ done, total: files.length, sent });
      show(0);
      const query = new URLSearchParams({ kind, name: file.name.slice(-200) });
      try {
        await api.upload(
          `/households/${household.id}/assets/${assetId}/files?${query}`,
          file,
          'application/octet-stream',
          { onProgress: show, signal: sending.signal },
        );
        await refresh(['household', household.id, 'asset', assetId]);
      } catch (error) {
        if (sending.signal.aborted) break;
        failed.push({ name: file.name, reason: errorText(error) });
      }
    }
    setProgress(null);
    await refresh(['household', household.id]);
    const [first] = failed;
    if (first) toast(t('files.failed', { count: failed.length, ...first }), 'danger');
  }
  return { send, progress, stop: () => stop.current?.abort() };
}

export function UploadProgress({ upload }: { upload: ReturnType<typeof useUpload> }) {
  const { t } = useTranslation();
  if (!upload.progress) return null;
  const { done, total, sent } = upload.progress;
  return (
    <div className="flex items-center gap-4">
      <div className="grid flex-1 gap-1.5">
        <progress
          max={total}
          value={done + sent}
          aria-label={t('files.adding')}
          className="w-full accent-brand"
        />
        <p role="status" className="text-sm text-muted">
          {t('files.progress', { number: done + 1, count: total })}
        </p>
      </div>
      <Button look="secondary" onClick={upload.stop}>
        {t('app.cancel')}
      </Button>
    </div>
  );
}

/** Buttons that open the file chooser and, on phones and tablets, the camera. */
export function PickFiles({
  label,
  accept,
  disabled,
  onPick,
}: {
  label: string;
  accept?: string;
  disabled?: boolean;
  onPick: (files: File[]) => void;
}) {
  const { t } = useTranslation();
  const chooser = useRef<HTMLInputElement>(null);
  const camera = useRef<HTMLInputElement>(null);
  const input = {
    type: 'file',
    hidden: true,
    onChange: ({ target }: { target: HTMLInputElement }) => {
      const files = [...(target.files ?? [])];
      // So that choosing the same file again counts as a choice too.
      target.value = '';
      if (files.length > 0) onPick(files);
    },
  } as const;
  return (
    <div className="flex flex-wrap gap-3">
      <input ref={chooser} {...input} multiple {...(accept && { accept })} />
      <input ref={camera} {...input} accept="image/*" capture="environment" />
      <Button
        look="secondary"
        className="pointer-fine:hidden"
        disabled={disabled}
        onClick={() => camera.current?.click()}
      >
        {t('files.takePhoto')}
      </Button>
      <Button look="secondary" disabled={disabled} onClick={() => chooser.current?.click()}>
        {label}
      </Button>
    </div>
  );
}

// Named as well, because some computers do not know that these are pictures.
export const PICTURES = 'image/*,.heic,.heif';

// Photos ----------------------------------------------------------------------

export function Photos({ asset, editable }: { asset: Files; editable: boolean }) {
  const { t } = useTranslation();
  const url = useFileUrl();
  const upload = useUpload();
  const [open, setOpen] = useState<number | null>(null);
  const photos = asset.files.filter((file) => file.kind === 'photo');
  if (photos.length === 0 && !editable) return null;
  return (
    <Panel
      title={t('files.photos')}
      action={
        editable && (
          <PickFiles
            label={t('files.addPhotos')}
            accept={PICTURES}
            disabled={upload.progress !== null}
            onPick={(files) => upload.send(asset.id, files, 'photo')}
          />
        )
      }
    >
      <div className="grid gap-4">
        <UploadProgress upload={upload} />
        {photos.length === 0 && !upload.progress && (
          <p className="text-muted">{t('files.noPhotos')}</p>
        )}
        {photos.length > 0 && (
          <ul className="grid grid-cols-4 gap-2 sm:grid-cols-6 md:grid-cols-8">
            {photos.map((photo, index) => (
              <li key={photo.id} className="first:col-span-2 first:row-span-2">
                <button
                  type="button"
                  aria-label={t('files.openPhoto', { number: index + 1, count: photos.length })}
                  onClick={() => setOpen(index)}
                  className="block aspect-square w-full cursor-pointer overflow-hidden rounded-lg bg-sunken"
                >
                  <img src={url(photo.id, 'thumb')} alt="" className="size-full object-cover" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      {open !== null && photos.length > 0 && (
        <PhotoViewer
          asset={asset}
          photos={photos}
          start={open}
          editable={editable}
          onClose={() => setOpen(null)}
        />
      )}
    </Panel>
  );
}

const DARK =
  'grid size-11 shrink-0 cursor-pointer place-items-center rounded-lg bg-black/60 text-white hover:bg-white/20 aria-disabled:cursor-default aria-disabled:opacity-40';

/** The photos side by side across the whole screen, so that a phone can swipe through them. */
function PhotoViewer({
  asset,
  photos,
  start,
  editable,
  onClose,
}: {
  asset: Files;
  photos: AssetFile[];
  start: number;
  editable: boolean;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const { household } = useHousehold();
  const toast = useToast();
  const url = useFileUrl();
  const returnFocus = useReturnFocus();
  const strip = useRef<HTMLUListElement>(null);
  const [shown, setShown] = useState({ id: photos[start]?.id, index: start });
  // The same photo wherever it is in the row by now, or the one in its place when it is deleted.
  const found = photos.findIndex((item) => item.id === shown.id);
  const index = found === -1 ? Math.min(shown.index, photos.length - 1) : found;
  const photo = photos[index] as AssetFile;
  const order = photos.map((item) => item.id).join();

  const show = (next: number, behavior: ScrollBehavior = 'auto') => {
    strip.current?.scrollTo({ left: next * strip.current.clientWidth, behavior });
  };
  // Browsers differ in what they keep in view when a row changes, so that is not left to them.
  // biome-ignore lint/correctness/useExhaustiveDependencies: only for another order, not for a swipe
  useLayoutEffect(() => show(index, 'instant'), [order]);
  const makeFirst = async () => {
    try {
      await api.post(`/households/${household.id}/assets/${asset.id}/files/${photo.id}/first`);
      await refresh(['household', household.id]);
      toast(t('files.isMain'));
    } catch (error) {
      toast(errorText(error), 'danger');
    }
  };
  return (
    <RadixDialog.Root open onOpenChange={(next) => !next && onClose()}>
      <RadixDialog.Portal>
        <RadixDialog.Content
          aria-describedby={undefined}
          className="fixed inset-0 z-50 flex flex-col bg-black text-white"
          {...returnFocus}
          onOpenAutoFocus={(event) => {
            returnFocus.onOpenAutoFocus();
            event.preventDefault();
            strip.current?.focus();
            show(start, 'instant');
          }}
          onKeyDown={(event) => {
            if (event.key === 'ArrowLeft') show(index - 1);
            else if (event.key === 'ArrowRight') show(index + 1);
            else return;
            event.preventDefault();
          }}
        >
          <div className="flex items-center gap-1 p-2 pt-[max(0.5rem,env(safe-area-inset-top))]">
            <RadixDialog.Title className="min-w-0 flex-1 truncate px-2 font-semibold">
              {t('files.photoOf', { number: index + 1, count: photos.length })}
              <span className="font-normal"> · {photo.name}</span>
            </RadixDialog.Title>
            <a
              href={url(photo.id, 'full', true)}
              download
              aria-label={t('files.download')}
              className={DARK}
            >
              <Download aria-hidden className="size-5" />
            </a>
            {editable && (
              <FileMenu
                asset={asset}
                file={photo}
                className={DARK}
                extra={index > 0 ? [{ label: t('files.makeMain'), run: makeFirst }] : []}
                onGone={() => photos.length === 1 && onClose()}
              />
            )}
            <RadixDialog.Close aria-label={t('app.close')} className={DARK}>
              <X aria-hidden className="size-5" />
            </RadixDialog.Close>
          </div>
          <div className="relative min-h-0 flex-1">
            <ul
              ref={strip}
              // biome-ignore lint/a11y/noNoninteractiveTabindex: a keyboard has to be able to scroll it
              tabIndex={0}
              aria-label={t('files.photos')}
              onScroll={({ currentTarget: { scrollLeft, clientWidth } }) => {
                const at = Math.round(scrollLeft / clientWidth);
                setShown({ id: photos[at]?.id, index: at });
              }}
              className="flex h-full snap-x snap-mandatory overflow-x-auto outline-none motion-safe:scroll-smooth"
            >
              {photos.map((item, at) => (
                <li key={item.id} className="h-full w-full shrink-0 snap-center snap-always">
                  <img
                    src={url(item.id, 'view')}
                    alt={item.name}
                    // The ones beside it are ready before anybody swipes.
                    loading={Math.abs(at - index) <= 1 ? 'eager' : 'lazy'}
                    className="size-full object-contain"
                  />
                </li>
              ))}
            </ul>
            {photos.length > 1 && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-between p-2 *:pointer-events-auto">
                <button
                  type="button"
                  aria-label={t('files.previous')}
                  // Not "disabled", which would take the keyboard away from it.
                  aria-disabled={index === 0}
                  onClick={() => show(index - 1)}
                  className={DARK}
                >
                  <ChevronLeft aria-hidden className="size-6" />
                </button>
                <button
                  type="button"
                  aria-label={t('files.next')}
                  aria-disabled={index === photos.length - 1}
                  onClick={() => show(index + 1)}
                  className={DARK}
                >
                  <ChevronRight aria-hidden className="size-6" />
                </button>
              </div>
            )}
          </div>
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
}

// Documents -------------------------------------------------------------------

export function Documents({ asset, editable }: { asset: Files; editable: boolean }) {
  const { t } = useTranslation();
  const clock = useClock();
  const url = useFileUrl();
  const upload = useUpload();
  const id = useId();
  const [adding, setAdding] = useState(false);
  const [kind, setKind] = useState<FileKind>('receipt');
  const documents = asset.files.filter((file) => file.kind !== 'photo');
  if (documents.length === 0 && !editable) return null;
  return (
    <Panel
      title={t('files.documents')}
      action={
        editable && (
          <Button
            look="secondary"
            disabled={upload.progress !== null}
            onClick={() => setAdding(true)}
          >
            {t('files.addDocument')}
          </Button>
        )
      }
    >
      <div className="grid gap-4">
        <UploadProgress upload={upload} />
        {documents.length === 0 && !upload.progress && (
          <p className="text-muted">{t('files.noDocuments')}</p>
        )}
        {documents.length > 0 && (
          <ul className="-my-3 divide-y divide-line">
            {documents.map((file) => (
              <li key={file.id} className="flex items-center gap-3 py-3">
                <Thumb fileId={file.isPicture ? file.id : null}>
                  <FileText aria-hidden className="size-6" />
                </Thumb>
                <div className="grid min-w-0 flex-1 gap-0.5">
                  <a
                    href={url(file.id, 'full')}
                    // The browser saves any other kind, for which it needs no tab.
                    {...((file.isPicture || file.mediaType === 'application/pdf') && {
                      target: '_blank',
                      rel: 'noopener',
                    })}
                    className="font-semibold text-brand-ink underline wrap-anywhere"
                  >
                    {file.name}
                  </a>
                  <span className="text-sm text-muted">
                    {[
                      t(`files.kinds.${file.kind}`),
                      formatBytes(file.sizeBytes),
                      clock(file.createdAt),
                    ].join(' · ')}
                  </span>
                </div>
                <a
                  href={url(file.id, 'full', true)}
                  download
                  aria-label={t('files.downloadOf', { name: file.name })}
                  className="grid size-11 shrink-0 place-items-center rounded-lg text-muted hover:bg-sunken"
                >
                  <Download aria-hidden className="size-5" />
                </a>
                {editable && (
                  <FileMenu
                    asset={asset}
                    file={file}
                    className="grid size-11 shrink-0 cursor-pointer place-items-center rounded-lg text-muted hover:bg-sunken"
                  />
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
      <Dialog
        open={adding}
        onClose={() => setAdding(false)}
        title={t('files.addDocument')}
        text={t('files.addDocumentText')}
      >
        <KindSelect id={`${id}-kind`} value={kind} onChange={setKind} />
        <PickFiles
          label={t('files.choose')}
          onPick={(files) => {
            setAdding(false);
            void upload.send(asset.id, files, kind);
          }}
        />
      </Dialog>
    </Panel>
  );
}

function KindSelect({
  id,
  value,
  photo = false,
  onChange,
}: {
  id: string;
  value: FileKind;
  /** Whether it can be a photo of the asset, too. */
  photo?: boolean;
  onChange: (kind: FileKind) => void;
}) {
  const { t } = useTranslation();
  return (
    <SelectField
      id={id}
      label={t('files.kind')}
      value={value}
      onChange={(event) => onChange(event.target.value as FileKind)}
    >
      {FILE_KINDS.filter((kind) => photo || kind !== 'photo').map((kind) => (
        <option key={kind} value={kind}>
          {t(`files.kinds.${kind}`)}
        </option>
      ))}
    </SelectField>
  );
}

// Both ------------------------------------------------------------------------

function FileMenu({
  asset,
  file,
  className,
  extra = [],
  onGone,
}: {
  asset: Files;
  file: AssetFile;
  className: string;
  extra?: { label: string; run: () => unknown }[];
  /** Runs before this file leaves the list it is shown in. */
  onGone?: () => void;
}) {
  const { t } = useTranslation();
  const { household } = useHousehold();
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const [confirming, setConfirming] = useState<Confirmation | null>(null);
  const path = `/households/${household.id}/assets/${asset.id}/files/${file.id}`;
  const askDelete = () =>
    setConfirming({
      title: t('files.deleteTitle', { name: file.name }),
      text: t('files.deleteText'),
      action: t('app.delete'),
      danger: true,
      run: async () => {
        await api.delete(path);
        onGone?.();
        await refresh(['household', household.id]);
        toast(t('files.deleted', { name: file.name }));
      },
    });
  return (
    <>
      <Menu
        label={t('files.actionsFor', { name: file.name })}
        className={className}
        items={[
          ...extra,
          { label: t('files.edit'), run: () => setEditing(true) },
          { label: t('app.delete'), run: askDelete },
        ]}
      >
        <EllipsisVertical aria-hidden className="size-5" />
      </Menu>
      <Dialog open={editing} onClose={() => setEditing(false)} title={t('files.edit')}>
        <FileForm
          file={file}
          save={async (values) => {
            await api.put(path, values);
            setEditing(false);
            if ((values.kind === 'photo') !== (file.kind === 'photo')) onGone?.();
            await refresh(['household', household.id]);
            toast(t('app.saved'));
          }}
        />
      </Dialog>
      <ConfirmDialog request={confirming} onClose={() => setConfirming(null)} />
    </>
  );
}

function FileForm({
  file,
  save,
}: {
  file: AssetFile;
  save: (values: { kind: FileKind; name: string }) => Promise<void>;
}) {
  const { t } = useTranslation();
  const form = useForm({
    schema: updateFileSchema,
    initial: { name: file.name, kind: file.kind },
    onSubmit: save,
  });
  return (
    <form onSubmit={form.submit} noValidate className="grid gap-4">
      {form.failure && <Notice tone="danger">{form.failure}</Notice>}
      <TextField autoComplete="off" label={t('files.name')} {...form.field('name')} />
      <KindSelect
        id={form.field('kind').id}
        value={form.values.kind}
        photo={file.isPicture}
        onChange={(kind) => form.set({ kind })}
      />
      <Button type="submit" busy={form.busy} className="justify-self-end">
        {t('app.save')}
      </Button>
    </form>
  );
}

/** A small square picture, or an icon where there is none. */
export function Thumb({ fileId, children }: { fileId: string | null; children: ReactNode }) {
  const url = useFileUrl();
  return (
    <span className="grid size-12 shrink-0 place-items-center overflow-hidden rounded-lg bg-sunken text-muted">
      {fileId ? (
        <img src={url(fileId, 'thumb')} alt="" loading="lazy" className="size-full object-cover" />
      ) : (
        children
      )}
    </span>
  );
}

/** A photo that was chosen but not sent yet. Not every browser can show every kind. */
export function ChosenPhoto({ file, onRemove }: { file: File; onRemove: () => void }) {
  const { t } = useTranslation();
  const canvas = useRef<HTMLCanvasElement>(null);
  const [shown, setShown] = useState(true);
  useEffect(() => {
    let gone = false;
    // Drawn small, because ten photos at full size are a lot for a phone to keep.
    createImageBitmap(file, { resizeWidth: 256 }).then(
      (picture) => {
        if (!gone && canvas.current) {
          canvas.current.width = picture.width;
          canvas.current.height = picture.height;
          canvas.current.getContext('2d')?.drawImage(picture, 0, 0);
        }
        picture.close();
      },
      () => !gone && setShown(false),
    );
    return () => {
      gone = true;
    };
  }, [file]);
  return (
    <li className="relative grid size-24 place-items-center overflow-hidden rounded-lg bg-sunken">
      {shown ? (
        <canvas ref={canvas} role="img" aria-label={file.name} className="size-full object-cover" />
      ) : (
        <span className="p-2 text-center text-xs wrap-anywhere">{file.name}</span>
      )}
      <button
        type="button"
        aria-label={t('files.remove', { name: file.name })}
        onClick={onRemove}
        className="absolute top-1 right-1 grid size-8 cursor-pointer place-items-center rounded-full bg-black/60 text-white hover:bg-black"
      >
        <X aria-hidden className="size-4" />
      </button>
    </li>
  );
}
