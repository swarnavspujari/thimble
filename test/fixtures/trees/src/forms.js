// @ts-check
// Forms with current values: a site search with a query, a booking form with every field kind,
// a long message, a password, checkboxes, a radio group, and a lone filter outside any form.
import { h, page } from '../dsl.js';

const LONG = 'We are a group of six and two of us use wheelchairs, so we need step-free access from the '
  + 'car park to the rooms and to the breakfast room. Please also tell us whether the hotel can store '
  + 'two folding bikes overnight, and whether late check-in after 11 pm is possible on the first night. '
  + 'We would also like a quiet room away from the bar if one is free. Thank you!';

export default page({
  url: 'https://www.saltmarsh-inn.co.uk/book?room=garden',
  title: 'Book a room — Saltmarsh Inn',
  lang: 'en-GB',
  meta: { 'og:site_name': 'Saltmarsh Inn' },
  body: h('body',
    h('header', { role: 'banner' },
      h('form', { role: 'search', name: 'Site search' },
        h('input', { type: 'search', name: 'Search the site', form: { kind: 'text', value: 'dog friendly rooms' } }),
        h('button', { type: 'submit' }, 'Search'))),
    h('main', { role: 'main' },
      h('h1', 'Book a room'),
      h('p', 'Garden room, 2 nights. We hold your room for 15 minutes.'),
      h('label', { cls: 'filter' }, h('input', { type: 'checkbox', name: 'Show only rooms with a sea view', form: { kind: 'checkbox', checked: true } }), ' Show only rooms with a sea view'),
      h('form', { name: 'Your booking', cls: 'booking-form' },
        h('fieldset',
          h('legend', 'Your details'),
          h('label', 'Full name'), h('input', { type: 'text', name: 'Full name', form: { kind: 'text', value: 'Ines Duarte' } }),
          h('label', 'Email'), h('input', { type: 'email', name: 'Email', form: { kind: 'text', value: 'ines.duarte@example.com' } }),
          h('label', 'Phone'), h('input', { type: 'tel', name: 'Phone', form: { kind: 'text', value: '', placeholder: '+44 …' } }),
          h('label', 'Create a password'), h('input', { type: 'password', name: 'Create a password', form: { kind: 'secret' } })),
        h('fieldset', { role: 'radiogroup', name: 'Room type' },
          h('legend', 'Room type'),
          h('input', { type: 'radio', name: 'Garden room', form: { kind: 'radio', checked: true } }), h('label', 'Garden room'),
          h('input', { type: 'radio', name: 'Sea view room', form: { kind: 'radio', checked: false } }), h('label', 'Sea view room')),
        h('label', 'Arrival'), h('input', { type: 'date', name: 'Arrival', form: { kind: 'date', value: '2027-03-12' } }),
        h('label', 'Guests'), h('select', { name: 'Guests', form: { kind: 'select', options: [{ text: '1', selected: false, disabled: false }, { text: '2', selected: true, disabled: false }, { text: '3', selected: false, disabled: false }] } }),
        h('label', 'Budget per night'), h('input', { type: 'range', name: 'Budget per night', form: { kind: 'range', value: '140' } }),
        h('label', 'Message'), h('textarea', { name: 'Message', form: { kind: 'textarea', value: LONG } }),
        h('label', h('input', { type: 'checkbox', name: 'Breakfast included', form: { kind: 'checkbox', checked: true } }), ' Breakfast included'),
        h('label', h('input', { type: 'checkbox', name: 'Send me offers by email', form: { kind: 'checkbox', checked: false } }), ' Send me offers by email'),
        h('button', { type: 'submit' }, 'Book now')))),
});
