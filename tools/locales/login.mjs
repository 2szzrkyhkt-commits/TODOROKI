// The authentication API returns original Japanese error messages on every locale.
// Keep those values as lookup keys and present the corresponding localized text.
export function localizeLoginErrors(script, locale, translate, worker) {
  const receivedError = 'data?.error';
  if (!script.includes(receivedError)) return script;
  const messages = {};
  const auth = worker.slice(worker.indexOf("if (!['/api/auth/request'"));
  for (const match of auth.matchAll(/\berror\s*:\s*'([^'\n]+)'/g)) {
    const original = match[1];
    if (/[ぁ-ヿ㐀-鿿]/u.test(original)) messages[original] = translate(original, locale);
  }
  const literals = JSON.stringify(messages).replace(/[\u0080-\uFFFF]/g,
    char => '\\u' + char.charCodeAt(0).toString(16).padStart(4, '0'));
  return script.replace(receivedError, () => '(' + literals + '[' + receivedError + '] || ' + receivedError + ')');
}
