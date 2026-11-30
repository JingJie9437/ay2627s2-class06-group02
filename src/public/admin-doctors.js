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

const doctorsUrl = '/api/admin/doctors';
const doctorsTable = document.getElementById('doctorsTable');
const doctorSearch = document.getElementById('doctorSearch');
const doctorStatus = document.getElementById('doctorStatus');
const doctorForm = document.getElementById('doctorForm');
const doctorDialog = document.getElementById('recordDialog');
const doctorTitle = document.getElementById('recordDialogTitle');
const doctorName = document.getElementById('doctorName');
const specialisation = document.getElementById('specialisation');
const doctorGender = document.getElementById('doctorGender');
const saveDoctor = doctorForm.querySelector('button[type="submit"]');
const doctorPhoto = window.QNextCatalogPhotos.editor(doctorForm, 'doctors');
const assignmentForm = document.getElementById('assignmentForm');
const assignmentDialog = document.getElementById('assignmentDialog');
let doctors = [];
let doctorsError = '';

function editDoctor(doctor) {
  doctorPhoto.load(doctor.doctor_id);
  doctorForm.dataset.editingId = doctor.doctor_id;
  doctorName.value = doctor.name;
  specialisation.value = doctor.specialisation;
  doctorGender.value = doctor.gender || '';
  doctorGender.required = Boolean(doctor.gender);
  doctorTitle.textContent = 'Edit Doctor';
  saveDoctor.textContent = 'Save Changes';
  doctorDialog.showModal();
}

function renderDoctors(records) {
  doctorsTable.replaceChildren();
  if (records.length === 0)
    clinicRowMessage(doctorsTable, 6, doctorsError || 'No matching doctors found.');

  records.forEach((doctor) => {
    const row = doctorsTable.insertRow();
    recordIdentity(
      row.insertCell(),
      doctor.name,
      doctorInitials(doctor.name),
      window.QNextCatalogPhotos.thumbnail('doctors', doctor.doctor_id, doctor.name),
    );
    row.insertCell().textContent = doctor.specialisation;
    row.insertCell().textContent = doctor.gender || '—';
    const assigned = row.insertCell();
    if (doctor.services?.length) {
      const chips = document.createElement('div');
      chips.className = 'chips';
      doctor.services.forEach((service) => {
        const chip = document.createElement('span');
        chip.textContent = service.name;
        chip.className = 'chip';
        chips.append(chip);
      });
      assigned.append(chips);
    } else {
      assigned.textContent = doctor.services ? 'Not assigned' : 'Unable to load';
    }
    clinicStatus(row.insertCell(), doctor.is_active ? 'Active' : 'Inactive', doctor.is_active);
    const actions = row.insertCell();
    clinicAction(actions, 'Edit', () => editDoctor(doctor));
    clinicAction(actions, 'Deactivate', (button) => changeDoctorStatus(doctor, button, false), {
      disabled: !doctor.is_active,
    });
    clinicAction(actions, 'Delete', (button) => changeDoctorStatus(doctor, button, true), {
      danger: true,
    });
  });
}

async function changeDoctorStatus(doctor, button, remove) {
  const question = remove
    ? 'Permanently delete ' + doctor.name + ', their assignments and schedules?'
    : 'Deactivate ' + doctor.name + '?';
  if (!confirm(question)) return;
  button.disabled = true;
  try {
    await clinicApi(
      doctorsUrl + '/' + doctor.doctor_id,
      remove ? { method: 'DELETE' } : clinicJson('PATCH', { is_active: false }),
    );
    await loadDoctors();
  } catch (error) {
    alert(error.message);
  } finally {
    button.disabled = false;
  }
}

const paginateDoctors = clinicPager(5, 'doctors', renderDoctors);

function filterDoctors(reset = false) {
  const search = doctorSearch.value.trim().toLowerCase();
  const status = doctorStatus.value;
  const matches = doctors.filter((doctor) => {
    const searchable = [
      doctor.name,
      doctor.specialisation,
      ...(doctor.services || []).map((service) => service.name),
    ];
    return (
      (!status || doctor.is_active === (status === 'active')) &&
      searchable.some((value) => value.toLowerCase().includes(search))
    );
  });
  paginateDoctors(matches, doctors.length, reset);
}

async function loadDoctors() {
  try {
    const [records, schedules] = await Promise.all([
      clinicApi(doctorsUrl),
      clinicApi('/api/admin/doctor-schedules').catch(() => null),
    ]);
    doctors = await Promise.all(
      records.map(async (doctor) => ({
        ...doctor,
        services: await clinicApi(doctorsUrl + '/' + doctor.doctor_id + '/services').catch(
          () => null,
        ),
      })),
    );
    doctorsError = '';
    const active = doctors.filter((doctor) => doctor.is_active);
    const today = clinicToday();
    const todayIds = new Set(
      schedules
        ?.filter((schedule) => schedule.date === today)
        .map((schedule) => schedule.doctor_id),
    );
    const assignments = doctors.every((doctor) => doctor.services)
      ? doctors.reduce((count, doctor) => count + doctor.services.length, 0)
      : '–';
    setClinicStats([
      doctors.length,
      active.length,
      assignments,
      schedules ? active.filter((doctor) => todayIds.has(doctor.doctor_id)).length : '–',
    ]);
  } catch (error) {
    doctors = [];
    doctorsError = error.message;
    setClinicStats(['–', '–', '–', '–']);
  }
  filterDoctors();
}

doctorSearch.addEventListener('input', () => filterDoctors(true));
doctorStatus.addEventListener('change', () => filterDoctors(true));

doctorDialog.addEventListener('close', () => {
  doctorForm.reset();
  doctorGender.required = true;
  delete doctorForm.dataset.editingId;
  doctorTitle.textContent = 'Add Doctor';
  saveDoctor.textContent = 'Add Doctor';
});

doctorForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const name = doctorName.value.trim();
  const specialty = specialisation.value.trim();
  if (!name || !specialty) {
    alert('Please complete all fields.');
    return;
  }
  const id = doctorForm.dataset.editingId;
  saveDoctor.disabled = true;
  try {
    const saved = await clinicApi(
      id ? doctorsUrl + '/' + id : doctorsUrl,
      clinicJson(id ? 'PATCH' : 'POST', {
        name,
        specialisation: specialty,
        gender: doctorGender.value || undefined,
      }),
    );
    const savedId = id || saved.doctor_id;
    doctorForm.dataset.editingId = savedId;
    doctorTitle.textContent = 'Edit Doctor';
    saveDoctor.textContent = 'Save Changes';
    await doctorPhoto.save(savedId);
    doctorDialog.close();
    await loadDoctors();
  } catch (error) {
    alert(error.message);
  } finally {
    saveDoctor.disabled = false;
  }
});

const assignedDoctor = document.getElementById('assignedDoctor');
const assignedService = document.getElementById('assignedService');
const assignService = assignmentForm.querySelector('button[type="submit"]');

function fillAssignmentOptions(select, records, idField) {
  select.length = 1;
  records.forEach((record) => select.add(new Option(record.name, record[idField])));
}

document.querySelector('[data-open="assignmentDialog"]').addEventListener('click', async () => {
  assignService.disabled = true;
  assignedDoctor.length = 1;
  assignedService.length = 1;
  try {
    const [activeDoctors, activeServices] = await Promise.all([
      clinicApi('/api/doctors'),
      clinicApi('/api/services'),
    ]);
    fillAssignmentOptions(assignedDoctor, activeDoctors, 'doctor_id');
    fillAssignmentOptions(assignedService, activeServices, 'service_id');
    assignService.disabled = !activeDoctors.length || !activeServices.length;
  } catch (error) {
    alert(error.message);
  }
});

assignmentDialog.addEventListener('close', () => assignmentForm.reset());
assignmentForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  assignService.disabled = true;
  try {
    await clinicApi(
      doctorsUrl + '/' + assignedDoctor.value + '/services',
      clinicJson('POST', { service_id: Number(assignedService.value) }),
    );
    assignmentDialog.close();
    await loadDoctors();
  } catch (error) {
    alert(error.message);
  } finally {
    assignService.disabled = false;
  }
});

loadDoctors();
