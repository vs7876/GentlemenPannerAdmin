export function isScriptUrl(value) {
  try {
    const url = new URL(String(value || '').trim());
    return url.protocol === 'https:'
      && url.hostname === 'script.google.com'
      && url.pathname.endsWith('/exec');
  } catch {
    return false;
  }
}

export async function postAdmin(url, payload) {
  const endpoint = String(url || '').trim();
  if (!isScriptUrl(endpoint)) {
    throw new Error('Paste the admin web app URL that ends in /exec.');
  }

  let response;
  try {
    response = await fetch(endpoint, {
      method: 'POST',
      redirect: 'follow',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(payload),
    });
  } catch {
    throw new Error('Could not reach the admin sheet. Check the connection and try again.');
  }

  let data;
  try {
    data = JSON.parse(await response.text());
  } catch {
    throw new Error('The admin sheet did not answer. Deploy the script as a web app anyone can open, then update the link.');
  }

  if (!data || data.ok !== true) {
    throw new Error((data && data.error) || 'The admin sheet could not do that.');
  }
  return data;
}
