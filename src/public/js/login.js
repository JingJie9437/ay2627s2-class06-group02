/* global QNextAuth */

const form = document.getElementById('loginForm');
const submitButton = document.getElementById('submitButton');
const formMessage = document.getElementById('formMessage');

function showMessage(type, text) {
  formMessage.className = `form-message ${type}`;
  formMessage.textContent = text;
  formMessage.hidden = false;
}

function setFieldError(name, message) {
  const box = form.querySelector(`[data-field="${name}"]`);
  box.classList.toggle('invalid', Boolean(message));
  box.querySelector('.error-text').textContent = message || '';
}

const storedUser = QNextAuth.getStoredUser();
if (storedUser) {
  window.location.href = QNextAuth.homeForRole(storedUser.role);
}

const params = new URLSearchParams(window.location.search);
if (params.has('accountDeleted')) showMessage('success', 'Your account has been deleted.');
if (params.has('registered')) {
  showMessage('success', 'Account created! Please log in.');
} else if (params.has('expired')) {
  showMessage('info', 'Your session has expired. Please log in again.');
} else if (params.has('loggedOut')) {
  showMessage('info', 'You have been logged out.');
}

document.querySelector('.toggle-password').addEventListener('click', (event) => {
  const input = form.password;
  const showing = input.type === 'text';
  input.type = showing ? 'password' : 'text';
  event.target.textContent = showing ? 'Show' : 'Hide';
});

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  formMessage.hidden = true;

  const identifier = form.identifier.value.trim();
  const password = form.password.value;
  setFieldError('identifier', identifier ? '' : 'Enter your email or phone number.');
  setFieldError('password', password ? '' : 'Enter your password.');
  if (!identifier || !password) return;

  submitButton.disabled = true;
  submitButton.textContent = 'Logging in…';

  try {
    const response = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier, password }),
      credentials: 'same-origin',
    });
    const result = await response.json();

    if (response.ok) {
      QNextAuth.saveSession(result.user);
      window.location.href = QNextAuth.homeForRole(result.user.role);
      return;
    }

    showMessage('error', result.error || 'Unable to log in. Please try again.');
    form.password.value = '';
  } catch (error) {
    console.error('Login failed:', error);
    showMessage('error', 'Unable to reach the server. Please check your connection.');
  } finally {
    submitButton.disabled = false;
    submitButton.textContent = 'Login';
  }
});
