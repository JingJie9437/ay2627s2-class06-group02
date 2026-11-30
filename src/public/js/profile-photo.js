/* global QNextAuth */
'use strict';

(() => {
  const byId = (id) => document.getElementById(id);
  const image = byId('profilePhoto');
  const initials = byId('photoInitials');
  const fileInput = byId('photoFile');
  let savedUrl = null;
  let previewUrl = null;
  let pendingPhoto = null;
  let ready = false;
  let busy = false;

  function status(message, error = false) {
    byId('photoStatus').textContent = message;
    byId('photoStatus').dataset.type = error ? 'error' : 'success';
  }
  function buttons() {
    for (const id of ['choosePhoto', 'savePhoto', 'cancelPhoto', 'removePhoto'])
      byId(id).disabled = busy || !ready;
    byId('choosePhoto').textContent = savedUrl ? 'Change Photo' : 'Upload Photo';
    byId('savePhoto').hidden = !pendingPhoto;
    byId('cancelPhoto').hidden = !pendingPhoto;
    byId('removePhoto').hidden = !savedUrl || Boolean(pendingPhoto);
  }
  function display(source) {
    image.hidden = true;
    initials.hidden = false;
    if (!source) {
      image.removeAttribute('src');
      return;
    }
    image.onload = () => {
      image.hidden = false;
      initials.hidden = true;
    };
    image.onerror = () => {
      image.hidden = true;
      initials.hidden = false;
      status('Your photo could not be loaded. You can upload it again.', true);
    };
    image.src = source;
  }
  function clearPreview() {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = null;
    pendingPhoto = null;
    fileInput.value = '';
  }
  function displaySaved() {
    display(savedUrl ? `${savedUrl}?v=${Date.now()}` : null);
  }
  window.QNextProfilePhoto = {
    hasPendingChanges: () => Boolean(pendingPhoto),
    render(profile) {
      savedUrl = profile.photoUrl === '/api/patients/me/photo' ? profile.photoUrl : null;
      const words = (profile.fullName || '').trim().split(/\s+/).filter(Boolean);
      initials.textContent = words.length
        ? [words[0], ...(words.length > 1 ? [words.at(-1)] : [])]
            .map((word) => [...word][0])
            .join('')
            .toUpperCase()
        : 'QN';
      ready = true;
      if (!pendingPhoto) displaySaved();
      buttons();
    },
  };
  byId('choosePhoto').addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', async () => {
    const file = fileInput.files[0];
    if (!file || busy) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      status('Choose a JPG, PNG or WebP image.', true);
      fileInput.value = '';
      return;
    }
    if (!file.size || file.size > 5 * 1024 * 1024) {
      status('Choose an image no larger than 5 MB.', true);
      fileInput.value = '';
      return;
    }
    busy = true;
    buttons();
    status('Preparing your photo...');
    let bitmap;
    try {
      bitmap = await createImageBitmap(file);
      const canvas = document.createElement('canvas');
      canvas.width = 512;
      canvas.height = 512;
      const context = canvas.getContext('2d');
      context.fillStyle = '#ffffff';
      context.fillRect(0, 0, 512, 512);
      const size = Math.min(bitmap.width, bitmap.height);
      context.drawImage(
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
      const prepared = await new Promise((resolve, reject) =>
        canvas.toBlob(
          (blob) => (blob ? resolve(blob) : reject(new Error('Could not prepare image'))),
          'image/jpeg',
          0.85,
        ),
      );
      if (prepared.size > 512 * 1024) throw new Error('Prepared image is too large');
      clearPreview();
      pendingPhoto = prepared;
      previewUrl = URL.createObjectURL(prepared);
      display(previewUrl);
      status('Preview ready. Select Save Photo to update your profile.');
    } catch {
      status('This image could not be opened. Please choose another image.', true);
    } finally {
      bitmap?.close();
      busy = false;
      buttons();
    }
  });
  byId('cancelPhoto').addEventListener('click', () => {
    clearPreview();
    displaySaved();
    buttons();
    status('Photo changes discarded.');
  });

  async function savePhoto(remove = false) {
    if (busy || (!remove && !pendingPhoto)) return;
    busy = true;
    buttons();
    status(remove ? 'Removing photo...' : 'Saving photo...');
    try {
      const options = remove
        ? { method: 'DELETE' }
        : { method: 'PUT', headers: { 'Content-Type': pendingPhoto.type }, body: pendingPhoto };
      const response = await QNextAuth.authFetch('/api/patients/me/photo', options);
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Unable to update your photo.');
      savedUrl = result.photoUrl;
      clearPreview();
      displaySaved();
      window.dispatchEvent(
        new CustomEvent('qnext:photo-updated', { detail: { photoUrl: savedUrl } }),
      );
      status(remove ? 'Profile photo removed.' : 'Profile photo updated.');
    } catch (error) {
      if (error.message !== 'Session expired') status(error.message, true);
    } finally {
      busy = false;
      buttons();
    }
  }
  byId('savePhoto').addEventListener('click', () => savePhoto());
  byId('removePhoto').addEventListener('click', () => savePhoto(true));
  window.addEventListener('pagehide', clearPreview);
})();
