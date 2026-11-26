
async function loadServices() {
  const table = document.getElementById('servicesTable');
  const searchInput = document.getElementById('serviceSearch');

  try {
    const response = await fetch('/api/admin/services');

    if (!response.ok) {
      throw new Error('Failed to retrieve services');
    }

    const services = await response.json();

    const searchText = searchInput.value.trim().toLowerCase();

    const filteredServices = services.filter((service) => {
      return (
        service.name.toLowerCase().includes(searchText) ||
        (service.description || '').toLowerCase().includes(searchText)
      );
    });

    // Clear previous table rows.
    table.innerHTML = '';

    // Display a message when no services match.
    if (filteredServices.length === 0) {
      const row = table.insertRow();
      const cell = row.insertCell();

      cell.colSpan = 5;
      cell.textContent = searchText
        ? 'No matching services found.'
        : 'No active services found.';

      return;
    }

    // Display the matching services.
    filteredServices.forEach((service) => {
      const row = table.insertRow();

      
      const values = [
        service.name,
        service.description || '-',
        `${service.duration_minutes} minutes`,
        service.is_active ? 'Active' : 'Inactive'
      ];

      values.forEach((value) => {
        const cell = row.insertCell();
        cell.textContent = value;
      });

      // Create an Edit button.
      const actionsCell = row.insertCell();

      const editButton = document.createElement('button');
      editButton.type = 'button';
      editButton.textContent = 'Edit';

      editButton.addEventListener('click', () => {
        // Fill the existing form with the selected service.
        document.getElementById('serviceName').value = service.name;
        document.getElementById('description').value =
          service.description || '';
        document.getElementById('duration').value =
          service.duration_minutes;

        // Remember which service is being edited.
        const form = document.getElementById('serviceForm');
        form.dataset.editingId = service.service_id;

        // Change the submit button label.
        const submitButton = form.querySelector('button[type="submit"]');

        if (submitButton) {
          submitButton.textContent = 'Save Changes';
        }
      });

      actionsCell.appendChild(editButton);

      const deactivateButton = document.createElement('button');
      deactivateButton.type = 'button';
      deactivateButton.textContent = 'Deactivate';

      deactivateButton.addEventListener('click', async () => {
        const confirmed = confirm(
          `Are you sure you want to deactivate ${service.name}?`
        );

        if (!confirmed) {
          return;
        }

        try {
          const response = await fetch(
            `/api/admin/services/${service.service_id}`,
            {
              method: 'PATCH',
              headers: {
                'Content-Type': 'application/json'
              },
              body: JSON.stringify({
                is_active: false
              })
            }
          );

          const result = await response.json();

          if (!response.ok) {
            if (response.status === 401) {
              alert('Please log in as Admin before deactivating services.');
            } else if (response.status === 403) {
              alert('Only Admin users can deactivate services.');
            } else {
              alert(result.error || 'Unable to deactivate service.');
            }
            return;
          }

          alert('Service deactivated successfully.');
          await loadServices();

        } catch (error) {
          console.error('Error deactivating service:', error);
          alert('Unable to connect to the server.');
        }
      });

      actionsCell.appendChild(deactivateButton);


    });

  } catch (error) {
    console.error('Error loading services:', error);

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
  const durationInput = document.getElementById('duration');
  const duration = durationInput.valueAsNumber;

  // Validate the form.
  if (!name || name.length > 100) {
    alert('Enter a service name between 1 and 100 characters.');
    return;
  }

  if (
    !Number.isInteger(duration) ||
    duration < Number(durationInput.min) ||
    duration > Number(durationInput.max)
  ) {
    alert('Duration must be a whole number from 1 to 2,147,483,647 minutes.');
    return;
  }

  // Check whether the Admin is adding or editing.
  const editingId = serviceForm.dataset.editingId;
  const isEditing = Boolean(editingId);

  const url = isEditing
    ? `/api/admin/services/${editingId}`
    : '/api/admin/services';

  const method = isEditing ? 'PATCH' : 'POST';

  try {
    const response = await fetch(url, {
      method,
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        name: name,
        description: description,
        duration_minutes: duration
      })
    });

    const result = await response.json();

    if (!response.ok) {
      if (response.status === 401) {
        alert('Please log in as Admin before saving services.');
      } else if (response.status === 403) {
        alert('Only Admin users can manage services.');
      } else {
        alert(result.error || 'Unable to save service.');
      }
      return;
    }

    alert(isEditing
      ? 'Service updated successfully!'
      : 'Service added successfully!'
    );

    // Reset the form after a successful save.
    serviceForm.reset();
    delete serviceForm.dataset.editingId;

    const submitButton = serviceForm.querySelector('button[type="submit"]');
    submitButton.textContent = 'Add Service';

    // Refresh the displayed services.
    await loadServices();

  } catch (error) {
    console.error('Error saving service:', error);
    alert('Unable to connect to the server.');
  }
});



document.addEventListener('DOMContentLoaded', loadServices);
document
  .getElementById('serviceSearch')
  .addEventListener('input', loadServices);
