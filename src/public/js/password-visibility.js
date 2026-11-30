'use strict';
(() => {
  document.querySelectorAll('dialog input[type="password"]').forEach((input) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'password-visibility';
    button.setAttribute('aria-controls', input.id);
    const label =
      document.querySelector('label[for="' + input.id + '"]')?.textContent.trim() || 'password';
    function mask() {
      input.type = 'password';
      button.textContent = 'Show password';
      button.setAttribute('aria-label', 'Show ' + label);
      button.setAttribute('aria-pressed', 'false');
    }
    mask();
    button.addEventListener('click', () => {
      if (input.type === 'text') return mask();
      input.type = 'text';
      button.textContent = 'Hide password';
      button.setAttribute('aria-label', 'Hide ' + label);
      button.setAttribute('aria-pressed', 'true');
    });
    input.after(button);
    input.closest('dialog').addEventListener('close', mask);
  });
})();
