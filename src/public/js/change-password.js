/* global QNextAuth */
'use strict';

(() => {
  const dialog = document.getElementById('changePasswordDialog');
  const form = document.getElementById('changePasswordForm');
  const save = document.getElementById('savePasswordChange');
  const cancel = document.getElementById('cancelPasswordChange');
  const status = document.getElementById('changePasswordStatus');
  const notice = document.getElementById('passwordChangeNotice');
  const fields = ['currentPassword', 'newPassword', 'confirmPassword'];
  let submitting = false;

  function clearErrors() {
    status.textContent = '';
    for (const name of fields) {
      document.getElementById(`${name}Error`).textContent = '';
      form.elements[name].removeAttribute('aria-invalid');
    }
  }
  function showErrors(errors) {
    let first;
    for (const [name, message] of Object.entries(errors)) {
      if (fields.includes(name)) {
        document.getElementById(`${name}Error`).textContent = message;
        form.elements[name].setAttribute('aria-invalid', 'true');
        first ||= form.elements[name];
      } else status.textContent = message;
    }
    if (first) first.focus();
  }
  function validate(values) {
    const errors = {};
    const bytes = (text) => new TextEncoder().encode(text).length;
    if (!values.currentPassword || bytes(values.currentPassword) > 72) {
      errors.currentPassword = 'Enter your current password (at most 72 bytes).';
    }
    if (
      !/^(?=.*[A-Za-z])(?=.*\d).{8,}$/.test(values.newPassword) ||
      bytes(values.newPassword) > 72
    ) {
      errors.newPassword =
        'Password must be at least 8 characters with letters and numbers, and at most 72 bytes.';
    }
    if (values.newPassword && values.newPassword === values.currentPassword) {
      errors.newPassword = 'Your new password must be different from your current password.';
    }
    if (!values.confirmPassword || values.confirmPassword !== values.newPassword) {
      errors.confirmPassword = 'New passwords do not match.';
    }
    return errors;
  }

  document.getElementById('changePasswordButton').addEventListener('click', () => {
    form.reset();
    clearErrors();
    notice.textContent = '';
    dialog.showModal();
    form.elements.currentPassword.focus();
  });
  cancel.addEventListener('click', () => {
    if (!submitting) dialog.close();
  });
  dialog.addEventListener('cancel', (event) => {
    if (submitting) event.preventDefault();
  });
  dialog.addEventListener('close', () => {
    form.reset();
    clearErrors();
  });
  window.addEventListener('pagehide', () => form.reset());

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (submitting) return;
    clearErrors();
    const values = Object.fromEntries(fields.map((name) => [name, form.elements[name].value]));
    const errors = validate(values);
    if (Object.keys(errors).length) {
      showErrors(errors);
      return;
    }
    submitting = true;
    save.disabled = true;
    cancel.disabled = true;
    save.textContent = 'Saving...';
    try {
      const response = await QNextAuth.authFetch('/api/auth/change-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(values),
      });
      const result = await response.json();
      if (!response.ok) {
        if (result.errors) showErrors(result.errors);
        else
          status.textContent = result.error || 'Unable to change your password. Please try again.';
        return;
      }
      dialog.close();
      notice.textContent = 'Password changed successfully.';
      document.getElementById('changePasswordButton').focus();
    } catch (error) {
      if (error.message !== 'Session expired')
        status.textContent = 'Unable to change your password. Please try again.';
    } finally {
      submitting = false;
      save.disabled = false;
      cancel.disabled = false;
      save.textContent = 'Save Password';
    }
  });
})();
