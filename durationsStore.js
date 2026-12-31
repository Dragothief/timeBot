// Single shared in-memory copy of durations.json.
// index.js and every command go through this module, so there is only one
// copy of the data: a change made by one (e.g. /timemanipulation) can't be
// overwritten by another writing back a stale copy.
const fs = require('fs');
const { writeFileAtomic } = require('./atomicWrite');

const DURATIONS_FILE = 'durations.json';
let data = null;

function get() {
  if (!data) {
    data = fs.existsSync(DURATIONS_FILE)
      ? JSON.parse(fs.readFileSync(DURATIONS_FILE, 'utf8'))
      : {};
  }
  return data;
}

function save() {
  writeFileAtomic(DURATIONS_FILE, JSON.stringify(get(), null, 2));
}

module.exports = { get, save };
