import test from 'node:test';
import assert from 'node:assert/strict';
import { isDesktopDevice } from '../public/platform.js';

const windows = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36';
const mac = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15';
test('Desktop operating systems, including touchscreen Windows laptops, are supported', () => {
  assert.equal(isDesktopDevice({ userAgent: windows, platform: 'Win32', maxTouchPoints: 10 }), true);
  assert.equal(isDesktopDevice({ userAgent: mac, platform: 'MacIntel' }), true);
  assert.equal(isDesktopDevice({ userAgent: 'Mozilla/5.0 (X11; Linux x86_64) Chrome/131.0.0.0' }), true);
  assert.equal(isDesktopDevice({ userAgent: 'Mozilla/5.0 (X11; CrOS x86_64 16093.0.0) Chrome/131.0.0.0' }), true);
});
test('Phones and tablets stay unsupported regardless of their screen size', () => {
  for (const userAgent of [
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Mobile Safari/604.1',
    'Mozilla/5.0 (Linux; Android 14; Pixel 9) Chrome/131.0.0.0 Mobile Safari/537.36',
    'Mozilla/5.0 (Linux; Android 14; SM-X810) Chrome/131.0.0.0 Safari/537.36',
    'Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) Version/18.0 Safari/605.1.15'
  ]) assert.equal(isDesktopDevice({ userAgent }), false);
  assert.equal(isDesktopDevice({ userAgent: mac, platform: 'MacIntel', maxTouchPoints: 5 }), false);
  assert.equal(isDesktopDevice({ userAgent: windows, mobile: true }), false);
});
test('TVs, consoles, and unknown clients do not open the desktop app', () => {
  for (const userAgent of ['Mozilla/5.0 (X11; Linux) SMART-TV Tizen/8.0', 'Mozilla/5.0 (Windows NT 10.0; Xbox)', 'Mozilla/5.0 (PlayStation 5)', 'node', '']) assert.equal(isDesktopDevice({ userAgent }), false);
});
