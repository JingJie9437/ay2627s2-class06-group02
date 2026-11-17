
async function loadDoctors() {
  const table = document.getElementById('doctorsTable');

  try {
    const response = await fetch('/api/admin/doctors');

    if (response.status === 401 || response.status === 403) {
      table.innerHTML = '';

      const row = table.insertRow();
      const cell = row.insertCell();
      cell.colSpan = 4;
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
      cell.colSpan = 4;
      cell.textContent = 'No doctors found.';
      return;
    }

    
    doctors.forEach((doctor) => {
      const row = table.insertRow();

      // Display doctor details.
      [
          doctor.name,
          doctor.specialisation,
          doctor.is_active ? 'Active' : 'Inactive'
      ].forEach((value) => {
          const cell = row.insertCell();
          cell.textContent = value;
      });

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

      });


  } catch (error) {
    console.error(error);
    table.innerHTML = '';

    const row = table.insertRow();
    const cell = row.insertCell();
    cell.colSpan = 4;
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

document.addEventListener('DOMContentLoaded', loadDoctors);
