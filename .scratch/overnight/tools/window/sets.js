/* The moments worth checking, by name. */
const day = (d, z = '+05:30') => (t) => ({ t: `${d}T${t}${z}`, n: t });
export const SETS = {
  xmas: ['05:00','05:30','05:55','06:15','06:35','06:50','08:00','12:00','16:30','17:30','17:50','18:10','18:30','19:30','23:55'].map(day('2026-12-24')),
  five: ['04:40','04:55','05:00','05:05','05:10','05:15','05:20','05:25','05:35','05:45','06:00','06:20'].map(day('2026-12-24')),
  light: [day('2026-12-24')('05:00'), day('2026-12-24')('05:55'), day('2026-12-24')('06:52'), day('2026-12-24')('08:00'), day('2026-12-24')('12:00'), day('2026-12-24')('17:25'), day('2026-12-24')('18:05'),
    { t: '2026-12-09T01:00+05:30', n: 'new moon' }, { t: '2026-06-20T23:00+10:00', zone: 'Australia/Sydney', n: 'sydney winter' },
    { t: '2026-07-10T17:00+05:30', n: 'rain day', w: { rain: 1, cover: .75, ice: 0, thick: 24 } }, { t: '2026-07-10T18:58+05:30', n: 'rain dusk', w: { rain: 1, cover: .5, ice: 0.3, thick: 20 } }, { t: '2026-12-24T22:00+05:30', n: 'rain night', w: { rain: 1, cover: .4, ice: .3, thick: 20 } }],
  places: [
    { t: '2026-06-21T12:00+05:30', n: 'noon jun india' },
    { t: '2026-12-24T00:00+05:30', n: 'midnight full' },
    { t: '2026-12-09T01:00+05:30', n: 'new moon' },
    { t: '2026-07-13T23:00+05:30', n: 'new moon july' },
    { t: '2026-12-24T21:00+11:00', zone: 'Australia/Sydney', n: 'sydney 21:00' },
    { t: '2026-06-20T23:00+10:00', zone: 'Australia/Sydney', n: 'sydney winter' },
    { t: '2026-06-21T00:30+02:00', zone: 'Arctic/Longyearbyen', n: 'polar summer 00:30' },
    { t: '2026-12-21T12:00+01:00', zone: 'Arctic/Longyearbyen', n: 'polar noon dec' },
    { t: '2026-12-24T17:00+00:00', zone: 'Nowhere/Land', n: 'unknown 17utc' },
    { t: '2026-09-15T19:20+05:30', n: 'crescent evening' },
    { t: '2026-10-08T05:20+05:30', n: 'thin moon dawn' },
    { t: '2026-06-21T21:40+01:00', zone: 'Europe/London', n: 'london jun 21:40' },
    { t: '2026-12-23T16:00-08:00', zone: 'America/Los_Angeles', n: 'LA 16:00' },
    { t: '2026-12-23T18:30-05:00', zone: 'America/New_York', n: 'NY 18:30' },
    { t: '2026-12-24T21:00+05:30', n: 'before bed' },
  ],
};
