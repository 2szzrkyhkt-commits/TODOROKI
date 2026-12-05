// The Japanese contact form already collects explicit consent before posting.
// Translated pages explain that form and link to it before visitors enter any data.
import {parseFragment} from 'parse5';

const guidance = {
  en: {
    introduction: 'To send TODOROKI a question, comment or other message, use the contact form on the Japanese page.',
    fields: 'What to enter on the Japanese form',
    name: 'Your name (a nickname is fine)',
    email: 'Email address',
    message: 'Your message',
    warning: 'Do not enter sensitive information such as authentication credentials, financial account details or health information.',
    consent: 'Before submitting, you must agree that your name, email address, message and communication data will be sent to Formspree in the United States so TODOROKI can receive your inquiry.',
    transfer: 'Where your data is processed and how it is protected',
    action: 'Open the Japanese contact form',
    purpose: 'TODOROKI uses the information you submit to respond to your inquiry.',
    privacy: 'Privacy policy'
  },
  es: {
    introduction: 'Para enviar una pregunta, un comentario u otro mensaje a TODOROKI, utiliza el formulario de contacto de la página en japonés.',
    fields: 'Qué debes introducir en el formulario en japonés',
    name: 'Tu nombre (puedes usar un apodo)',
    email: 'Dirección de correo electrónico',
    message: 'Tu mensaje',
    warning: 'No incluyas información sensible, como credenciales de acceso, datos de cuentas financieras o información de salud.',
    consent: 'Antes de enviar el formulario, debes aceptar que tu nombre, dirección de correo electrónico, mensaje y datos de comunicación se envíen a Formspree en Estados Unidos para que TODOROKI pueda recibir tu consulta.',
    transfer: 'Dónde se tratan tus datos y cómo se protegen',
    action: 'Abrir el formulario de contacto en japonés',
    purpose: 'TODOROKI utiliza la información que envías para responder a tu consulta.',
    privacy: 'Política de privacidad'
  },
  pt: {
    introduction: 'Para enviar uma pergunta, um comentário ou outra mensagem ao TODOROKI, use o formulário de contato na página em japonês.',
    fields: 'O que preencher no formulário em japonês',
    name: 'Seu nome (pode usar um apelido)',
    email: 'Endereço de e-mail',
    message: 'Sua mensagem',
    warning: 'Não inclua informações sensíveis, como credenciais de acesso, dados de contas financeiras ou informações de saúde.',
    consent: 'Antes de enviar o formulário, você precisa concordar com o envio do seu nome, endereço de e-mail, mensagem e dados de comunicação à Formspree, nos Estados Unidos, para que o TODOROKI possa receber sua consulta.',
    transfer: 'Onde seus dados são tratados e como são protegidos',
    action: 'Abrir o formulário de contato em japonês',
    purpose: 'O TODOROKI usa as informações enviadas para responder à sua consulta.',
    privacy: 'Política de privacidade'
  },
  'zh-Hans': {
    introduction: '如有疑问、意见或其他事项需要联系 TODOROKI，请使用日语页面上的联系表单。',
    fields: '日语表单需要填写的内容',
    name: '姓名（可使用昵称）',
    email: '电子邮箱地址',
    message: '留言内容',
    warning: '请勿填写身份验证凭据、金融账户资料、健康信息等敏感信息。',
    consent: '提交前，你需要同意将姓名、电子邮箱地址、留言内容和通信信息发送至美国的 Formspree，以便 TODOROKI 接收你的来信。',
    transfer: '数据处理所在国家及保护措施',
    action: '打开日语联系表单',
    purpose: 'TODOROKI 会使用你提交的信息回复你的来信。',
    privacy: '隐私政策'
  },
  'zh-Hant': {
    introduction: '如有疑問、意見或其他事項需要聯絡 TODOROKI，請使用日文頁面上的聯絡表單。',
    fields: '日文表單需要填寫的資料',
    name: '姓名（可使用暱稱）',
    email: '電子郵件地址',
    message: '留言內容',
    warning: '請勿填寫身分驗證憑證、金融帳戶資料、健康資訊等敏感資訊。',
    consent: '送出前，你需要同意將姓名、電子郵件地址、留言內容及通訊資訊傳送給位於美國的 Formspree，以便 TODOROKI 收到你的來信。',
    transfer: '資料處理所在國家及保護措施',
    action: '開啟日文聯絡表單',
    purpose: 'TODOROKI 會使用你提供的資料回覆你的來信。',
    privacy: '隱私權政策'
  }
};

function findMain(node) {
  if (node.tagName === 'main') return node;
  for (const child of node.childNodes || []) {
    const main = findMain(child);
    if (main) return main;
  }
}

export function renderContactInstructions(doc, locale) {
  const main = findMain(doc);
  const form = main?.childNodes.find(node => node.tagName === 'form');
  if (!form || !guidance[locale]) throw new Error('Missing Japanese contact form or contact language: ' + locale);
  const introduction = main.childNodes.findIndex(node => node.tagName === 'p');
  const purpose = main.childNodes.findIndex((node, index) => index > main.childNodes.indexOf(form) && node.tagName === 'p');
  if (introduction === -1 || purpose === -1) throw new Error('Missing introductory or privacy information for the contact form');

  const t = guidance[locale];
  const content = parseFragment(
    '<p>' + t.introduction + '</p>' +
    '<section aria-labelledby="contact-fields"><h2 id="contact-fields">' + t.fields + '</h2>' +
    '<ol><li>' + t.name + '</li><li>' + t.email + '</li><li>' + t.message + '</li></ol>' +
    '<p>' + t.warning + '</p><p>' + t.consent + ' ' +
    '<a href="/' + locale + '/privacy#contact-transfer">' + t.transfer + '</a></p>' +
    '<p><a href="/contact#contact-form" hreflang="ja">' + t.action + '</a></p></section>' +
    '<p>' + t.purpose + ' <a href="/' + locale + '/privacy">' + t.privacy + '</a></p>'
  ).childNodes;
  for (const child of content) child.parentNode = main;
  main.childNodes.splice(introduction, purpose - introduction + 1, ...content);
}
