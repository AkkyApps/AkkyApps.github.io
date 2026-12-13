import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const validID = /^[A-Za-z0-9.-]+$/;
const validLocale = /^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/;
const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const hasText = value => typeof value === 'string' && value.trim().length > 0;

function checkObject(value, keys, name) {
  assert(isRecord(value), `${name} must be an object`);
  assert(Object.keys(value).every(key => keys.includes(key)), `Unexpected field in ${name}`);
}

function version(value, name) {
  assert(typeof value === 'string' && /^[0-9]+(?:\.[0-9]+){0,2}$/.test(value), `Invalid ${name}`);
  const parts = value.split('.').map(Number);
  assert(parts.every(Number.isSafeInteger), `Invalid ${name}`);
  return [parts[0], parts[1] ?? 0, parts[2] ?? 0];
}

export function checkAppNotices(document = JSON.parse(readFileSync(
  new URL('../api/v1/app-notices.json', import.meta.url), 'utf8'
))) {
  checkObject(document, ['schemaVersion', 'requiredUpdatesEnabled', 'apps'], 'App notices');
  assert.equal(document.schemaVersion, 1);
  assert.equal(typeof document.requiredUpdatesEnabled, 'boolean');
  assert(isRecord(document.apps), 'apps must be an object keyed by catalog ID');

  for (const [id, app] of Object.entries(document.apps)) {
    assert(validID.test(id), `Invalid catalog ID: ${id}`);
    checkObject(app, ['notice', 'update'], id);
    if (app.notice !== undefined) {
      checkObject(app.notice, ['id', 'localizations'], `${id}.notice`);
      assert(typeof app.notice.id === 'string' && validID.test(app.notice.id), `Invalid notice ID: ${id}`);
      assert(isRecord(app.notice.localizations) && Object.hasOwn(app.notice.localizations, 'en-US'),
        `Missing en-US notice fallback: ${id}`);
      for (const [locale, copy] of Object.entries(app.notice.localizations)) {
        assert(validLocale.test(locale), `Invalid locale: ${locale}`);
        checkObject(copy, ['title', 'message'], `${id}.notice.${locale}`);
        assert(hasText(copy.title) && hasText(copy.message), `Missing notice copy: ${id} ${locale}`);
      }
    }
    if (app.update !== undefined) {
      checkObject(app.update, ['latestVersion', 'minimumSupportedVersion'], `${id}.update`);
      const latest = version(app.update.latestVersion, `${id}.latestVersion`);
      if (app.update.minimumSupportedVersion !== undefined) {
        const minimum = version(app.update.minimumSupportedVersion, `${id}.minimumSupportedVersion`);
        const firstDifference = minimum.findIndex((component, index) => component !== latest[index]);
        assert(firstDifference === -1 || minimum[firstDifference] < latest[firstDifference],
          `Minimum version exceeds latest version: ${id}`);
      }
    }
  }
  return document;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const document = checkAppNotices();
  console.log(`VALID app notices: ${Object.keys(document.apps).length} apps, required updates ${document.requiredUpdatesEnabled ? 'on' : 'off'}`);
}
