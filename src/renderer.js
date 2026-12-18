const path = require('path');
const sharp = require('sharp');
const fs = require('fs');
const config = require('./config');
const { normalizeTLCode, findTLByCode } = require('./team');

/**
 * Formats today's date in WIB (Asia/Jakarta) into DD-MM-YYYY
 */
function getFormattedToday() {
  const now = new Date();
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Jakarta',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric'
  }).formatToParts(now);
  const dd = parts.find(p => p.type === 'day').value;
  const mm = parts.find(p => p.type === 'month').value;
  const yyyy = parts.find(p => p.type === 'year').value;
  return `${dd}-${mm}-${yyyy}`;
}

/**
 * Returns Indonesian uppercase day name (e.g. SELASA) for DD-MM-YYYY or DD/MM/YYYY
 */
function getIndonesianDayName(dateStr) {
  const days = ['MINGGU', 'SENIN', 'SELASA', 'RABU', 'KAMIS', 'JUMAT', 'SABTU'];
  const src = dateStr || getFormattedToday();
  const parts = String(src).replace(/\//g, '-').split('-');
  if (parts.length === 3) {
    const dd = parseInt(parts[0], 10);
    const mm = parseInt(parts[1], 10);
    const yyyy = parseInt(parts[2], 10);
    if (dd && mm && yyyy) {
      const dt = new Date(Date.UTC(yyyy, mm - 1, dd, 12, 0, 0));
      return days[dt.getUTCDay()];
    }
  }
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    weekday: 'long'
  }).format(new Date()).toUpperCase();
}

/**
 * Clean customer name from stray KTP labels or OCR artifacts
 */
function cleanCustomerName(rawName) {
  if (!rawName) return '';
  let name = String(rawName).toUpperCase();
  // Strip stray OCR words like BEMPATTGLLAHIR, TEMPAT, TGLLAHIR, etc.
  name = name.replace(/\b[A-Z]*(?:TEMPAT|BEMPAT|TGLLAHIR|LAHIR|GOL|DARAH|AGAMA|STATUS|NIK|WARGA|PROV|KOTA|KAB)[A-Z]*\b/gi, ' ');
  name = name.replace(/[0-9\/\-\:\;\,\.\~]/g, ' ');
  return name.replace(/\s+/g, ' ').trim();
}

/**
 * Clean address from stray leading punctuation
 */
function cleanAddress(raw) {
  if (!raw) return '';
  return String(raw).replace(/^[\s;:\-~]+/, '').trim();
}

const LAYOUT_STANDARD = {
  salesCodeX: 613, salesCodeY: 21,
  usernameY: 868,
  custDateX: 77, custDateY: 946,
  sigSalesX: 367.5, sigSpvX: 631.5, sigY: 970
};

const LAYOUT_LOYALTY_DEC2026 = {
  salesCodeX: 470, salesCodeY: 57,
  usernameY: 874,
  custDateX: 88, custDateY: 945,
  sigSalesX: 310.5, sigSpvX: 521, sigY: 969
};

/**
 * Builds SVG overlay specifically for the red-ink BA templates (FB 20, FB 100, FB 150)
 */
function buildRedInkBASvg(data, layout = LAYOUT_STANDARD) {
  const tlCode = normalizeTLCode(data.tlCode || config.DEFAULT_TL_CODE);
  const tlEntry = findTLByCode(tlCode);
  const tlName = (tlEntry ? tlEntry.tlName : (data.tlName || config.DEFAULT_TL_NAME || '')).toUpperCase();
  const aeName = (data.aeName || config.DEFAULT_AE_NAME || '').toUpperCase();

  const nama = cleanCustomerName(data.nama);
  const tempatLahir = cleanCustomerName(data.tempatLahir);
  const nik = (data.nik || '').replace(/\D/g, '').substring(0, 16);
  const zip = (data.kodePos || '').replace(/\D/g, '').substring(0, 5);

  let cleanPhone = (data.noHp || '').replace(/\D/g, '');
  if (cleanPhone.startsWith('62')) cleanPhone = '0' + cleanPhone.substring(2);

  const dobParts = String(data.tanggalLahir || '').replace(/[\/\.]/g, '-').split('-');
  const dobDd = dobParts.length >= 3 ? dobParts[0].padStart(2, '0') : '';
  const dobMm = dobParts.length >= 3 ? dobParts[1].padStart(2, '0') : '';
  const dobYyyy = dobParts.length >= 3 ? dobParts[2].substring(0, 4) : '';

  const genderLower = (data.jenisKelamin || '').toLowerCase();
  const isPria = genderLower.includes('pria') || genderLower.includes('laki');
  const checkGender = isPria
    ? '<text x="548" y="164" class="red-check">X</text>'
    : '<text x="614" y="164" class="red-check">X</text>';

  const email = (data.email || '').trim();
  const username = (data.username || (email ? email.split('@')[0] : '')).trim();

  const alamat = cleanAddress(data.alamat).toUpperCase();
  const kelurahan = (data.kelurahan || '').replace(/^KEL\.?\s*/i, '').trim().toUpperCase();
  const kecamatan = (data.kecamatan || '').replace(/^KEC\.?\s*/i, '').trim().toUpperCase();

  let line1 = alamat;
  let line2 = kelurahan;
  let line3 = kecamatan;
  if (!line1 && line2) {
    line1 = line2;
    line2 = line3;
    line3 = '';
  }

  const soDateStr = data.soDate || getFormattedToday();
  const soParts = String(soDateStr).replace(/[\/\.]/g, '-').split('-');
  const soDd = soParts.length >= 3 ? soParts[0].padStart(2, '0') : '';
  const soMm = soParts.length >= 3 ? soParts[1].padStart(2, '0') : '';
  const soYyyy = soParts.length >= 3 ? soParts[2].substring(0, 4) : '';
  const slashDate = soDd && soMm && soYyyy ? `${soDd}/${soMm}/${soYyyy}` : '';
  const dayName = getIndonesianDayName(soDateStr);

  return `
  <svg width="1446" height="2048" viewBox="0 0 723 1024" xmlns="http://www.w3.org/2000/svg">
    <style>
      .red-field { font-family: 'Arial', 'Helvetica', 'Liberation Sans', sans-serif; font-weight: 700; fill: #E62028; }
      .red-center { font-family: 'Arial', 'Helvetica', 'Liberation Sans', sans-serif; font-weight: 700; fill: #E62028; text-anchor: middle; }
      .sales-code { font-size: 12px; letter-spacing: 0.4px; }
      .nama-text { font-size: 13px; }
      .ttl-text { font-size: 12.5px; }
      .date-text { font-size: 12px; }
      .nik-text { font-size: 12px; letter-spacing: 0.2px; }
      .red-check { font-family: 'Arial', 'Helvetica', 'Liberation Sans', sans-serif; font-size: 12px; font-weight: 900; fill: #E62028; text-anchor: middle; }
      .phone-text { font-size: 12.5px; letter-spacing: 0.3px; }
      .addr-text { font-size: 12.5px; }
      .zip-text { font-size: 12px; letter-spacing: 0.4px; }
      .email-text { font-size: 13px; }
      .sched-day { font-size: 11.5px; }
      .sched-date { font-size: 11.5px; }
      .user-text { font-size: 12.5px; }
      .cust-date { font-size: 8.5px; }
      .sig-name { font-size: 9.5px; letter-spacing: 0.2px; }
    </style>

    <!-- Sales Code (Top Right) -->
    <text x="${layout.salesCodeX}" y="${layout.salesCodeY}" class="red-field sales-code">${escapeXml(tlCode)}</text>

    <!-- 1. NAMA PELANGGAN -->
    <text x="155" y="111" class="red-field nama-text">${escapeXml(nama)}</text>

    <!-- 2. TEMPAT LAHIR & TANGGAL LAHIR -->
    <text x="156" y="138" class="red-field ttl-text">${escapeXml(tempatLahir)}</text>
    <text x="426" y="138" class="red-center date-text">${escapeXml(dobDd)}</text>
    <text x="466" y="138" class="red-center date-text">${escapeXml(dobMm)}</text>
    <text x="514" y="138" class="red-center date-text">${escapeXml(dobYyyy)}</text>

    <!-- 3. NIK & JENIS KELAMIN -->
    <text x="156" y="164" class="red-field nik-text">${escapeXml(nik)}</text>
    ${checkGender}

    <!-- 4. TELEPON SELULAR -->
    <text x="499" y="191" class="red-field phone-text">${escapeXml(cleanPhone)}</text>

    <!-- 5. ALAMAT PEMASANGAN & KODE POS -->
    <text x="156" y="268" class="red-field addr-text">${escapeXml(line1)}</text>
    <text x="156" y="287" class="red-field addr-text">${escapeXml(line2)}</text>
    <text x="156" y="308" class="red-field addr-text">${escapeXml(line3)}</text>
    <text x="595" y="308" class="red-field zip-text">${escapeXml(zip)}</text>

    <!-- 6. ALAMAT EMAIL -->
    <text x="155" y="356" class="red-field email-text">${escapeXml(email)}</text>

    <!-- 7. JADWAL PEMASANGAN -->
    <text x="403" y="830" class="red-field sched-day">${escapeXml(dayName)}</text>
    <text x="585" y="830" class="red-center sched-date">${escapeXml(soDd)}</text>
    <text x="626" y="830" class="red-center sched-date">${escapeXml(soMm)}</text>
    <text x="674" y="830" class="red-center sched-date">${escapeXml(soYyyy)}</text>

    <!-- 8. USERNAME -->
    <text x="20" y="${layout.usernameY}" class="red-field user-text">${escapeXml(username)}</text>

    <!-- 9. TANGGAL PELANGGAN & TTD SALES (KIRI) / TL SPV (KANAN) -->
    <text x="${layout.custDateX}" y="${layout.custDateY}" class="red-field cust-date">${escapeXml(slashDate)}</text>
    <text x="${layout.sigSalesX}" y="${layout.sigY}" class="red-center sig-name">${escapeXml(aeName)}</text>
    <text x="${layout.sigSpvX}" y="${layout.sigY}" class="red-center sig-name">${escapeXml(tlName)}</text>
  </svg>
  `;
}

/**
 * Resolves template file and SVG overlay buffer for FB 20, FB 100, or FB 150
 */
function buildBAOverlay(data, templateType = 'FB 20') {
  const is150 = templateType.includes('150');
  const is100 = templateType.includes('100') || templateType.includes('200');
  let templateFile = path.resolve(__dirname, '../templates/template_fb20.png');
  let layout = LAYOUT_LOYALTY_DEC2026;
  if (is150) {
    templateFile = path.resolve(__dirname, '../templates/template_fb150.png');
    layout = LAYOUT_STANDARD;
  } else if (is100) {
    templateFile = path.resolve(__dirname, '../templates/template_fb100.png');
    layout = LAYOUT_LOYALTY_DEC2026;
  }

  if (!fs.existsSync(templateFile)) {
    throw new Error(`Template file tidak ditemukan: ${templateFile}`);
  }

  return { templateFile, svg: buildRedInkBASvg(data, layout) };
}

const HD_WIDTH = 1446;
const HD_HEIGHT = 2048;
const hdTemplateCache = new Map();

/**
 * Upscales & sharpens base template to 2x HD (1446x2048) once and caches it in memory
 */
async function getHDTemplateBuffer(templateFile) {
  if (hdTemplateCache.has(templateFile)) {
    return hdTemplateCache.get(templateFile);
  }
  const hdBuf = await sharp(templateFile)
    .resize(HD_WIDTH, HD_HEIGHT, { kernel: 'lanczos3' })
    .sharpen({ sigma: 0.9 })
    .png()
    .toBuffer();
  hdTemplateCache.set(templateFile, hdBuf);
  return hdBuf;
}

/**
 * Renders customer data to an in-memory 2x HD lossless PNG buffer (1446x2048)
 * @param {Object} data
 * @param {string} templateType
 * @returns {Promise<Buffer>}
 */
async function generateBABuffer(data, templateType = 'FB 20') {
  const { templateFile, svg } = buildBAOverlay(data, templateType);
  const baseBuf = await getHDTemplateBuffer(templateFile);
  return sharp(baseBuf)
    .composite([{ input: Buffer.from(svg), top: 0, left: 0 }])
    .png({ compressionLevel: 6 })
    .toBuffer();
}

/**
 * Renders customer data onto the CBN BA template in 2x HD and writes PNG to disk
 * @param {Object} data 
 * @param {string} templateType - 'FB 20', 'FB 100', or 'FB 150'
 * @param {string} outputPath 
 * @returns {Promise<string>}
 */
async function generateBAImage(data, templateType = 'FB 20', outputPath = null) {
  const { templateFile, svg } = buildBAOverlay(data, templateType);
  const baseBuf = await getHDTemplateBuffer(templateFile);
  const out = outputPath || path.resolve(__dirname, `../output_ba_${Date.now()}.png`);

  await sharp(baseBuf)
    .composite([{ input: Buffer.from(svg), top: 0, left: 0 }])
    .png({ compressionLevel: 6 })
    .toFile(out);

  return out;
}

function escapeXml(unsafe) {
  return String(unsafe || '').replace(/[<>&'"]/g, function (c) {
    switch (c) {
      case '<': return '&lt;';
      case '>': return '&gt;';
      case '&': return '&amp;';
      case '\'': return '&apos;';
      case '"': return '&quot;';
    }
  });
}

module.exports = {
  cleanCustomerName,
  cleanAddress,
  getFormattedToday,
  getIndonesianDayName,
  generateBABuffer,
  generateBAImage
};
