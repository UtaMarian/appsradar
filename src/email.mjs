import nodemailer from 'nodemailer';
import { escapeHtml as e } from './util.mjs';
import { floorLabel, yearLabel, ageLabel } from './report.mjs';

const fmt = n => Math.round(n).toLocaleString('ro-RO');

/** Setări SMTP implicite pentru furnizorii uzuali (pentru alții se completează host/port în email.json). */
const PRESETS = {
  gmail: { host: 'smtp.gmail.com', port: 465, secure: true },
  yahoo: { host: 'smtp.mail.yahoo.com', port: 465, secure: true },
  outlook: { host: 'smtp-mail.outlook.com', port: 587, secure: false },
};

function transport(cfg) {
  const preset = PRESETS[cfg.provider] || {};
  return nodemailer.createTransport({
    host: cfg.host || preset.host,
    port: cfg.port || preset.port,
    secure: cfg.secure ?? preset.secure,
    auth: { user: cfg.user, pass: cfg.password },
  });
}

// Emailurile au nevoie de stiluri inline și tabele (Gmail/Outlook ignoră mare parte din CSS-ul modern).
function card(l, i) {
  const warn = l.warnings?.length ? [...new Set(l.warnings)].join(' · ') : '';
  const metro = l.nearestMetro?.distance != null ? ` · 🚇 ${e(l.nearestMetro.name || 'metrou')} ${fmt(l.nearestMetro.distance)} m` : '';
  return `
<tr><td style="padding:0 0 14px">
 <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #e4e2dc;border-radius:10px;background:#ffffff">
  <tr>
   ${l.image ? `<td width="200" valign="top" style="padding:0"><a href="${e(l.url)}"><img src="${e(l.image)}" width="200" alt="" style="display:block;width:200px;height:150px;object-fit:cover;border-radius:10px 0 0 10px;border:0"></a></td>` : ''}
   <td valign="top" style="padding:12px 14px;font-family:Segoe UI,Arial,sans-serif;font-size:14px;color:#1d1d1b;line-height:1.45">
    <div style="font-size:12px;color:#6b6a66">#${i + 1} · <span style="background:#1f6f5c;color:#fff;border-radius:9px;padding:1px 7px">scor ${l.score}</span> · ${e(l.source)} · ${ageLabel(l.createdAt)}</div>
    <div style="font-size:15px;font-weight:600;margin:4px 0"><a href="${e(l.url)}" style="color:#1d1d1b;text-decoration:none">${e(l.title)}</a></div>
    <div style="font-size:18px;font-weight:700">${fmt(l.price)} € <span style="font-size:13px;font-weight:400;color:#6b6a66">· ${fmt(l.area)} m² · ${fmt(l.pricePerSqm)} €/m²</span></div>
    <div style="margin-top:4px">📍 ${e(l.zone)}${l.locationHow === 'hartă' ? ' ✓' : ''} · 🏢 ${e(floorLabel(l))} · 🏗️ ${e(yearLabel(l))}${metro}${l.isPrivate ? ' · 👤 proprietar' : ''}</div>
    ${l.scoreWhy?.length ? `<div style="font-size:13px;color:#1f6f5c;margin-top:4px">${e(l.scoreWhy.join(' · '))}</div>` : ''}
    ${warn ? `<div style="font-size:13px;color:#9a5b00;margin-top:2px">⚠ ${e(warn)}</div>` : ''}
    ${l.alsoOn?.length ? `<div style="font-size:13px;margin-top:2px">Și pe: ${l.alsoOn.map(a => `<a href="${e(a.url)}" style="color:#1f6f5c">${e(a.source)}</a>`).join(', ')}</div>` : ''}
    <div style="font-size:11px;color:#9a9893;margin-top:4px;font-family:Consolas,monospace">${e(l.id)}</div>
   </td>
  </tr>
 </table>
</td></tr>`;
}

const changeLine = c => c.type === 'pret'
  ? `${c.new < c.old ? '📉' : '📈'} ${fmt(c.old)} € → <b>${fmt(c.new)} €</b> (${c.new < c.old ? '−' : '+'}${fmt(Math.abs(c.new - c.old))} €)`
  : c.type === 'disparut' ? '❌ Anunțul nu mai e online (probabil vândut sau retras)'
  : `↩ Anunțul e din nou online${c.new ? ` · ${fmt(c.new)} €` : ''}`;

function changesBlock(changes) {
  if (!changes?.length) return '';
  return `
  <tr><td style="padding:0 0 14px">
   <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #1f6f5c;border-radius:10px;background:#eef4f1">
    <tr><td style="padding:12px 14px;font-family:Segoe UI,Arial,sans-serif;font-size:14px;color:#1d1d1b;line-height:1.5">
     <div style="font-weight:700;margin-bottom:6px">Schimbări la anunțurile urmărite</div>
     ${changes.map(c => `<div style="margin:6px 0"><a href="${e(c.url)}" style="color:#1d1d1b;font-weight:600">${e(c.title || c.id)}</a><br>${changeLine(c)}</div>`).join('')}
    </td></tr>
   </table>
  </td></tr>`;
}

export function renderEmail({ results, changes = [], date, cfg, stats }) {
  const intro = results.length
    ? `${results.length} anunțuri noi din ultimele ${cfg.maxAgeHours} h, ordonate după scor.`
    : changes.length ? 'Niciun anunț nou, dar s-a schimbat ceva la anunțurile urmărite.'
    : 'Niciun anunț nou azi care să corespundă filtrelor.';
  const errors = stats.errors.length
    ? `<p style="color:#9a5b00;font-size:13px">Surse cu probleme: ${e(stats.errors.join(' · '))}</p>` : '';
  return `<!DOCTYPE html><html lang="ro"><head><meta charset="utf-8"></head>
<body style="margin:0;padding:0;background:#f6f5f2">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f6f5f2"><tr><td align="center" style="padding:20px 10px">
 <table role="presentation" width="640" cellpadding="0" cellspacing="0" style="max-width:640px;width:100%">
  <tr><td style="padding:0 0 14px;font-family:Segoe UI,Arial,sans-serif;color:#1d1d1b">
   <div style="font-size:20px;font-weight:700">🏠 Radar apartamente · ${e(date)}</div>
   <div style="font-size:14px;color:#6b6a66">${intro}</div>
   <div style="font-size:12px;color:#6b6a66;margin-top:2px">2 camere · ${fmt(cfg.price.min)}–${fmt(cfg.price.max)} € · ${cfg.area.min}–${cfg.area.max} m² · bloc ${cfg.minYear}+ · etaj intermediar</div>
   ${errors}
  </td></tr>
  ${changesBlock(changes)}
  ${results.map(card).join('')}
  <tr><td style="font-family:Segoe UI,Arial,sans-serif;font-size:12px;color:#6b6a66;padding-top:6px">
   Colectate: ${Object.entries(stats.perSource).map(([k, v]) => `${e(k)} ${v}`).join(' · ')} · trecute de filtre: ${stats.passed} · noi: ${stats.fresh}.<br>
   Ca să nu mai vezi un anunț, adaugă id-ul lui pe un rând în <code>data/ignorate.txt</code>.
  </td></tr>
 </table>
</td></tr></table>
</body></html>`;
}

function renderText({ results, changes = [], date }) {
  const strip = s => s.replace(/<[^>]+>/g, '');
  return [`Radar apartamente · ${date}`, '',
    ...(changes.length ? ['Schimbări la anunțurile urmărite:', ...changes.map(c => `- ${c.title || c.id}: ${strip(changeLine(c))}\n  ${c.url}`), ''] : []),
    ...results.map((l, i) => `#${i + 1} ${fmt(l.price)} € · ${fmt(l.area)} m² · ${l.zone} · ${floorLabel(l)} · ${yearLabel(l)}\n${l.title}\n${l.url}\n`),
  ].join('\n');
}

function subjectFor({ results, changes = [], date, alert }) {
  const n = results.length;
  const drops = changes.filter(c => c.type === 'pret' && c.new < c.old).length;
  const other = changes.length - drops;
  const parts = [];
  if (n) parts.push(n === 1 ? '1 apartament nou' : `${n} apartamente noi`);
  if (drops) parts.push(drops === 1 ? '📉 1 preț scăzut' : `📉 ${drops} prețuri scăzute`);
  if (other) parts.push(other === 1 ? '1 schimbare la urmărite' : `${other} schimbări la urmărite`);
  if (!parts.length) return `Radar apartamente · nimic nou · ${date}`;
  const when = alert ? new Date().toLocaleTimeString('ro-RO', { hour: '2-digit', minute: '2-digit' }) : date;
  return `${alert ? '🔔' : '🏠'} ${parts.join(' · ')} · ${when}`;
}

export async function sendEmail(ecfg, data) {
  await transport(ecfg).sendMail({
    from: ecfg.from || `Radar apartamente <${ecfg.user}>`,
    to: ecfg.to || ecfg.user,
    subject: subjectFor(data),
    html: renderEmail(data),
    text: renderText(data),
  });
}

export async function testEmail(ecfg) {
  const t = transport(ecfg);
  await t.verify();
  await t.sendMail({
    from: ecfg.from || `Radar apartamente <${ecfg.user}>`,
    to: ecfg.to || ecfg.user,
    subject: '✅ Radarul de apartamente e conectat',
    text: 'Dacă ai primit acest mesaj, setările de email sunt corecte. De mâine primești rezultatele zilnic.',
  });
}
