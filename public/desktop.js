import { isDesktopDevice } from './platform.js';

const supported = isDesktopDevice({
  userAgent: navigator.userAgent,
  platform: navigator.platform,
  maxTouchPoints: navigator.maxTouchPoints,
  mobile: navigator.userAgentData?.mobile === true
});

document.documentElement.dataset.device = supported ? 'desktop' : 'unsupported';
document.querySelector('#desktop-only').hidden = supported;
document.querySelector('#desktop-app').hidden = true;

// Unsupported devices never initialize the app or its data requests.
if (supported) {
  await import('./app.js');
  document.querySelector('#desktop-app').hidden = false;
}
