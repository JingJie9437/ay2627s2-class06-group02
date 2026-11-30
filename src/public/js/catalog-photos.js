/* global QNextAuth */
'use strict';
(() => {
  const url = (kind, id) => `/api/catalog-photos/${kind}/${id}`;
  function thumbnail(kind, id, label) {
    const circle = document.createElement('span');
    circle.className = 'catalog-photo';
    circle.setAttribute('aria-hidden', 'true');
    const fallback = document.createElement('span');
    fallback.textContent =
      kind === 'services'
        ? '✚'
        : label
            .replace(/^dr\.?\s+/i, '')
            .trim()
            .split(/\s+/)
            .slice(0, 2)
            .map((x) => x[0])
            .join('')
            .toUpperCase();
    circle.append(fallback);
    const image = document.createElement('img');
    image.alt = '';
    image.hidden = true;
    image.onload = () => {
      image.hidden = false;
      fallback.hidden = true;
    };
    image.onerror = () => {
      image.hidden = true;
      fallback.hidden = false;
    };
    image.src = url(kind, id);
    circle.append(image);
    return circle;
  }
  function editor(form, kind) {
    const field = document.createElement('div');
    field.className = 'form-field catalog-photo-editor';
    const label = document.createElement('label');
    label.htmlFor = 'catalogPhotoFile';
    label.textContent = kind === 'doctors' ? 'Doctor photo (optional)' : 'Service photo (optional)';
    const image = document.createElement('img');
    image.className = 'catalog-photo-preview';
    image.alt = 'Photo preview';
    image.hidden = true;
    const input = document.createElement('input');
    input.type = 'file';
    input.id = 'catalogPhotoFile';
    input.accept = 'image/jpeg,image/png,image/webp';
    const hint = document.createElement('small');
    hint.textContent = 'JPG, PNG or WebP, up to 5 MB. The centre is cropped into a circle.';
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.textContent = 'Remove Photo';
    remove.className = 'btn-secondary';
    remove.hidden = true;
    const status = document.createElement('p');
    status.setAttribute('role', 'status');
    status.id = 'catalogPhotoStatus';
    field.append(label, image, input, hint, remove, status);
    form.querySelector('.form-actions').before(field);
    let pending = null,
      removed = false,
      objectUrl = null,
      epoch = 0,
      preparing = false;
    function release() {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      objectUrl = null;
    }
    function reset() {
      epoch++;
      release();
      pending = null;
      removed = false;
      preparing = false;
      input.value = '';
      input.setCustomValidity('');
      image.hidden = true;
      image.removeAttribute('src');
      remove.hidden = true;
      status.textContent = '';
    }
    function load(id) {
      reset();
      if (id) {
        image.onload = () => {
          image.hidden = false;
          remove.hidden = false;
        };
        image.onerror = () => {
          image.hidden = true;
          remove.hidden = true;
        };
        image.src = url(kind, id) + '?v=' + Date.now();
      }
    }
    input.addEventListener('change', async () => {
      const file = input.files[0];
      if (!file) return;
      const current = ++epoch;
      release();
      pending = null;
      removed = false;
      input.setCustomValidity('Preparing photo.');
      preparing = true;
      let bitmap;
      try {
        if (
          !['image/jpeg', 'image/png', 'image/webp'].includes(file.type) ||
          !file.size ||
          file.size > 5 * 1024 * 1024
        )
          throw Error('Choose a JPG, PNG or WebP image up to 5 MB.');
        bitmap = await createImageBitmap(file);
        if (bitmap.width > 8192 || bitmap.height > 8192 || bitmap.width * bitmap.height > 40000000)
          throw Error('Choose an image smaller than 8192 pixels per side and 40 megapixels.');
        const canvas = document.createElement('canvas');
        canvas.width = 512;
        canvas.height = 512;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, 512, 512);
        const size = Math.min(bitmap.width, bitmap.height);
        ctx.drawImage(
          bitmap,
          (bitmap.width - size) / 2,
          (bitmap.height - size) / 2,
          size,
          size,
          0,
          0,
          512,
          512,
        );
        const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85));
        if (!blob || blob.size > 512 * 1024)
          throw Error('Unable to prepare photo. Choose a smaller image.');
        if (current !== epoch) return;
        pending = blob;
        objectUrl = URL.createObjectURL(blob);
        image.onload = () => {
          image.hidden = false;
        };
        image.onerror = () => {
          image.hidden = true;
        };
        image.src = objectUrl;
        remove.hidden = false;
        status.textContent = 'Photo ready. Save the record to apply it.';
        input.setCustomValidity('');
      } catch (error) {
        if (current === epoch) {
          input.value = '';
          input.setCustomValidity(error.message);
          image.hidden = true;
          status.textContent = error.message;
        }
      } finally {
        bitmap?.close();
        if (current === epoch) preparing = false;
      }
    });
    remove.addEventListener('click', () => {
      epoch++;
      release();
      pending = null;
      removed = true;
      preparing = false;
      input.value = '';
      input.setCustomValidity('');
      image.hidden = true;
      remove.hidden = true;
      status.textContent = 'Photo will be removed when you save the record.';
    });
    form.closest('dialog').addEventListener('close', reset);
    async function save(id) {
      if (preparing || !input.checkValidity())
        throw Error(input.validationMessage || 'Wait for the photo to finish preparing.');
      if (!pending && !removed) return;
      const response = await QNextAuth.authFetch(
        url(kind, id),
        pending
          ? { method: 'PUT', headers: { 'Content-Type': 'image/jpeg' }, body: pending }
          : { method: 'DELETE' },
      );
      const body = await response.json().catch(() => ({}));
      if (!response.ok)
        throw Error(
          'Record saved, but the photo was not saved. ' +
            (body.error || 'Please retry Save Changes.'),
        );
      pending = null;
      removed = false;
    }
    return { load, save };
  }
  window.QNextCatalogPhotos = { thumbnail, editor };
})();
