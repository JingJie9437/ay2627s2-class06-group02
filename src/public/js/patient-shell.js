/* global QNextAuth */
'use strict';

(() => {
  if (!QNextAuth.guardPage(['PATIENT'])) return;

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
      const birth = document.getElementById('profileDateOfBirth');
      if (birth)
        birth.value = user.dateOfBirth
          ? new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Singapore' }).format(
              new Date(`${user.dateOfBirth}T12:00:00+08:00`),
            )
          : 'Not provided';
      const language = document.getElementById('profileLanguage');
      if (language)
        language.value =
          { en: 'English', zh: 'Chinese', ms: 'Malay', ta: 'Tamil' }[user.preferredLanguage] ||
          user.preferredLanguage ||
          'Not provided';
    })
    .catch(() => {
      // Existing page status messages handle connection and session failures.
    });

  window.addEventListener('qnext:profile-updated', (event) => renderAccount(event.detail));
})();
