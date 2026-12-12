import { useLayoutEffect, useRef, useState } from 'react';
import { Button, Icon, Input } from '../../shared/ui/controls';
import { isImagePath, maxGalleryImages, maxImagePathLength } from './catalog';

interface Props {
  fieldId: string;
  image?: string;
  images?: string[];
}

function PhotoPreview({ path, empty }: { path: string; empty: string }) {
  const [unavailable, setUnavailable] = useState(false);
  if (isImagePath(path) && !unavailable) {
    return <img src={path} alt="" onError={() => setUnavailable(true)} />;
  }

  return (
    <>
      <Icon name={unavailable ? 'warning' : 'plus'} />
      <span>{unavailable ? 'Фото недоступне' : empty}</span>
    </>
  );
}

export function ProductPhotos({ fieldId, image = '', images = [] }: Props) {
  const [cover, setCover] = useState(image);
  const [gallery, setGallery] = useState(() => images.map((path, id) => ({ id, path })));
  const details = useRef<HTMLDetailsElement>(null);
  const nextId = useRef(images.length);
  const pendingFocus = useRef<string | null>(null);
  const coverId = `${fieldId}-image`;
  const addId = `${fieldId}-add-photo`;
  const galleryId = (id: number) => `${fieldId}-gallery-${id}`;

  function editPath(pathId: string) {
    if (details.current) details.current.open = true;
    document.getElementById(pathId)?.focus();
  }

  useLayoutEffect(() => {
    if (!pendingFocus.current) return;
    document.getElementById(pendingFocus.current)?.focus();
    pendingFocus.current = null;
  }, [gallery]);

  function addPath() {
    if (gallery.length >= maxGalleryImages) return;
    const id = nextId.current++;
    pendingFocus.current = galleryId(id);
    if (details.current) details.current.open = true;
    setGallery((current) => [...current, { id, path: '' }]);
  }

  function removePath(index: number) {
    const { id } = gallery[index];
    const adjacentPhoto = gallery[index + 1] ?? gallery[index - 1];
    pendingFocus.current = adjacentPhoto ? galleryId(adjacentPhoto.id) : addId;
    setGallery((current) => current.filter((photo) => photo.id !== id));
  }

  const trimmedCover = cover.trim();
  return (
    <>
      <div className="vf-product-photos">
        <Button type="button" variant="quiet" className="vf-product-photo"
          aria-label={trimmedCover ? 'Змінити обкладинку' : 'Додати обкладинку'}
          onClick={() => editPath(coverId)}>
          <PhotoPreview key={trimmedCover} path={trimmedCover}
            empty={trimmedCover ? 'Перевірити шлях' : 'Додати обкладинку'} />
        </Button>
        {gallery.map(({ id, path }, index) => (
          <Button key={id} type="button" variant="quiet" className="vf-product-photo"
            aria-label={`Змінити фото ${index + 1}`}
            onClick={() => editPath(galleryId(id))}>
            <PhotoPreview key={path.trim()} path={path.trim()} empty={`Шлях до фото ${index + 1}`} />
          </Button>
        ))}
        {gallery.length < maxGalleryImages && (
          <Button id={addId} type="button" variant="quiet"
            className="vf-product-photo vf-product-photo-add" onClick={addPath}>
            <span className="vf-product-photo-add-mark" aria-hidden="true" />
            <span>Додати фото<br />до галереї</span>
          </Button>
        )}
      </div>
      <details ref={details} className="vf-product-photo-paths">
        <summary className="vf-summary">Шляхи до фото <Icon name="chevron" /></summary>
        <div className="vf-product-field">
          <label htmlFor={coverId}>Шлях до обкладинки</label>
          <Input id={coverId} name="image" value={cover} onChange={(event) => setCover(event.target.value)}
            placeholder="/images/item.webp" autoCapitalize="off" spellCheck={false}
            maxLength={maxImagePathLength} required />
        </div>
        {gallery.map(({ id, path }, index) => (
          <div key={id} className="vf-product-photo-path">
            <div className="vf-product-field">
              <label htmlFor={galleryId(id)}>{`Шлях до фото ${index + 1}`}</label>
              <Input id={galleryId(id)} name="images" value={path}
                onChange={(event) => {
                  const value = event.target.value;
                  setGallery((current) => current.map((photo) => photo.id === id ? { id, path: value } : photo));
                }}
                placeholder="/images/item.webp" autoCapitalize="off" spellCheck={false}
                maxLength={maxImagePathLength} />
            </div>
            <Button type="button" variant="quiet" icon="close" aria-label={`Видалити фото ${index + 1}`}
              onClick={() => removePath(index)} />
          </div>
        ))}
      </details>
    </>
  );
}
