/* global QNextAuth */
'use strict';
(() => {
  const dialog = document.getElementById('deleteAccountDialog');
  const form = document.getElementById('deleteAccountForm');
  const message = document.getElementById('deleteAccountStatus');
  const confirm = document.getElementById('confirmAccountDeletion');
  const cancel = document.getElementById('cancelAccountDeletion');
  let busy = false;
  document.getElementById('deleteAccountButton').addEventListener('click', () => {
    form.reset();
    message.textContent = '';
    dialog.showModal();
  });
  cancel.addEventListener('click', () => dialog.close());
  dialog.addEventListener('cancel', (event) => {
    if (busy) event.preventDefault();
  });
  dialog.addEventListener('close', () => {
    form.reset();
    message.textContent = '';
  });
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (busy) return;
    if (document.getElementById('deleteAccountConfirmation').value !== 'DELETE') {
      message.textContent = 'Type DELETE exactly to confirm.';
      return;
    }
    busy = true;
    confirm.disabled = cancel.disabled = true;
    message.textContent = 'Deleting your account…';
    try {
      const response = await QNextAuth.authFetch('/api/patients/me', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          password: document.getElementById('deleteAccountPassword').value,
          confirmation: 'DELETE',
        }),
      });
      const result = await response.json();
      if (!response.ok) throw Error(result.error || 'Account deletion failed.');
      window.dispatchEvent(new Event('qnext:account-deleted'));
      QNextAuth.clearSession();
      window.location.replace('/login.html?accountDeleted=1');
    } catch (error) {
      message.textContent = error.message;
    } finally {
      document.getElementById('deleteAccountPassword').value = '';
      busy = false;
      confirm.disabled = cancel.disabled = false;
    }
  });
})();
