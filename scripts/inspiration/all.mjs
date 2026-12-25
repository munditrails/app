// THE list of journey files: build.mjs reads every journey from here, and the daily check (the "Inspire" scheduled
// task) looks at every file named in FILES. A new journey goes into more.mjs; a new file only needs a line here.
//   journeys.mjs  famous historical trips              classics.mjs  classic routes (the usual way people do them)
//   more.mjs      newer additions of any kind          dakar.mjs     the Dakar Rally editions (generated)
import { JOURNEYS as FAMOUS } from './journeys.mjs';
import { CLASSICS } from './classics.mjs';
import { MORE } from './more.mjs';
import { DAKAR } from './dakar.mjs';

export const FILES = ['journeys.mjs', 'classics.mjs', 'more.mjs', 'dakar.mjs'];

// The order the map lists them in: famous journeys, classic routes, newer additions, then the Dakar editions.
export const ALL = [...FAMOUS, ...CLASSICS, ...MORE, ...DAKAR];
