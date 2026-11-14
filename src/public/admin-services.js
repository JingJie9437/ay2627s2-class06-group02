
async function loadServices() {
  const table = document.getElementById('servicesTable');

  try {
    const response = await fetch('/api/services');

    if (!response.ok) {
      throw new Error('Failed to retrieve services');
    }

    const services = await response.json();
    table.innerHTML = '';

    if (services.length === 0) {
      const row = table.insertRow();
      const cell = row.insertCell();
      cell.colSpan = 5;
      cell.textContent = 'No active services found.';
      return;
    }

    services.forEach((service) => {
      const row = table.insertRow();

      const values = [
        service.name,
        service.description || '-',
        `${service.duration_minutes} minutes`,
        service.is_active ? 'Active' : 'Inactive',
        '—'
      ];

      values.forEach((value) => {
        const cell = row.insertCell();
        cell.textContent = value;
      });
    });
  } catch (error) {
    console.error(error);
    table.innerHTML = '';

    const row = table.insertRow();
    const cell = row.insertCell();
    cell.colSpan = 5;
    cell.textContent = 'Unable to load services.';
  }
}

const serviceForm = document.getElementById('serviceForm');

serviceForm.addEventListener('submit', async (event) => {
  event.preventDefault();

  const name = document.getElementById('serviceName').value.trim();
  const description = document.getElementById('description').value.trim();
  const durationMinutes = Number(
    document.getElementById('duration').value
  );

  if (!name) {
    alert('Please enter a service name.');
    return;
  }

  if (
    !Number.isInteger(durationMinutes) ||
    durationMinutes <= 0
  ) {
    alert('Duration must be a positive whole number.');
    return;
  }

  // Backend creation API will be connected next.
  alert(`Validated service: ${name} (${durationMinutes} minutes)`);
});


document.addEventListener('DOMContentLoaded', loadServices);
