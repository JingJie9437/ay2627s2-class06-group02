// F12 – Patient sign-up page
// Quick checks run in the browser for instant feedback; the server
// (POST /auth/signup) re-checks everything, so these are for UX only.

const form = document.getElementById('signupForm');
const submitButton = document.getElementById('submitButton');
const formMessage = document.getElementById('formMessage');

const CHECKS = {
  fullName: (v) => (v.trim().length >= 2 ? '' : 'Enter your full name.'),
  email: (v) =>
    /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v.trim()) ? '' : 'Enter a valid email address.',
  phone: (v) =>
    /^(\+?65)?[89]\d{7}$/.test(v.replace(/[\s-]/g, ''))
      ? ''
      : 'Enter a Singapore mobile number (8 digits starting with 8 or 9).',
  password: (v) =>
    /^(?=.*[A-Za-z])(?=.*\d).{8,72}$/.test(v)
      ? ''
      : 'Password must be at least 8 characters, with letters and numbers.',
  confirmPassword: (v) => (v && v === form.password.value ? '' : 'Passwords do not match.'),
  agreeTerms: () => (form.agreeTerms.checked ? '' : 'You must agree before continuing.'),
};

function fieldBox(name) {
  return form.querySelector(`[data-field="${name}"]`);
}

function setFieldError(name, message) {
  const box = fieldBox(name);
  if (!box) return;
  const errorText = box.querySelector('.error-text');
  box.classList.toggle('invalid', Boolean(message));
  errorText.textContent = message || '';
  errorText.classList.remove('ok-text');
}

function showMessage(type, text) {
  formMessage.className = `form-message ${type}`;
  formMessage.textContent = text;
  formMessage.hidden = false;
}

function checkField(name) {
  const input = form[name];
  const value = input.type === 'checkbox' ? '' : input.value;
  const message = CHECKS[name](value);
  setFieldError(name, message);
  return !message;
}

// Live feedback: check a field once the user leaves it
Object.keys(CHECKS).forEach((name) => {
  form[name].addEventListener('blur', () => checkField(name));
});

// Live "Passwords match" indicator
form.confirmPassword.addEventListener('input', () => {
  const box = fieldBox('confirmPassword');
  const errorText = box.querySelector('.error-text');
  if (form.confirmPassword.value && form.confirmPassword.value === form.password.value) {
    box.classList.remove('invalid');
    box.classList.add('valid');
    errorText.textContent = '✓ Passwords match.';
    errorText.classList.add('ok-text');
  } else {
    box.classList.remove('valid');
    errorText.textContent = '';
    errorText.classList.remove('ok-text');
  }
});

// Show / hide password buttons
document.querySelectorAll('.toggle-password').forEach((button) => {
  button.addEventListener('click', () => {
    const input = document.getElementById(button.dataset.target);
    const showing = input.type === 'text';
    input.type = showing ? 'password' : 'text';
    button.textContent = showing ? 'Show' : 'Hide';
  });
});

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  formMessage.hidden = true;

  const allValid = Object.keys(CHECKS)
    .map((name) => checkField(name))
    .every(Boolean);
  if (!allValid) {
    showMessage('error', 'Please fix the highlighted fields.');
    return;
  }

  submitButton.disabled = true;
  submitButton.textContent = 'Creating account…';

  try {
    const response = await fetch('/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: form.fullName.value,
        email: form.email.value,
        phone: form.phone.value,
        dateOfBirth: form.dateOfBirth.value || null,
        preferredLanguage: form.preferredLanguage.value,
        password: form.password.value,
        confirmPassword: form.confirmPassword.value,
        agreeTerms: form.agreeTerms.checked,
      }),
    });
    const result = await response.json();

    if (response.status === 201) {
      showMessage('success', 'Account created! Taking you to the login page…');
      form.reset();
      setTimeout(() => {
        window.location.href = './login.html?registered=1';
      }, 1500);
      return;
    }

    // 400 (validation) or 409 (email/phone taken): show each error under its field
    if (result.errors) {
      Object.entries(result.errors).forEach(([name, message]) => setFieldError(name, message));
      showMessage('error', 'Please fix the highlighted fields.');
    } else {
      showMessage('error', 'Something went wrong. Please try again.');
    }
  } catch (error) {
    console.error('Sign-up failed:', error);
    showMessage('error', 'Unable to reach the server. Please check your connection.');
  } finally {
    submitButton.disabled = false;
    submitButton.textContent = 'Create Account';
  }
});
