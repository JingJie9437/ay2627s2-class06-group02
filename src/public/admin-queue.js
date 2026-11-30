/* global AdminUI */
(() => {
  const { byId, message, request, authorize, cell, option, ticketLabel } = AdminUI;
  const select = byId('queueService');
  const pollIntervalMs = 5000;
  let busy = false;
  let pendingRefresh;
  let refreshFailed = false;
  let authorized = false;
  let services = [];
  let rooms = [];

  const completionTime = new Intl.DateTimeFormat('en-SG', {
    timeZone: 'Asia/Singapore',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  function updateColumn(column, { id, name, tickets }) {
    const field = (name) => column.querySelector(`[data-field="${name}"]`);
    column.dataset.service = name.trim().toLowerCase();
    field('service').textContent = name;
    const active = tickets.find((t) => ['CALLED', 'IN_CONSULTATION'].includes(t.status));
    const waiting = tickets.filter((t) => t.status === 'WAITING');
    const completed = tickets.filter((t) => t.status === 'COMPLETED');
    const next = waiting[0];
    field('current').textContent = active
      ? ticketLabel(active.queue_number, name)
      : 'No active visit';
    field('current-room').hidden = !active?.room_number;
    field('current-room').textContent = active?.room_number ? 'Room ' + active.room_number : '';
    field('current-patient').textContent = active
      ? active.full_name + ' · ' + active.doctor_name
      : '';
    field('next').textContent = next ? ticketLabel(next.queue_number, name) : 'No patients waiting';
    field('next-patient').textContent = next ? next.full_name + ' · ' + next.doctor_name : '';
    const call = column.querySelector('[data-action="call"]');
    const room = field('room');
    const available = rooms.filter((r) => r.service_id === null);
    const choices = available.map((r) => String(r.room_number));
    const ticketKey = String(next?.ticket_id ?? '');
    if (room.dataset.choices !== choices.join(',')) {
      const selected = room.value;
      room.replaceChildren();
      option(room, '', choices.length ? 'Choose a room' : 'All rooms occupied');
      for (const number of choices) option(room, number, 'Room ' + number);
      room.value = choices.includes(selected) ? selected : '';
      room.dataset.choices = choices.join(',');
    }
    if (room.dataset.ticket !== ticketKey || active) room.value = '';
    room.dataset.ticket = ticketKey;
    room.disabled = busy || Boolean(active) || !next || choices.length === 0;
    const updateCall = () => {
      call.disabled = room.disabled || !room.value;
    };
    updateCall();
    room.onchange = updateCall;
    call.onclick = next ? () => act('call', id, next.ticket_id, name, Number(room.value)) : null;
    const complete = column.querySelector('[data-action="complete"]');
    complete.hidden = !active;
    complete.disabled = busy || active?.status !== 'CALLED';
    complete.onclick = active ? () => act('complete', id, active.ticket_id, name) : null;
    field('count').textContent = String(waiting.length);
    field('no-waiting').hidden = waiting.length > 0;
    const body = column.querySelector('tbody');
    body.replaceChildren();
    for (const ticket of waiting) {
      const row = body.insertRow();
      cell(row, ticketLabel(ticket.queue_number, name));
      const patient = cell(row, ticket.full_name);
      const detail = document.createElement('small');
      detail.textContent = ticket.service_name + ' · ' + ticket.doctor_name;
      patient.append(detail);
      const badge = document.createElement('span');
      badge.className = 'status-pill status-waiting';
      badge.textContent = ticket.status;
      cell(row, '').append(badge);
    }
    const history = column.querySelector('details');
    field('completed-count').textContent = String(completed.length);
    field('history-empty').hidden = Boolean(completed.length);
    const list = history.querySelector('ul');
    list.replaceChildren();
    list.hidden = !completed.length;
    completed.sort((a, b) => (b.completed_at || '').localeCompare(a.completed_at || ''));
    for (const ticket of completed) {
      const item = document.createElement('li');
      const number = document.createElement('strong');
      number.className = 'history-ticket';
      number.textContent = ticketLabel(ticket.queue_number, name);
      const patient = document.createElement('span');
      patient.className = 'history-patient';
      patient.textContent = ticket.full_name;
      const doctor = document.createElement('small');
      doctor.textContent = ticket.doctor_name;
      patient.append(doctor);
      item.append(number, patient);
      if (ticket.completed_at) {
        const time = document.createElement('time');
        time.dateTime = ticket.completed_at;
        time.textContent = completionTime.format(new Date(ticket.completed_at));
        time.setAttribute('aria-label', 'Completed at ' + time.textContent);
        item.append(time);
      }
      list.append(item);
    }
  }

  function render() {
    const board = byId('serviceBoard');
    const existing = new Map(Array.from(board.children, (el) => [el.dataset.serviceId, el]));
    for (const service of services) {
      const id = String(service.id);
      let column = existing.get(id);
      if (!column) {
        column = byId('serviceColumn').content.firstElementChild.cloneNode(true);
        column.dataset.serviceId = id;
        board.append(column);
      }
      existing.delete(id);
      column.hidden = Boolean(select.value && select.value !== id);
      updateColumn(column, service);
    }
    for (const removed of existing.values()) removed.remove();
    byId('empty').hidden = services.length > 0;
  }
  function setBusy(value) {
    busy = value;
    select.disabled = value;
    if (value)
      for (const button of byId('serviceBoard').querySelectorAll('button, select'))
        button.disabled = true;
  }
  async function load() {
    const [{ appointments }, { rooms: latestRooms }] = await Promise.all([
      request('/api/admin/appointments'),
      request('/api/admin/queue/rooms'),
    ]);
    const names = new Map(appointments.map((a) => [a.service_id, a.service_name]));
    for (const room of latestRooms) {
      if (room.service_id !== null) names.set(room.service_id, room.service_name);
    }
    const result = await Promise.all(
      Array.from(names, async ([id, name]) => ({
        id,
        name,
        tickets: (await request('/api/admin/queue?serviceId=' + encodeURIComponent(id))).tickets,
      })),
    );
    if (
      select.options.length !== result.length + 1 ||
      result.some(
        ({ id, name }, i) =>
          select.options[i + 1].value !== String(id) || select.options[i + 1].text !== name,
      )
    ) {
      const selected = select.value;
      select.replaceChildren();
      option(select, '', 'All services');
      for (const service of result) option(select, service.id, service.name);
      select.value = result.some((service) => String(service.id) === selected) ? selected : '';
    }
    const changed =
      JSON.stringify(services) !== JSON.stringify(result) ||
      JSON.stringify(rooms) !== JSON.stringify(latestRooms);
    rooms = latestRooms;
    services = result;
    return changed;
  }
  async function refreshBoard() {
    const initial = !authorized;
    try {
      if (!authorized) authorized = await authorize();
      if (!authorized) return;
      const changed = await load();
      if (initial || changed || refreshFailed) render();
      if (initial || refreshFailed) message('Queue is up to date.');
      refreshFailed = false;
    } catch (error) {
      refreshFailed = true;
      message(error.message, true);
    }
  }
  function refresh() {
    if (!busy && !pendingRefresh) {
      pendingRefresh = refreshBoard().finally(() => {
        pendingRefresh = undefined;
      });
    }
  }
  async function act(kind, serviceId, ticketId, name, roomNumber) {
    if (busy) return;
    setBusy(true);
    let result;
    try {
      await pendingRefresh;
      const url =
        kind === 'call' ? '/api/admin/queue/call-next' : `/api/admin/queue/${ticketId}/complete`;
      const { ticket } = await request(url, {
        method: 'POST',
        ...(kind === 'call' && { body: JSON.stringify({ serviceId, ticketId, roomNumber }) }),
      });
      result = `${ticketLabel(ticket.queue_number, name)} ${kind === 'call' ? 'called' : 'completed'}.`;
    } catch (error) {
      message(error.message, true);
    }
    try {
      await load();
      if (result) message(result);
    } catch (error) {
      services = [];
      refreshFailed = true;
      message([result, 'Could not refresh queues.', error.message].filter(Boolean).join(' '), true);
    } finally {
      setBusy(false);
      render();
    }
  }
  select.addEventListener('change', render);
  window.addEventListener('focus', refresh);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) refresh();
  });
  window.setInterval(refresh, pollIntervalMs);
  refresh();
})();
