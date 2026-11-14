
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

document.addEventListener('DOMContentLoaded', loadServices);
