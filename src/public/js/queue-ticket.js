window.QNextTicketLabel = (number, serviceName) => {
  if (!number) return 'Not issued';
  const prefixes = new Map([
    ['general consultation', 'A'],
    ['health screening', 'B'],
  ]);
  const prefix = prefixes.get((serviceName || '').trim().toLowerCase()) || 'Q';
  return `${prefix}-${String(number).padStart(3, '0')}`;
};
