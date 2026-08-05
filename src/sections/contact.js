// Contact / Collab form. Wire submitUrl to your form backend of choice
// (Formspree, Resend, a small serverless function, etc).
export function initContact() {
  const form = document.getElementById('contact-form');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(form));

    // TODO: replace with real endpoint
    console.log('Contact form submitted', data);
    form.reset();
  });
}
