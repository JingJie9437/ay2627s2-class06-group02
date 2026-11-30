/* global QNextAuth */
'use strict';

(() => {
  if (!QNextAuth.guardPage(['PATIENT'])) return;
  const initials = document.getElementById('patientHeaderInitials');
  const photo = document.createElement('img');
  photo.id = 'patientHeaderPhoto';
  photo.className = 'patient-account-avatar patient-header-photo';
  photo.alt = '';
  photo.hidden = true;
  initials.before(photo);
  let photoRevision = 0;
  let activePhoto = null;

  function renderPhoto(url) {
    activePhoto = url === '/api/patients/me/photo' ? url : null;
    photo.hidden = true;
    initials.hidden = false;
    if (!activePhoto) {
      photo.removeAttribute('src');
      return;
    }
    photo.src = `${activePhoto}?v=${Date.now()}`;
  }
  photo.addEventListener('load', () => {
    if (!activePhoto || !photo.getAttribute('src')) return;
    photo.hidden = false;
    initials.hidden = true;
  });
  photo.addEventListener('error', () => {
    photo.hidden = true;
    initials.hidden = false;
  });

  function renderAccount(user) {
    const name = user.fullName || 'My Account';
    document.getElementById('patientHeaderName').textContent = name;
    const words = name.trim().split(/\s+/).filter(Boolean);
    document.getElementById('patientHeaderInitials').textContent = [words[0], words.at(-1)]
      .filter((word, index) => word && (index === 0 || words.length > 1))
      .map((word) => [...word][0])
      .join('')
      .toUpperCase();
  }

  const stored = QNextAuth.getStoredUser();
  if (stored) renderAccount(stored);
  document.querySelector('[data-shell-logout]')?.addEventListener('click', QNextAuth.logout);

  function refreshClinicDate() {
    const now = new Date();
    document.querySelectorAll('[data-clinic-date]').forEach((label) => {
      label.dateTime = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Singapore' }).format(now);
      label.textContent = new Intl.DateTimeFormat('en-SG', {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
        timeZone: 'Asia/Singapore',
      }).format(now);
    });
  }
  refreshClinicDate();
  window.addEventListener('focus', refreshClinicDate);

  QNextAuth.authFetch('/api/auth/me')
    .then(async (response) => {
      if (!response.ok) return;
      const user = await response.json();
      renderAccount(user);
    })
    .catch(() => {
      // Existing page status messages handle connection and session failures.
    });

  window.addEventListener('qnext:profile-updated', (event) => renderAccount(event.detail));
  window.addEventListener('qnext:photo-updated', (event) => {
    photoRevision++;
    renderPhoto(event.detail.photoUrl);
  });
  const revision = photoRevision;
  QNextAuth.authFetch('/api/patients/me', { cache: 'no-store' })
    .then(async (response) => {
      if (!response.ok) return;
      const profile = await response.json();
      if (revision === photoRevision) renderPhoto(profile.photoUrl);
    })
    .catch(() => {
      /* The initials remain available when the photo cannot load. */
    });
})();
