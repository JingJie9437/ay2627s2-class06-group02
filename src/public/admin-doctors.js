
async function loadDoctors() {
  const table = document.getElementById('doctorsTable');

  try {
    const response = await fetch('/api/admin/doctors');

    if (response.status === 401 || response.status === 403) {
      table.innerHTML = '';

      const row = table.insertRow();
      const cell = row.insertCell();
      cell.colSpan = 5;
      cell.textContent = 'Please log in as Admin to view doctor records.';
      return;
    }

    if (!response.ok) {
      throw new Error('Failed to load doctors.');
    }

    const doctors = await response.json();
    table.innerHTML = '';

    if (doctors.length === 0) {
      const row = table.insertRow();
      const cell = row.insertCell();
      cell.colSpan = 5;
      cell.textContent = 'No doctors found.';
      return;
    }

    
    doctors.forEach((doctor) => {
      const row = table.insertRow();

      // Display doctor details.
      // Display doctor name and specialisation.
      [
          doctor.name,
          doctor.specialisation
      ].forEach((value) => {
          const cell = row.insertCell();
          cell.textContent = value;
      });

      // Display services assigned to this doctor.
      const servicesCell = row.insertCell();
      servicesCell.textContent = 'Loading...';

      fetch(`/api/admin/doctors/${doctor.doctor_id}/services`)
          .then((response) => {
              if (!response.ok) {
                  throw new Error('Failed to load assigned services.');
              }
              return response.json();
          })
          .then((services) => {
              servicesCell.textContent = services.length > 0
                  ? services.map((service) => service.name).join(', ')
                  : 'Not assigned';
          })
          .catch((error) => {
              console.error(error);
              servicesCell.textContent = 'Unable to load';
          });

      // Display doctor status.
      const statusCell = row.insertCell();
      statusCell.textContent = doctor.is_active
          ? 'Active'
          : 'Inactive';

      // Create Edit button.
      const actionsCell = row.insertCell();

      const editButton = document.createElement('button');
      editButton.type = 'button';
      editButton.textContent = 'Edit';

      editButton.addEventListener('click', () => {
          const form = document.getElementById('doctorForm');

          // Fill the form with existing doctor details.
          document.getElementById('doctorName').value = doctor.name;
          document.getElementById('specialisation').value =
          doctor.specialisation;

          // Store the selected doctor ID.
          form.dataset.editingId = doctor.doctor_id;

          // Change the button label.
          form.querySelector('button[type="submit"]').textContent =
          'Save Changes';

          // Change the form heading.
          form.closest('section').querySelector('h2').textContent =
          'Edit Doctor';

          // Move to the form.
          form.scrollIntoView({ behavior: 'smooth' });
      });

      actionsCell.appendChild(editButton);

      // Create Deactivate button.
      const deactivateButton = document.createElement('button');
      deactivateButton.type = 'button';
      deactivateButton.textContent = 'Deactivate';

      // An inactive doctor cannot be deactivated again.
      deactivateButton.disabled = !doctor.is_active;

      deactivateButton.addEventListener('click', async () => {
        const confirmed = confirm(
          `Are you sure you want to deactivate ${doctor.name}?`
        );

        if (!confirmed) {
          return;
        }

        try {
          const response = await fetch(
            `/api/admin/doctors/${doctor.doctor_id}`,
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
              alert('Please log in as Admin.');
            } else if (response.status === 403) {
              alert('Only Admin users can deactivate doctors.');
            } else {
              alert(result.error || 'Unable to deactivate doctor.');
            }
            return;
          }

          alert(`${doctor.name} has been deactivated.`);
          await loadDoctors();

        } catch (error) {
          console.error('Error deactivating doctor:', error);
          alert('Unable to connect to the server.');
        }
      });

      actionsCell.appendChild(deactivateButton);

      const deleteButton = document.createElement('button');
      deleteButton.type = 'button';
      deleteButton.textContent = 'Delete';
      deleteButton.addEventListener('click', async () => {
        if (!confirm(`Permanently delete ${doctor.name}, their assignments and schedules?`)) return;

        deleteButton.disabled = true;
        try {
          const response = await fetch(`/api/admin/doctors/${doctor.doctor_id}`, { method: 'DELETE' });
          const result = await response.json();
          if (!response.ok) {
            alert(result.error || 'Unable to delete doctor.');
            return;
          }

          await Promise.all([loadDoctors(), loadAssignmentOptions()]);
        } catch (error) {
          console.error('Error deleting doctor:', error);
          alert('Unable to connect to the server.');
        } finally {
          deleteButton.disabled = false;
        }
      });
      actionsCell.appendChild(deleteButton);

      });


  } catch (error) {
    console.error(error);
    table.innerHTML = '';

    const row = table.insertRow();
    const cell = row.insertCell();
    cell.colSpan = 5;
    cell.textContent = 'Unable to load doctors.';
  }
}

// Handle Add Doctor form.
document.getElementById('doctorForm').addEventListener('submit', async (event) => {
  event.preventDefault();

  const name = document.getElementById('doctorName').value.trim();
  const specialisation = document.getElementById('specialisation').value.trim();

  if (!name || !specialisation) {
    alert('Please complete all fields.');
    return;
  }

  try {
    const form = document.getElementById('doctorForm');
    const editingId = form.dataset.editingId;
    const isEditing = Boolean(editingId);

    const url = isEditing
    ? `/api/admin/doctors/${editingId}`
    : '/api/admin/doctors';

    const response = await fetch(url, {
    method: isEditing ? 'PATCH' : 'POST',
        headers: {
            'Content-Type': 'application/json'
        },
        body: JSON.stringify({
            name,
            specialisation
        })
    });

    const result = await response.json();

    if (!response.ok) {
      if (response.status === 401) {
        alert('Please log in as Admin before adding doctors.');
      } else if (response.status === 403) {
        alert('Only Admin users can add doctors.');
      } else {
        alert(result.error || 'Unable to add doctor.');
      }
      return;
    }

    alert(isEditing
    ? 'Doctor updated successfully!'
    : 'Doctor added successfully!'
    );

    form.reset();
    delete form.dataset.editingId;

    form.querySelector('button[type="submit"]').textContent =
    'Add Doctor';

    form.closest('section').querySelector('h2').textContent =
    'Add New Doctor';

    await loadDoctors();

  } catch (error) {
    console.error(error);
    alert('Unable to connect to the server.');
  }
});


async function loadAssignmentOptions() {
  const doctorSelect = document.getElementById('assignedDoctor');
  const serviceSelect = document.getElementById('assignedService');

  try {
    // Retrieve active doctors and services.
    const [doctorResponse, serviceResponse] = await Promise.all([
      fetch('/api/doctors'),
      fetch('/api/services')
    ]);

    if (!doctorResponse.ok || !serviceResponse.ok) {
      throw new Error('Failed to load doctors or services.');
    }

    const doctors = await doctorResponse.json();
    const services = await serviceResponse.json();

    // Clear old options, keeping the placeholders.
    doctorSelect.length = 1;
    serviceSelect.length = 1;

    // Add doctor choices.
    doctors.forEach((doctor) => {
      const option = document.createElement('option');
      option.value = doctor.doctor_id;
      option.textContent = doctor.name;
      doctorSelect.appendChild(option);
    });

    // Add service choices.
    services.forEach((service) => {
      const option = document.createElement('option');
      option.value = service.service_id;
      option.textContent = service.name;
      serviceSelect.appendChild(option);
    });

  } catch (error) {
    console.error('Error loading assignment options:', error);
    alert('Unable to load doctor and service options.');
  }
}

document.addEventListener('DOMContentLoaded', loadAssignmentOptions);

document.addEventListener('DOMContentLoaded', loadDoctors);


document.getElementById('assignmentForm').addEventListener('submit', async (event) => {
  event.preventDefault();

  const doctorId = Number(
    document.getElementById('assignedDoctor').value
  );

  const serviceId = Number(
    document.getElementById('assignedService').value
  );

  // Validate the selections.
  if (
    !Number.isSafeInteger(doctorId) || doctorId <= 0 ||
    !Number.isSafeInteger(serviceId) || serviceId <= 0
  ) {
    alert('Please select a doctor and a service.');
    return;
  }

  try {
    const response = await fetch(
      `/api/admin/doctors/${doctorId}/services`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          service_id: serviceId
        })
      }
    );

    const result = await response.json();

    if (!response.ok) {
      if (response.status === 401) {
        alert('Please log in as Admin before assigning services.');
      } else if (response.status === 403) {
        alert('Only Admin users can assign services.');
      } else if (response.status === 409) {
        alert(result.error || 'This assignment already exists.');
      } else {
        alert(result.error || 'Unable to assign service.');
      }

      return;
    }

    alert('Doctor successfully assigned to service!');
    await loadDoctors();

    // Reset dropdowns after a successful assignment.
    document.getElementById('assignmentForm').reset();

  } catch (error) {
    console.error('Error assigning doctor to service:', error);
    alert('Unable to connect to the server.');
  }
});
