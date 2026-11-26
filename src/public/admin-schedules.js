const scheduleDateInput = document.getElementById('scheduleDate');
const clinicDateFormatter = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Singapore' });

function refreshMinimumScheduleDate() {
  scheduleDateInput.min = clinicDateFormatter.format(new Date());
}

refreshMinimumScheduleDate();
scheduleDateInput.addEventListener('focus', refreshMinimumScheduleDate);

async function loadDoctorOptions() {
  const doctorSelect = document.getElementById('doctorId');

  try {
    // Get active doctors from the public API.
    const response = await fetch('/api/doctors');

    if (!response.ok) {
      throw new Error('Failed to load doctors.');
    }

    const doctors = await response.json();

    // Clear previous options.
    doctorSelect.innerHTML = '';

    // Add placeholder.
    const placeholder = document.createElement('option');
    placeholder.value = '';
    placeholder.textContent = 'Select a doctor';
    doctorSelect.appendChild(placeholder);

    // Add doctors to the dropdown.
    doctors.forEach((doctor) => {
      const option = document.createElement('option');

      option.value = doctor.doctor_id;
      option.textContent = doctor.name;

      doctorSelect.appendChild(option);
    });

  } catch (error) {
    console.error('Error loading doctors:', error);

    document.getElementById('formMessage').textContent =
      'Unable to load doctors. Please try again.';
  }
}

// Load doctors when the webpage is ready.
document.addEventListener('DOMContentLoaded', loadDoctorOptions);


async function loadSchedules() {
  const table = document.getElementById('schedulesTable');
  const message = document.getElementById('scheduleMessage');

  table.innerHTML = '';
  message.textContent = 'Loading doctor schedules...';

  try {
    const response = await fetch('/api/admin/doctor-schedules');

    // Handle authentication.
    if (response.status === 401) {
      message.textContent =
        'Please log in as Admin to view doctor schedules.';
      return;
    }

    if (response.status === 403) {
      message.textContent =
        'Only Admin users can view doctor schedules.';
      return;
    }

    if (!response.ok) {
      throw new Error('Failed to retrieve schedules.');
    }

    const schedules = await response.json();

    if (schedules.length === 0) {
      message.textContent = 'No doctor schedules found.';
      return;
    }

    message.textContent =
      `${schedules.length} doctor schedule(s) found.`;

    schedules.forEach((schedule) => {
      const row = table.insertRow();

      const date = new Date(schedule.date)
        .toLocaleDateString('en-SG', {
          day: '2-digit',
          month: 'short',
          year: 'numeric',
          timeZone: 'Asia/Singapore'
        });

      [
        schedule.doctor_name,
        date,
        schedule.start_time.slice(0, 5),
        schedule.end_time.slice(0, 5)
      ].forEach((value) => {
        const cell = row.insertCell();
        cell.textContent = value;
      });

      
        const actionsCell = row.insertCell();

        const editButton = document.createElement('button');
        editButton.type = 'button';
        editButton.textContent = 'Edit';

        editButton.addEventListener('click', () => {
        const form = document.getElementById('scheduleForm');

        // Remember which schedule is being edited.
        form.dataset.editingId = schedule.schedule_id;

        // Fill the form with existing schedule details.
        document.getElementById('doctorId').value =
            String(schedule.doctor_id);

        document.getElementById('scheduleDate').value =
            schedule.date;

        document.getElementById('startTime').value =
            schedule.start_time.slice(0, 5);

        document.getElementById('endTime').value =
            schedule.end_time.slice(0, 5);

        // Doctor cannot be changed when editing.
        document.getElementById('doctorId').disabled = true;

        document.getElementById('saveSchedule').textContent =
            'Save Changes';

        document.getElementById('cancelEdit').hidden = false;

        document.querySelector('#scheduleForm')
            .closest('section')
            .querySelector('h2')
            .textContent = 'Edit Doctor Schedule';

        document.getElementById('formMessage').textContent =
            'Editing schedule #' + schedule.schedule_id;

        form.scrollIntoView({ behavior: 'smooth' });
        });

        actionsCell.appendChild(editButton);

        
        const deleteButton = document.createElement('button');

        deleteButton.type = 'button';
        deleteButton.textContent = 'Delete';

        deleteButton.addEventListener('click', async () => {
        const confirmed = confirm(
            `Are you sure you want to delete the schedule for ` +
            `${schedule.doctor_name} on ${schedule.date}?`
        );

        if (!confirmed) {
            return;
        }

        const message = document.getElementById('scheduleMessage');

        deleteButton.disabled = true;
        message.textContent = 'Deleting schedule...';

        try {
            const response = await fetch(
            `/api/admin/doctor-schedules/${schedule.schedule_id}`,
            {
                method: 'DELETE'
            }
            );

            const result = await response.json();

            if (response.status === 401) {
            message.textContent =
                'Please log in as Admin to delete schedules.';
            return;
            }

            if (response.status === 403) {
            message.textContent =
                'Only Admin users can delete schedules.';
            return;
            }

            if (response.status === 409) {
            message.textContent =
                result.error || result.message ||
                'Cannot delete this schedule because of existing bookings.';
            return;
            }

            if (!response.ok) {
            message.textContent =
                result.error || result.message ||
                'Unable to delete schedule.';
            return;
            }

            await loadSchedules();

            document.getElementById('scheduleMessage').textContent =
            'Schedule deleted successfully!';

        } catch (error) {
            console.error('Error deleting schedule:', error);

            message.textContent =
            'Unable to connect to the server.';

        } finally {
            deleteButton.disabled = false;
        }
        });

        actionsCell.appendChild(deleteButton);


    });

  } catch (error) {
    console.error('Error loading schedules:', error);
    message.textContent =
      'Unable to load doctor schedules. Please try again.';
  }
}

// Load schedules when the webpage is ready.
document.addEventListener('DOMContentLoaded', loadSchedules);



document.getElementById('scheduleForm').addEventListener(
  'submit',
  async (event) => {
    event.preventDefault();

    const form = document.getElementById('scheduleForm');
    const message = document.getElementById('formMessage');
    const saveButton = document.getElementById('saveSchedule');

    const editingId = form.dataset.editingId;
    const isEditing = Boolean(editingId);

    const doctorId = Number(
      document.getElementById('doctorId').value
    );

    refreshMinimumScheduleDate();
    const date = scheduleDateInput.value;
    const startTime = document.getElementById('startTime').value;
    const endTime = document.getElementById('endTime').value;

    if (!Number.isSafeInteger(doctorId) || doctorId <= 0) {
      message.textContent = 'Please select a doctor.';
      return;
    }

    if (!date || !startTime || !endTime) {
      message.textContent = 'Please complete all fields.';
      return;
    }

    if (date < scheduleDateInput.min) {
      message.textContent = 'Working date must be today or later (Singapore time).';
      return;
    }

    if (startTime >= endTime) {
      message.textContent =
        'Start time must be earlier than end time.';
      return;
    }

    const url = isEditing
      ? `/api/admin/doctor-schedules/${editingId}`
      : '/api/admin/doctor-schedules';

    const method = isEditing ? 'PUT' : 'POST';

    const payload = {
      date,
      start_time: startTime,
      end_time: endTime
    };

    if (!isEditing) {
      payload.doctor_id = doctorId;
    }

    saveButton.disabled = true;
    message.textContent = 'Saving schedule...';

    try {
      const response = await fetch(url, {
        method,
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(payload)
      });

      const result = await response.json();

      if (response.status === 401) {
        message.textContent =
          'Please log in as Admin to manage schedules.';
        return;
      }

      if (response.status === 403) {
        message.textContent =
          'Only Admin users can manage schedules.';
        return;
      }

      if (!response.ok) {
        message.textContent =
          result.error || result.message ||
          'Unable to save schedule.';
        return;
      }

      // Reset the form after a successful request.
      form.reset();
      delete form.dataset.editingId;

      document.getElementById('doctorId').disabled = false;
      document.getElementById('saveSchedule').textContent =
        'Add Schedule';
      document.getElementById('cancelEdit').hidden = true;

      form.closest('section').querySelector('h2')
        .textContent = 'Add Doctor Schedule';

      message.textContent = isEditing
        ? 'Schedule updated successfully!'
        : 'Schedule added successfully!';

      await loadSchedules();

    } catch (error) {
      console.error('Error saving schedule:', error);
      message.textContent =
        'Unable to connect to the server.';

    } finally {
      saveButton.disabled = false;
    }
  }
);


document.getElementById('cancelEdit').addEventListener(
  'click',
  () => {
    const form = document.getElementById('scheduleForm');

    form.reset();
    delete form.dataset.editingId;

    document.getElementById('doctorId').disabled = false;

    document.getElementById('saveSchedule').textContent =
      'Add Schedule';

    document.getElementById('cancelEdit').hidden = true;

    form.closest('section').querySelector('h2')
      .textContent = 'Add Doctor Schedule';

    document.getElementById('formMessage').textContent =
      'Editing cancelled.';
  }
);

