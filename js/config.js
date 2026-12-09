// Optional. You can also paste the web app URL into the admin page itself.
// It is the /exec link from the admin sheet, not from a resident order sheet.
// The page checks pin itself, so Open does not wait on the sheet.
// Use the same PIN as the Settings tab. The script still checks that one
// before it reads or changes orders.

export const CONFIG = {
  appsScriptUrl: 'https://script.google.com/macros/s/AKfycbxaFFwz_Oex4tP8YEGyOinceh4DchKAzyt1mUtLFWxTuya9lcOL86MuPsAGVqBM3tA7Gg/exec',
  pin: '1088',
};
