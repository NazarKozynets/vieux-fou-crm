import { useEffect, useId, useRef, useState, type ChangeEvent, type PointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { adminFetch } from '../../shared/api/admin';
import { Button } from '../../shared/ui/controls';
import { isImagePath, maxGalleryImages } from './catalog';
import './product-photos.css';

const maxPhotos = maxGalleryImages + 1;
const inputTypes = ['image/jpeg', 'image/png', 'image/webp', 'image/avif', 'image/gif'];
const maxSourceBytes = 20 * 1024 * 1024;
const maxUploadBytes = 5 * 1024 * 1024;
const maxEdge = 1600;

async function preparePhoto(file: File) {
  if (!inputTypes.includes(file.type) || file.size > maxSourceBytes) {
    throw new Error('Оберіть фото JPG, PNG, WebP, AVIF або GIF розміром до 20 МБ.');
  }

  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Не вдалося підготувати зображення.');
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const photo = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/webp', 0.88));
    if (!photo || photo.type !== 'image/webp' || photo.size > maxUploadBytes) {
      throw new Error('Не вдалося стиснути фото. Спробуйте зображення меншого розміру.');
    }
    return photo;
  } finally {
    bitmap.close();
  }
}

interface Props {
  photos: string[];
  onChange: (photos: string[]) => void;
  onBusyChange: (busy: boolean) => void;
}

interface Gesture {
  pointerId: number;
  from: number;
  to: number;
  x: number;
  y: number;
  grabX: number;
  grabY: number;
  scrollLeft: number;
  startedAt: number;
  mode?: 'reorder' | 'scroll';
}

export function ProductPhotos({ photos, onChange, onBusyChange }: Props) {
  const helpId = useId();
  const fileInput = useRef<HTMLInputElement>(null);
  const uploadButton = useRef<HTMLButtonElement>(null);
  const strip = useRef<HTMLDivElement>(null);
  const request = useRef<AbortController | null>(null);
  const gesture = useRef<Gesture | null>(null);
  const suppressClick = useRef(false);
  const [selected, setSelected] = useState('');
  const [broken, setBroken] = useState('');
  const [activeDrop, setActiveDrop] = useState<{ from: number; to: number; left: number; top: number }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const preview = photos.includes(selected) ? selected : photos[0];
  const previewIndex = photos.indexOf(preview);

  useEffect(() => () => request.current?.abort(), []);

  async function addPhotos(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.currentTarget.files ?? []);
    event.currentTarget.value = '';
    if (!files.length || request.current) return;
    if (photos.length + files.length > maxPhotos) {
      setError(`Можна додати до ${maxPhotos} фото, включно з обкладинкою.`);
      return;
    }

    const pending = new AbortController();
    request.current = pending;
    setBusy(true);
    onBusyChange(true);
    setError('');
    let next = photos;
    try {
      for (const file of files) {
        const data = new FormData();
        data.set('image', await preparePhoto(file), 'photo.webp');
        const { path } = await adminFetch<{ path: string }>('/catalog-images', {
          method: 'POST', body: data, signal: pending.signal,
        });
        if (pending.signal.aborted) return;
        if (!isImagePath(path)) throw new Error('Сервер повернув некоректне посилання на фото.');
        if (!next.includes(path)) {
          next = [...next, path];
          onChange(next);
        }
        setSelected(path);
        setBroken('');
      }
    } catch (problem) {
      if (!pending.signal.aborted) {
        const message = problem instanceof Error && problem.message.startsWith('Оберіть')
          ? problem.message : 'Не вдалося додати фото. Перевірте файл і спробуйте ще раз.';
        setError(message);
      }
    } finally {
      request.current = null;
      if (!pending.signal.aborted) {
        setBusy(false);
        onBusyChange(false);
      }
    }
  }

  function reorder(from: number, to: number) {
    if (busy || from === to || to < 0 || to >= photos.length) return;
    const next = [...photos];
    const [photo] = next.splice(from, 1);
    next.splice(to, 0, photo);
    onChange(next);
    setSelected(photo);
  }

  function beginDrag(event: PointerEvent<HTMLButtonElement>, from: number) {
    if (busy || photos.length < 2 || !event.isPrimary || event.button !== 0) return;
    const thumbnail = event.currentTarget.getBoundingClientRect();
    suppressClick.current = false;
    gesture.current = {
      pointerId: event.pointerId, from, to: from, x: event.clientX, y: event.clientY,
      grabX: event.clientX - thumbnail.left, grabY: event.clientY - thumbnail.top,
      startedAt: event.timeStamp, scrollLeft: strip.current?.scrollLeft ?? 0,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function moveDrag(event: PointerEvent<HTMLButtonElement>) {
    const drag = gesture.current;
    const row = strip.current;
    if (!drag || drag.pointerId !== event.pointerId || !row) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    if (!drag.mode && Math.max(Math.abs(dx), Math.abs(dy)) < 5) return;
    drag.mode ??= event.pointerType === 'touch' && event.timeStamp - drag.startedAt < 220 ? 'scroll' : 'reorder';

    if (drag.mode === 'scroll') {
      row.scrollLeft = drag.scrollLeft - dx;
      return;
    }

    const bounds = row.getBoundingClientRect();
    if (event.clientX > bounds.right - 24) row.scrollLeft += 14;
    else if (event.clientX < bounds.left + 24) row.scrollLeft -= 14;
    const target = document.elementFromPoint(event.clientX, event.clientY)?.closest('[data-photo-index]');
    if (target instanceof HTMLElement && row.contains(target)) drag.to = Number(target.dataset.photoIndex);
    setActiveDrop({
      from: drag.from, to: drag.to,
      left: event.clientX - drag.grabX, top: event.clientY - drag.grabY,
    });
  }

  function endDrag(event: PointerEvent<HTMLButtonElement>, dropped: boolean) {
    const drag = gesture.current;
    if (drag?.pointerId !== event.pointerId) return;
    gesture.current = null;
    setActiveDrop(undefined);
    suppressClick.current = !!drag.mode;
    const bounds = strip.current?.getBoundingClientRect();
    if (dropped && drag.mode === 'reorder' && bounds && event.clientX >= bounds.left &&
        event.clientX <= bounds.right && event.clientY >= bounds.top && event.clientY <= bounds.bottom) {
      reorder(drag.from, drag.to);
    }
  }

  function removeSelected() {
    const next = photos.filter((photo) => photo !== preview);
    onChange(next);
    setSelected(next[Math.min(previewIndex, next.length - 1)] ?? '');
    if (!next.length) uploadButton.current?.focus();
  }

  return (
    <div className="vf-photo-picker" aria-busy={busy}>
      <input ref={fileInput} type="file" hidden multiple accept={inputTypes.join(',')}
        disabled={busy} onChange={(event) => void addPhotos(event)} />
      <Button ref={uploadButton} className="vf-photo-upload" icon="upload"
        disabled={busy || photos.length >= maxPhotos} onClick={() => fileInput.current?.click()}>
        {busy ? 'Завантажуємо…' : 'Додати фото'}
      </Button>
      {error && <p className="vf-photo-error" role="alert">{error}</p>}
      {preview && (
        <>
          <div className="vf-photo-preview">
            <div className="vf-photo-preview-media">
              {preview === broken ? <span>Фото недоступне</span> : (
                <img src={preview} alt={previewIndex === 0 ? 'Обкладинка товару' : `Фото товару ${previewIndex + 1}`}
                  onError={() => setBroken(preview)} />
              )}
            </div>
            <Button className="vf-photo-remove" variant="danger" icon="trash" aria-label="Видалити вибране фото" disabled={busy}
              onClick={removeSelected} />
          </div>
          <div ref={strip} className="vf-photo-strip" role="group" aria-label="Порядок фото" aria-describedby={helpId}>
            {photos.map((photo, index) => (
              <button key={photo} type="button" className="vf-photo-thumb" data-photo-index={index} disabled={busy}
                aria-pressed={photo === preview} aria-label={index === 0 ? 'Фото 1, обкладинка' : `Фото ${index + 1}`}
                data-dragged={activeDrop?.from === index ? '' : undefined}
                data-target={activeDrop?.to === index ? '' : undefined}
                onPointerDown={(event) => beginDrag(event, index)} onPointerMove={moveDrag}
                onPointerUp={(event) => endDrag(event, true)} onPointerCancel={(event) => endDrag(event, false)}
                onLostPointerCapture={(event) => endDrag(event, false)}
                onClick={(event) => {
                  if (!suppressClick.current || event.detail === 0) setSelected(photo);
                  suppressClick.current = false;
                }}
                onKeyDown={(event) => {
                  if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
                  event.preventDefault();
                  const thumbnail = event.currentTarget;
                  reorder(index, index + (event.key === 'ArrowLeft' ? -1 : 1));
                  requestAnimationFrame(() => {
                    if (thumbnail.isConnected) thumbnail.focus();
                  });
                }}>
                <img src={photo} alt="" draggable={false} />
                {index === 0 && <span aria-hidden="true">1</span>}
              </button>
            ))}
          </div>
          <p className="vf-photo-hint" id={helpId}>
            Перше фото — обкладинка. Порядок можна змінити перетягуванням або стрілками.
          </p>
        </>
      )}
      {activeDrop && createPortal(
        <div className="vf-photo-thumb vf-photo-drag-preview" aria-hidden="true"
          style={{ transform: `translate3d(${activeDrop.left}px, ${activeDrop.top}px, 0)` }}>
          <img src={photos[activeDrop.from]} alt="" draggable={false} />
        </div>,
        document.body,
      )}
    </div>
  );
}
