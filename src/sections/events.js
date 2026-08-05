// Upcoming Shows: date, venue/city, ticket link.
const EVENTS = [
  { date: '2026-09-12', city: 'Cairo, EG', venue: 'TBD', ticketUrl: '#' },
  { date: '2026-10-03', city: 'Milan, IT', venue: 'TBD', ticketUrl: '#' },
];

export function initEvents() {
  const list = document.getElementById('events-list');
  EVENTS.forEach((ev) => {
    const li = document.createElement('li');
    li.className = 'events-list__item';
    li.innerHTML = `
      <span class="events-list__date">${formatDate(ev.date)}</span>
      <span class="events-list__location">${ev.venue} — ${ev.city}</span>
      <a class="events-list__link" href="${ev.ticketUrl}" target="_blank" rel="noopener">Tickets</a>
    `;
    list.appendChild(li);
  });
}

function formatDate(iso) {
  return new Date(iso).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}
