// Device eligibility is separate from window size so a smaller desktop window
// and a Windows touchscreen computer still work normally.
export function isDesktopDevice({ userAgent = '', platform = '', maxTouchPoints = 0, mobile = false } = {}) {
  if (mobile || /Android|iPhone|iPad|iPod|IEMobile|Windows Phone|Tablet|Silk|Kindle|PlayBook|BlackBerry|BB10|Opera Mini|Mobile/i.test(userAgent)) return false;
  // iPadOS can identify itself as a Mac when requesting desktop websites.
  if (/Mac/i.test(platform || userAgent) && maxTouchPoints > 1) return false;
  if (/SmartTV|SMART-TV|HbbTV|Tizen|webOS|PlayStation|Xbox|Nintendo|Oculus|Quest|Watch/i.test(userAgent)) return false;
  return /Windows NT|Macintosh|Mac OS X|X11|Linux|CrOS/i.test(userAgent);
}
