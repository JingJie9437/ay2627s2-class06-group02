/* global AdminUI */
(() => {
  const { byId, message, request, authorize, cell, option, ticketLabel } = AdminUI;
  let busy = false;
  let authorized = false;
  let tickets = [];
  function render() {
    const active = tickets.find((ticket) => ['CALLED', 'IN_CONSULTATION'].includes(ticket.status));
    byId('currentTicket').textContent = active ? ticketLabel(active.queue_number) : '—';
    byId('currentPatient').textContent = active
      ? `${active.full_name} · doctor #${active.doctor_id}`
      : 'No current patient';
    byId('callNext').disabled =
      busy ||
      !byId('queueService').value ||
      Boolean(active) ||
      !tickets.some((ticket) => ticket.status === 'WAITING');
    byId('complete').disabled = busy || active?.status !== 'CALLED';
    byId('queueRows').replaceChildren();
    for (const ticket of tickets) {
      const row = document.createElement('tr');
      for (const value of [
        ticketLabel(ticket.queue_number),
        ticket.full_name,
        `#${ticket.doctor_id}`,
        ticket.service_name,
        ticket.status.replaceAll('_', ' '),
      ])
        cell(row, value);
      byId('queueRows').append(row);
    }
    byId('empty').hidden = tickets.length > 0;
    byId('empty').textContent = byId('queueService').value
      ? 'No tickets for this service today.'
      : 'Choose a service to load its queue.';
  }
  function setBusy(value) {
    busy = value;
    byId('refresh').disabled = value;
    byId('queueService').disabled = value;
    render();
  }
  async function load() {
    const serviceId = byId('queueService').value;
    tickets = serviceId
      ? (await request(`/api/admin/queue?serviceId=${encodeURIComponent(serviceId)}`)).tickets
      : [];
    render();
  }
  async function refresh() {
    if (!authorized || busy) return;
    setBusy(true);
    try {
      await load();
      message('Queue is up to date.');
    } catch (error) {
      tickets = [];
      render();
      message(error.message, true);
    } finally {
      setBusy(false);
    }
  }
  async function action(kind) {
    if (busy) return;
    setBusy(true);
    let saved = false;
    try {
      const active = tickets.find((ticket) => ticket.status === 'CALLED');
      const url =
        kind === 'call'
          ? '/api/admin/queue/call-next'
          : `/api/admin/queue/${active.ticket_id}/complete`;
      const { ticket } = await request(url, {
        method: 'POST',
        body: JSON.stringify({ serviceId: Number(byId('queueService').value) }),
      });
      saved = true;
      await load();
      message(`${ticketLabel(ticket.queue_number)} ${kind === 'call' ? 'called' : 'completed'}.`);
    } catch (error) {
      // A response can fail after a transaction committed. Refresh rather than
      // silently retrying a state-changing request or leaving stale actions.
      try {
        await load();
      } catch {
        tickets = [];
        render();
      }
      message(saved ? `Action was saved; refresh failed: ${error.message}` : error.message, true);
    } finally {
      setBusy(false);
    }
  }
  byId('refresh').addEventListener('click', refresh);
  byId('queueService').addEventListener('change', () => {
    tickets = [];
    render();
    refresh();
  });
  byId('callNext').addEventListener('click', () => action('call'));
  byId('complete').addEventListener('click', () => action('complete'));
  authorize().then(async (ok) => {
    authorized = ok;
    if (!ok) return;
    try {
      const { appointments } = await request('/api/admin/appointments');
      const seen = new Set();
      for (const appointment of appointments)
        if (!seen.has(appointment.service_id)) {
          seen.add(appointment.service_id);
          option(byId('queueService'), appointment.service_id, appointment.service_name);
        }
      message('Choose a service to manage its queue.');
    } catch (error) {
      message(error.message, true);
    }
  });
})();
