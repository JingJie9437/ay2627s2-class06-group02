const {
  clinicAction,
  clinicApi,
  clinicJson,
  clinicPager,
  clinicRowMessage,
  clinicStatus,
  recordIdentity,
  setClinicStats,
} = window.QNextClinic;

const servicesUrl = '/api/admin/services';
const servicesTable = document.getElementById('servicesTable');
const serviceSearch = document.getElementById('serviceSearch');
const serviceForm = document.getElementById('serviceForm');
const serviceDialog = document.getElementById('recordDialog');
const serviceTitle = document.getElementById('recordDialogTitle');
const serviceName = document.getElementById('serviceName');
const serviceDescription = document.getElementById('description');
const serviceDuration = document.getElementById('duration');
const saveService = serviceForm.querySelector('button[type="submit"]');
const servicePhoto = window.QNextCatalogPhotos.editor(serviceForm, 'services');
let services = [];
let servicesError = '';

function serviceCode(id) {
  return 'SVC' + String(id).padStart(3, '0');
}

function editService(service) {
  servicePhoto.load(service.service_id);
  serviceForm.dataset.editingId = service.service_id;
  serviceName.value = service.name;
  serviceDescription.value = service.description || '';
  serviceDuration.value = String(service.duration_minutes);
  serviceTitle.textContent = 'Edit Service';
  saveService.textContent = 'Save Changes';
  serviceDialog.showModal();
  if (!serviceDuration.value) {
    alert('This service uses an older duration. Choose 15, 30, 45 or 60 minutes to save changes.');
    serviceDuration.focus();
  }
}

function renderServices(records) {
  servicesTable.replaceChildren();
  if (records.length === 0) {
    clinicRowMessage(servicesTable, 6, servicesError || 'No matching services found.');
  }
  records.forEach((service) => {
    const row = servicesTable.insertRow();
    recordIdentity(
      row.insertCell(),
      serviceCode(service.service_id),
      '✚',
      window.QNextCatalogPhotos.thumbnail('services', service.service_id, service.name),
    );
    const name = row.insertCell();
    name.className = 'record-name';
    name.textContent = service.name;
    row.insertCell().textContent = service.description || '—';
    row.insertCell().textContent = service.duration_minutes + ' min';
    clinicStatus(row.insertCell(), service.is_active ? 'Active' : 'Inactive', service.is_active);
    const actions = row.insertCell();
    clinicAction(actions, 'Edit', () => editService(service));
    clinicAction(
      actions,
      'Deactivate',
      async (button) => {
        if (!confirm('Deactivate ' + service.name + '?')) return;
        button.disabled = true;
        try {
          await clinicApi(
            servicesUrl + '/' + service.service_id,
            clinicJson('PATCH', { is_active: false }),
          );
          await loadServices();
        } catch (error) {
          alert(error.message);
        } finally {
          button.disabled = false;
        }
      },
      { danger: true, disabled: !service.is_active },
    );
  });
}

const paginateServices = clinicPager(6, 'services', renderServices);

function filterServices(reset = false) {
  const search = serviceSearch.value.trim().toLowerCase();
  const matches = services.filter((service) =>
    [serviceCode(service.service_id), service.name, service.description].some((value) =>
      value?.toLowerCase().includes(search),
    ),
  );
  paginateServices(matches, services.length, reset);
}

async function loadServices() {
  try {
    services = await clinicApi(servicesUrl);
    servicesError = '';
    const active = services.filter((service) => service.is_active).length;
    setClinicStats([services.length, active, services.length - active]);
  } catch (error) {
    services = [];
    servicesError = error.message;
    setClinicStats(['–', '–', '–']);
  }
  filterServices();
}

serviceSearch.addEventListener('input', () => filterServices(true));

serviceDialog.addEventListener('close', () => {
  serviceForm.reset();
  delete serviceForm.dataset.editingId;
  serviceTitle.textContent = 'Add Service';
  saveService.textContent = 'Add Service';
});

serviceForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const name = serviceName.value.trim();
  const duration = Number(serviceDuration.value);
  if (!name || name.length > 100 || ![15, 30, 45, 60].includes(duration)) {
    alert('Enter a service name and choose a duration of 15, 30, 45 or 60 minutes.');
    return;
  }

  const id = serviceForm.dataset.editingId;
  saveService.disabled = true;
  try {
    const saved = await clinicApi(
      id ? servicesUrl + '/' + id : servicesUrl,
      clinicJson(id ? 'PATCH' : 'POST', {
        name,
        description: serviceDescription.value.trim(),
        duration_minutes: duration,
      }),
    );
    const savedId = id || saved.service_id;
    serviceForm.dataset.editingId = savedId;
    serviceTitle.textContent = 'Edit Service';
    saveService.textContent = 'Save Changes';
    await servicePhoto.save(savedId);
    serviceDialog.close();
    await loadServices();
  } catch (error) {
    alert(error.message);
  } finally {
    saveService.disabled = false;
  }
});

loadServices();
