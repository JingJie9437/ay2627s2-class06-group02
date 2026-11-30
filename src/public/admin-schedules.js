const {
  clinicAction,
  clinicApi,
  clinicJson,
  clinicPager,
  clinicRowMessage,
  clinicStatus,
  clinicToday,
  doctorInitials,
  recordIdentity,
  setClinicStats,
} = window.QNextClinic;

const schedulesUrl = '/api/admin/doctor-schedules';
const schedulesTable = document.getElementById('schedulesTable');
const scheduleMessage = document.getElementById('scheduleMessage');
const formMessage = document.getElementById('formMessage');
const scheduleForm = document.getElementById('scheduleForm');
const scheduleDialog = document.getElementById('recordDialog');
const scheduleTitle = document.getElementById('recordDialogTitle');
const scheduleDate = document.getElementById('scheduleDate');
const doctorSelect = document.getElementById('doctorId');
const startTime = document.getElementById('startTime');
const endTime = document.getElementById('endTime');
const saveSchedule = document.getElementById('saveSchedule');
const doctorFilter = document.getElementById('scheduleDoctorFilter');
const dateFrom = document.getElementById('scheduleFrom');
const dateTo = document.getElementById('scheduleTo');
const statusFilter = document.getElementById('scheduleStatusFilter');
const listButton = document.getElementById('showScheduleList');
const calendarButton = document.getElementById('showScheduleCalendar');
const calendar = document.getElementById('scheduleCalendar');
const calendarDays = document.getElementById('calendarDays');
const dateDisplay = new Intl.DateTimeFormat('en-SG', { timeZone: 'UTC', dateStyle: 'medium' });
const monthDisplay = new Intl.DateTimeFormat('en-SG', {
  timeZone: 'UTC',
  month: 'long',
  year: 'numeric',
});

let schedules = [];
let activeDoctors = null;
let schedulesError = '';
let calendarMonth = new Date(clinicToday().slice(0, 7) + '-01T00:00:00Z');
let visibleSchedules = [];

function refreshMinimumDate() {
  scheduleDate.min = clinicToday();
}
refreshMinimumDate();
scheduleDate.addEventListener('focus', refreshMinimumDate);
window.addEventListener('focus', refreshMinimumDate);

function clinicScheduleStatus(schedule, now) {
  return new Date(schedule.date + 'T' + schedule.end_time + '+08:00') > now ? 'Scheduled' : 'Past';
}

function scheduleHours(schedule) {
  return schedule.start_time.slice(0, 5) + ' – ' + schedule.end_time.slice(0, 5);
}

function editSchedule(schedule) {
  refreshMinimumDate();
  scheduleForm.dataset.editingId = schedule.schedule_id;
  if (![...doctorSelect.options].some((option) => option.value === String(schedule.doctor_id))) {
    doctorSelect.add(new Option(schedule.doctor_name, schedule.doctor_id));
  }
  doctorSelect.value = schedule.doctor_id;
  doctorSelect.disabled = true;
  scheduleDate.value = schedule.date;
  startTime.value = schedule.start_time.slice(0, 5);
  endTime.value = schedule.end_time.slice(0, 5);
  scheduleTitle.textContent = 'Edit Doctor Schedule';
  saveSchedule.textContent = 'Save Changes';
  scheduleDialog.showModal();
}

async function deleteSchedule(schedule, button) {
  if (!confirm('Delete the schedule for ' + schedule.doctor_name + ' on ' + schedule.date + '?'))
    return;
  button.disabled = true;
  scheduleMessage.textContent = 'Deleting schedule…';
  try {
    await clinicApi(schedulesUrl + '/' + schedule.schedule_id, { method: 'DELETE' });
    await loadSchedules('Schedule deleted successfully.');
  } catch (error) {
    scheduleMessage.textContent = error.message;
  } finally {
    button.disabled = false;
  }
}

function renderSchedules(records) {
  schedulesTable.replaceChildren();
  if (records.length === 0) {
    clinicRowMessage(schedulesTable, 5, schedulesError || 'No matching schedules found.');
  }

  const now = new Date();
  records.forEach((schedule) => {
    const row = schedulesTable.insertRow();
    row.insertCell().textContent = dateDisplay.format(new Date(schedule.date));
    recordIdentity(row.insertCell(), schedule.doctor_name, doctorInitials(schedule.doctor_name));
    const hours = row.insertCell();
    hours.className = 'hours';
    hours.textContent = scheduleHours(schedule);
    const status = clinicScheduleStatus(schedule, now);
    clinicStatus(row.insertCell(), status, status === 'Scheduled');
    const actions = row.insertCell();
    clinicAction(actions, 'Edit', () => editSchedule(schedule));
    clinicAction(actions, 'Delete', (button) => deleteSchedule(schedule, button), { danger: true });
  });
}

const paginateSchedules = clinicPager(7, 'schedules', renderSchedules);

function renderCalendar() {
  calendarDays.replaceChildren();
  document.getElementById('calendarMonth').textContent = monthDisplay.format(calendarMonth);
  const offset = (calendarMonth.getUTCDay() + 6) % 7;
  const year = calendarMonth.getUTCFullYear();
  const month = calendarMonth.getUTCMonth();
  const days = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const monthKey = calendarMonth.toISOString().slice(0, 7);
  const matchesByDate = new Map();
  for (const schedule of visibleSchedules) {
    if (!schedule.date.startsWith(monthKey)) continue;
    const entries = matchesByDate.get(schedule.date) ?? [];
    entries.push(schedule);
    matchesByDate.set(schedule.date, entries);
  }

  for (let index = 0; index < Math.ceil((offset + days) / 7) * 7; index++) {
    const cell = document.createElement('div');
    cell.className = 'calendar-day';
    calendarDays.append(cell);
    const day = index - offset + 1;
    if (day < 1 || day > days) continue;
    const label = document.createElement('strong');
    label.textContent = day;
    cell.append(label);
    const date = monthKey + '-' + String(day).padStart(2, '0');
    (matchesByDate.get(date) || []).forEach((schedule) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = schedule.start_time.slice(0, 5) + ' ' + schedule.doctor_name;
      button.setAttribute(
        'aria-label',
        'Edit ' +
          schedule.doctor_name +
          ', ' +
          dateDisplay.format(new Date(date)) +
          ', ' +
          scheduleHours(schedule),
      );
      button.addEventListener('click', () => editSchedule(schedule));
      cell.append(button);
    });
  }
}

function filterSchedules(reset = false) {
  const now = new Date();
  visibleSchedules = schedules.filter(
    (schedule) =>
      (!doctorFilter.value || String(schedule.doctor_id) === doctorFilter.value) &&
      (!dateFrom.value || schedule.date >= dateFrom.value) &&
      (!dateTo.value || schedule.date <= dateTo.value) &&
      (!statusFilter.value || clinicScheduleStatus(schedule, now) === statusFilter.value),
  );
  if (reset && !calendar.hidden && dateFrom.value) {
    calendarMonth = new Date(dateFrom.value.slice(0, 7) + '-01T00:00:00Z');
  }
  paginateSchedules(visibleSchedules, schedules.length, reset);
  if (!calendar.hidden) renderCalendar();
}

function changeScheduleView(showCalendar) {
  listButton.setAttribute('aria-pressed', String(!showCalendar));
  calendarButton.setAttribute('aria-pressed', String(showCalendar));
  document.getElementById('recordList').hidden = showCalendar;
  calendar.hidden = !showCalendar;
  if (showCalendar) {
    const date =
      dateFrom.value ||
      visibleSchedules.find((schedule) => schedule.date >= clinicToday())?.date ||
      visibleSchedules[0]?.date;
    calendarMonth = new Date((date || clinicToday()).slice(0, 7) + '-01T00:00:00Z');
    renderCalendar();
  }
}

function changeMonth(amount) {
  calendarMonth.setUTCMonth(calendarMonth.getUTCMonth() + amount);
  renderCalendar();
}

function countConflicts(records) {
  const groups = new Map();
  const conflicts = new Set();
  records.forEach((schedule) => {
    const key = schedule.doctor_id + '|' + schedule.date;
    const existing = groups.get(key) || [];
    existing.forEach((other) => {
      if (other.start_time < schedule.end_time && other.end_time > schedule.start_time) {
        conflicts.add(other.schedule_id);
        conflicts.add(schedule.schedule_id);
      }
    });
    existing.push(schedule);
    groups.set(key, existing);
  });
  return conflicts.size;
}

async function loadSchedules(successMessage = '') {
  try {
    [schedules, activeDoctors] = await Promise.all([
      clinicApi(schedulesUrl),
      clinicApi('/api/doctors').catch(() => null),
    ]);
    schedulesError = '';
    const doctorsById = new Map(
      (activeDoctors || []).map((doctor) => [doctor.doctor_id, doctor.name]),
    );
    schedules.forEach((schedule) => doctorsById.set(schedule.doctor_id, schedule.doctor_name));
    const selected = doctorFilter.value;
    doctorFilter.length = 1;
    doctorsById.forEach((name, id) => doctorFilter.add(new Option(name, id)));
    doctorFilter.value = doctorsById.has(Number(selected)) ? selected : '';
    const now = new Date();
    setClinicStats([
      schedules.length,
      activeDoctors?.length ?? '–',
      schedules.filter(
        (schedule) => new Date(schedule.date + 'T' + schedule.start_time + '+08:00') > now,
      ).length,
      countConflicts(schedules),
    ]);
    scheduleMessage.textContent = successMessage;
  } catch (error) {
    schedules = [];
    schedulesError = error.message;
    scheduleMessage.textContent = error.message;
    setClinicStats(['–', '–', '–', '–']);
  }
  filterSchedules();
}

document.querySelector('[data-open="recordDialog"]').addEventListener('click', async () => {
  refreshMinimumDate();
  saveSchedule.disabled = true;
  try {
    const doctors = activeDoctors || (await clinicApi('/api/doctors'));
    doctorSelect.length = 1;
    doctors.forEach((doctor) => doctorSelect.add(new Option(doctor.name, doctor.doctor_id)));
    saveSchedule.disabled = false;
  } catch (error) {
    formMessage.textContent = error.message;
  }
});

scheduleDialog.addEventListener('close', () => {
  scheduleForm.reset();
  delete scheduleForm.dataset.editingId;
  doctorSelect.disabled = false;
  doctorSelect.length = 1;
  formMessage.textContent = '';
  scheduleTitle.textContent = 'Add Doctor Schedule';
  saveSchedule.textContent = 'Add Schedule';
});

scheduleForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  refreshMinimumDate();
  if (!scheduleDate.reportValidity()) return;
  if (startTime.value >= endTime.value) {
    formMessage.textContent = 'Start time must be earlier than end time.';
    return;
  }

  if (startTime.value < '08:00' || endTime.value > '20:00') {
    formMessage.textContent = 'Doctor schedules must stay within clinic hours, 08:00 to 20:00.';
    return;
  }

  const id = scheduleForm.dataset.editingId;
  const payload = {
    date: scheduleDate.value,
    start_time: startTime.value,
    end_time: endTime.value,
  };
  if (!id) payload.doctor_id = Number(doctorSelect.value);

  saveSchedule.disabled = true;
  formMessage.textContent = 'Saving schedule…';
  try {
    await clinicApi(
      id ? schedulesUrl + '/' + id : schedulesUrl,
      clinicJson(id ? 'PUT' : 'POST', payload),
    );
    scheduleDialog.close();
    await loadSchedules(id ? 'Schedule updated successfully.' : 'Schedule added successfully.');
  } catch (error) {
    formMessage.textContent = error.message;
  } finally {
    saveSchedule.disabled = false;
  }
});

[doctorFilter, dateFrom, dateTo, statusFilter].forEach((control) => {
  control.addEventListener('change', () => filterSchedules(true));
});
document.getElementById('clearScheduleFilters').addEventListener('click', () => {
  [doctorFilter, dateFrom, dateTo, statusFilter].forEach((control) => {
    control.value = '';
  });
  filterSchedules(true);
});
listButton.addEventListener('click', () => changeScheduleView(false));
calendarButton.addEventListener('click', () => changeScheduleView(true));
document.getElementById('previousMonth').addEventListener('click', () => changeMonth(-1));
document.getElementById('nextMonth').addEventListener('click', () => changeMonth(1));

loadSchedules();
