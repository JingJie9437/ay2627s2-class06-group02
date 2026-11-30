/* global QNextAuth */
'use strict';

(() => {
  if (!QNextAuth.guardPage(['PATIENT'])) return;
  const byId = (id) => document.getElementById(id);
  const state = {
    services: [],
    service: null,
    doctor: null,
    date: '',
    time: '',
    availability: null,
    loadingAvailability: false,
    month: '',
    step: 1,
  };
  let requestVersion = 0;
  let submitting = false;
  let lastAvailabilityCheck = 0;
  const dateLabel = (date, options = { weekday: 'long', day: 'numeric', month: 'long' }) =>
    new Intl.DateTimeFormat('en-SG', { ...options, timeZone: 'Asia/Singapore' }).format(
      new Date(`${date}T12:00:00+08:00`),
    );

  function message(text) {
    byId('message').textContent = text;
  }
  function empty(container, text) {
    container.replaceChildren();
    const p = document.createElement('p');
    p.className = 'empty-state';
    p.textContent = text;
    container.append(p);
  }
  function showStep(step) {
    state.step = step;
    if (step !== 3) {
      state.loadingAvailability = false;
      byId('availabilityPanel').setAttribute('aria-busy', 'false');
      byId('refreshAvailability').disabled = false;
    }
    message('');
    ['service', 'doctor', 'date'].forEach((name, index) => {
      byId(`${name}Step`).hidden = index + 1 !== step;
    });
    document.querySelectorAll('[data-progress]').forEach((item) => {
      const index = Number(item.dataset.progress);
      item.querySelector('span').textContent = index < step ? '✓' : String(index);
      item.classList.toggle('completed', index < step);
      if (index === step) item.setAttribute('aria-current', 'step');
      else item.removeAttribute('aria-current');
    });
    byId(['serviceHeading', 'doctorHeading', 'dateHeading'][step - 1]).focus();
  }
  function choice(container, name, detail, action, id) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'choice-card';
    button.dataset.id = id;
    button.setAttribute('aria-label', name);
    const copy = document.createElement('span');
    copy.className = 'choice-copy';
    const title = document.createElement('span');
    title.className = 'choice-title';
    title.textContent = name;
    copy.append(title);
    if (detail) {
      const line = document.createElement('span');
      line.className = 'choice-detail';
      line.id = `${container.id}-${id}-detail`;
      line.textContent = detail;
      button.setAttribute('aria-describedby', line.id);
      copy.append(line);
    }
    const arrow = document.createElement('span');
    arrow.className = 'choice-arrow';
    arrow.textContent = '›';
    arrow.setAttribute('aria-hidden', 'true');
    const kind = container.id === 'serviceCards' ? 'services' : 'doctors';
    button.append(window.QNextCatalogPhotos.thumbnail(kind, id, name), copy, arrow);
    button.addEventListener('click', action);
    container.append(button);
  }
  async function json(url, options) {
    const response = await QNextAuth.authFetch(url, options);
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'Unable to load the requested information.');
    return result;
  }
  function retryButton(container, label, retry) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'button';
    button.textContent = label;
    button.addEventListener('click', () => {
      button.disabled = true;
      retry();
    });
    container.append(button);
  }
  async function loadServices() {
    byId('serviceCards').setAttribute('aria-busy', 'true');
    empty(byId('serviceCards'), 'Loading services…');
    try {
      state.services = await json('/api/services');
      byId('serviceSearch').disabled = false;
      renderServices();
    } catch (error) {
      empty(byId('serviceCards'), 'Services could not be loaded. Please try again.');
      retryButton(byId('serviceCards'), 'Retry services', loadServices);
      message(error.message);
    } finally {
      byId('serviceCards').setAttribute('aria-busy', 'false');
    }
  }
  function renderServices() {
    const query = byId('serviceSearch').value.trim().toLocaleLowerCase();
    const services = state.services.filter((service) =>
      `${service.name} ${service.description || ''}`.toLocaleLowerCase().includes(query),
    );
    const cards = byId('serviceCards');
    cards.replaceChildren();
    byId('clearServiceSearch').hidden = !byId('serviceSearch').value;
    byId('serviceSearchStatus').textContent = query
      ? `${services.length} matching ${services.length === 1 ? 'service' : 'services'}.`
      : '';
    if (!services.length)
      empty(
        cards,
        state.services.length
          ? 'No services match your search.'
          : 'No active services are currently available.',
      );
    for (const service of services)
      choice(
        cards,
        service.name,
        `${service.duration_minutes} minutes${service.description ? ` · ${service.description}` : ''}`,
        () => selectService(service),
        service.service_id,
      );
  }
  byId('serviceSearch').addEventListener('input', renderServices);
  byId('clearServiceSearch').addEventListener('click', () => {
    byId('serviceSearch').value = '';
    renderServices();
    byId('serviceSearch').focus();
  });
  async function selectService(service) {
    state.service = service;
    state.doctor = null;
    state.date = '';
    state.time = '';
    state.availability = null;
    const version = ++requestVersion;
    showStep(2);
    byId('selectedService').textContent = `${service.name} · ${service.duration_minutes} minutes`;
    const cards = byId('doctorCards');
    empty(cards, 'Loading doctors…');
    cards.setAttribute('aria-busy', 'true');
    try {
      const doctors = await json(`/api/doctors?serviceId=${service.service_id}`);
      if (version !== requestVersion) return;
      cards.replaceChildren();
      if (!doctors.length)
        empty(cards, 'No active doctors provide this service. Please choose another service.');
      for (const doctor of doctors)
        choice(
          cards,
          doctor.name,
          ['Male', 'Female'].includes(doctor.gender) ? doctor.gender : '',
          () => selectDoctor(doctor),
          doctor.doctor_id,
        );
    } catch (error) {
      if (version === requestVersion) {
        empty(cards, 'Doctors could not be loaded. Please try again.');
        retryButton(cards, 'Retry doctors', () => selectService(service));
        message(error.message);
      }
    } finally {
      if (version === requestVersion) cards.setAttribute('aria-busy', 'false');
    }
  }
  function selectDoctor(doctor) {
    state.doctor = doctor;
    state.date = '';
    state.time = '';
    state.availability = null;
    showStep(3);
    byId('selectedVisit').textContent =
      `${state.service.name} · ${doctor.name} · ${state.service.duration_minutes} minutes`;
    loadAvailability();
  }
  function updateSummary() {
    byId('submitButton').disabled =
      !state.time || submitting || state.loadingAvailability || !state.availability;
    byId('bookingSummary').textContent = state.time
      ? `${dateLabel(state.date)} · ${state.time}–${endTime(state.time)} · ${durationDescription()}`
      : 'Choose an available time to continue.';
  }
  function endTime(start) {
    const [hours, minutes] = start.split(':').map(Number);
    const end = hours * 60 + minutes + state.service.duration_minutes;
    return `${String(Math.floor(end / 60)).padStart(2, '0')}:${String(end % 60).padStart(2, '0')}`;
  }
  function durationDescription() {
    const duration = state.service.duration_minutes;
    const blocks = duration / 15;
    return Number.isInteger(blocks)
      ? `${duration} minutes · ${blocks} consecutive 15-minute ${blocks === 1 ? 'block' : 'blocks'}`
      : `${duration} minutes`;
  }
  async function loadAvailability() {
    const version = ++requestVersion;
    lastAvailabilityCheck = Date.now();
    state.loadingAvailability = true;
    state.availability = null;
    state.time = '';
    byId('bookingReview').close();
    updateSummary();
    byId('availabilityPanel').setAttribute('aria-busy', 'true');
    byId('refreshAvailability').disabled = true;
    byId('previousMonth').disabled = true;
    byId('nextMonth').disabled = true;
    byId('availabilityStatus').textContent = 'Checking available appointments…';
    empty(byId('timeSlots'), 'Checking available times…');
    byId('calendarDays').replaceChildren();
    try {
      const data = await json(
        `/api/appointments/availability?serviceId=${state.service.service_id}&doctorId=${state.doctor.doctor_id}`,
      );
      if (version !== requestVersion) return;
      state.availability = data;
      state.service.duration_minutes = data.durationMinutes;
      byId('selectedVisit').textContent =
        `${state.service.name} · ${state.doctor.name} · ${durationDescription()}`;
      if (!data.dates.some((day) => day.date === state.date))
        state.date = data.dates[0]?.date || '';
      state.month = (state.date || data.minDate).slice(0, 7);
      renderCalendar();
      renderSlots();
      byId('availabilityStatus').textContent = 'Availability updated. Choose an available time.';
    } catch (error) {
      if (version === requestVersion) {
        state.availability = null;
        empty(
          byId('timeSlots'),
          'Availability could not be loaded. Refresh availability to try again.',
        );
        byId('availabilityStatus').textContent = 'Availability is unavailable. You can retry.';
        message(error.message);
      }
    } finally {
      if (version === requestVersion) {
        state.loadingAvailability = false;
        byId('availabilityPanel').setAttribute('aria-busy', 'false');
        byId('refreshAvailability').disabled = false;
        updateSummary();
      }
    }
  }
  function renderCalendar() {
    const data = state.availability;
    if (!data) return;
    byId('calendarMonth').textContent = dateLabel(`${state.month}-01`, {
      month: 'long',
      year: 'numeric',
    });
    const days = byId('calendarDays');
    days.replaceChildren();
    const first = new Date(`${state.month}-01T00:00:00Z`);
    const count = new Date(
      Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0),
    ).getUTCDate();
    for (let i = 0; i < first.getUTCDay(); i++) {
      const spacer = document.createElement('span');
      spacer.setAttribute('aria-hidden', 'true');
      days.append(spacer);
    }
    for (let day = 1; day <= count; day++) {
      const date = `${state.month}-${String(day).padStart(2, '0')}`;
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'calendar-day';
      button.textContent = day;
      button.dataset.date = date;
      button.setAttribute('aria-label', dateLabel(date));
      button.setAttribute('aria-pressed', String(date === state.date));
      button.disabled = !data.dates.some((item) => item.date === date && item.slots.length);
      button.addEventListener('click', () => {
        if (state.loadingAvailability || !state.availability) return;
        state.date = date;
        state.time = '';
        renderCalendar();
        renderSlots();
        updateSummary();
      });
      days.append(button);
    }
    byId('previousMonth').disabled = state.month <= data.minDate.slice(0, 7);
    byId('nextMonth').disabled = state.month >= data.maxDate.slice(0, 7);
  }
  function renderSlots() {
    const slots = byId('timeSlots');
    slots.replaceChildren();
    byId('slotsHeading').textContent = state.date ? dateLabel(state.date) : 'Available times';
    const times = state.availability?.dates.find((day) => day.date === state.date)?.slots || [];
    if (!times.length) {
      empty(
        slots,
        'No available appointments for today and the next three days. Please choose another doctor or check again later.',
      );
      return;
    }
    for (const time of times) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'time-slot';
      button.textContent = time;
      button.title = `${time}–${endTime(time)} · ${durationDescription()}`;
      button.setAttribute('aria-pressed', String(state.time === time));
      button.addEventListener('click', () => {
        if (state.loadingAvailability || !state.availability) return;
        state.time = time;
        renderSlots();
        updateSummary();
      });
      slots.append(button);
    }
  }
  function moveMonth(amount) {
    if (state.loadingAvailability || !state.availability) return;
    const date = new Date(`${state.month}-01T00:00:00Z`);
    date.setUTCMonth(date.getUTCMonth() + amount);
    state.month = date.toISOString().slice(0, 7);
    renderCalendar();
  }
  byId('previousMonth').addEventListener('click', () => moveMonth(-1));
  byId('nextMonth').addEventListener('click', () => moveMonth(1));
  byId('refreshAvailability').addEventListener('click', () => {
    if (state.step !== 3 || submitting || state.loadingAvailability) return;
    message('');
    loadAvailability();
  });
  const clinicToday = () =>
    new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Singapore' }).format(new Date());
  function refreshOnReturn() {
    if (
      document.visibilityState === 'hidden' ||
      state.step !== 3 ||
      submitting ||
      state.loadingAvailability
    )
      return;
    const dayChanged = state.availability && state.availability.minDate !== clinicToday();
    // Focus and visibility events often arrive together. Coalesce that pair.
    if (!dayChanged && Date.now() - lastAvailabilityCheck < 1000) return;
    message(
      dayChanged
        ? 'The clinic date has changed. Availability is being refreshed; please choose a time again.'
        : 'Welcome back. Availability is being refreshed; please choose a time again.',
    );
    loadAvailability();
  }
  window.addEventListener('focus', refreshOnReturn);
  let wasHidden = document.visibilityState === 'hidden';
  document.addEventListener('visibilitychange', () => {
    const hidden = document.visibilityState === 'hidden';
    if (wasHidden && !hidden) refreshOnReturn();
    wasHidden = hidden;
  });
  setInterval(() => {
    if (state.availability && state.availability.minDate !== clinicToday()) refreshOnReturn();
  }, 60 * 1000);
  byId('backToServices').addEventListener('click', () => {
    requestVersion++;
    showStep(1);
  });
  byId('backToDoctors').addEventListener('click', () => {
    requestVersion++;
    showStep(2);
  });
  const review = byId('bookingReview');
  byId('submitButton').addEventListener('click', () => {
    if (!state.time || submitting || state.loadingAvailability || !state.availability) return;
    const details = byId('reviewDetails');
    details.replaceChildren();
    for (const [label, value] of [
      ['Service', state.service.name],
      ['Doctor', state.doctor.name],
      ['Date', state.date],
      ['Time', state.time + '–' + endTime(state.time)],
      ['Duration', state.service.duration_minutes + ' Minutes'],
    ]) {
      const row = document.createElement('div');
      const term = document.createElement('dt');
      const description = document.createElement('dd');
      term.textContent = label + ':';
      description.textContent = value;
      row.append(term, description);
      details.append(row);
    }
    review.showModal();
  });
  byId('backToBooking').addEventListener('click', () => review.close());
  review.addEventListener('cancel', (event) => {
    if (submitting) event.preventDefault();
  });
  byId('confirmBooking').addEventListener('click', async () => {
    if (
      submitting ||
      state.loadingAvailability ||
      !state.time ||
      !state.availability ||
      state.step !== 3
    )
      return;
    submitting = true;
    updateSummary();
    byId('confirmBooking').disabled = true;
    byId('backToBooking').disabled = true;
    let success = false;
    let resultMessage;
    try {
      await json('/api/appointments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          serviceId: state.service.service_id,
          doctorId: state.doctor.doctor_id,
          appointmentDate: state.date,
          appointmentTime: state.time,
        }),
      });
      success = true;
    } catch (error) {
      resultMessage = `${error.message} Please choose an available time.`;
    } finally {
      review.close();
      submitting = false;
      byId('confirmBooking').disabled = false;
      byId('backToBooking').disabled = false;
    }
    if (success) {
      window.location.assign('my-appointments.html?booked=1');
      return;
    } else {
      await loadAvailability();
    }
    message(resultMessage);
    updateSummary();
  });
  loadServices();
})();
