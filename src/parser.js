const config = require('./config');
const { findTeamByAE, normalizeTLCode, findTLByCode, findTLByName } = require('./team');
const { cleanCustomerName, cleanAddress, getFormattedToday, getIndonesianDayName } = require('./renderer');

/**
 * Extracts fields from sales message text
 * @param {string} text 
 * @returns {Object}
 */
function parseSalesMessage(text) {
  const result = {};

  if (!text) return result;

  let explicitTlCode = false;
  let explicitTlName = false;

  // 1. Line-by-line key:value or key;value parser
  const lines = text.split('\n');
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    // Support both ':' and ';' as delimiter
    let sepIdx = line.indexOf(':');
    const semiIdx = line.indexOf(';');
    if (sepIdx === -1 || (semiIdx !== -1 && semiIdx < sepIdx)) {
      sepIdx = semiIdx;
    }

    if (sepIdx !== -1) {
      const key = line.substring(0, sepIdx).trim().toLowerCase();
      const val = line.substring(sepIdx + 1).trim();

      if (!val) continue;

      if (key.includes('nama pelanggan') || key === 'nama' || key === 'nama lengkap') {
        result.nama = cleanCustomerName(val);
      } else if (key.includes('ktp') || key === 'nik' || key.includes('nomor identitas')) {
        result.nik = val.replace(/\D/g, '');
      } else if (key === 'ttl' || key.includes('tempat tanggal lahir')) {
        const ttlParts = val.split(',');
        if (ttlParts.length >= 2) {
          result.tempatLahir = cleanCustomerName(ttlParts[0]);
          result.tanggalLahir = ttlParts[1].trim();
        }
      } else if (key.includes('kelamin') || key === 'gender' || key === 'jenis kelamin') {
        result.jenisKelamin = val;
      } else if (key.includes('hp') || key.includes('telepon') || key.includes('wa') || key.includes('no hp')) {
        let clean = val.replace(/\D/g, '');
        if (clean.startsWith('62')) clean = '0' + clean.substring(2);
        result.noHp = clean;
      } else if (key.includes('homepass') || key.includes('home id') || key.includes('home_id') || key.includes('id home')) {
        result.homeId = val.trim();
        const zip = result.homeId.match(/^([1-9][0-9]{4})/);
        if (zip) result.kodePos = zip[1];
      } else if (key.includes('alamat') || key.includes('pemasangan')) {
        result.alamat = cleanAddress(val);
      } else if (key.includes('kelurahan') || key === 'kel') {
        result.kelurahan = val.toUpperCase().replace(/^KEL\.?\s*/i, '').trim();
      } else if (key.includes('kecamatan') || key === 'kec') {
        result.kecamatan = val.toUpperCase().replace(/^KEC\.?\s*/i, '').trim();
      } else if (key.includes('kode pos') || key === 'pos') {
        result.kodePos = val.replace(/\D/g, '').substring(0, 5);
      } else if (key.includes('tikor') || key.includes('koordinat')) {
        result.tikor = val.trim();
      } else if (key.includes('email')) {
        const em = val.match(/([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/);
        if (em) {
          result.email = em[1].trim();
          result.username = result.email.split('@')[0];
        } else {
          result.email = val.trim();
        }
      } else if (key.includes('username')) {
        result.username = val.trim();
      } else if (key.includes('paket') || key.includes('service') || key.includes('speed')) {
        result.service = normalizeServiceName(val);
        result.templateType = resolveTemplateType(val);
      } else if (key.includes('tl code') || key.includes('kode tl') || key.includes('code tl') || key.includes('kode cae') || key === 'tl_code' || (key === 'tl' && /^(?:mmp\s*)?\d{2,3}$/i.test(val.trim()))) {
        explicitTlCode = true;
        result.tlCode = normalizeTLCode(val);
        const tlMatch = findTLByCode(result.tlCode);
        if (tlMatch && !explicitTlName) {
          result.tlName = tlMatch.tlName;
        }
      } else if (key.includes('tl name') || key.includes('nama tl')) {
        explicitTlName = true;
        result.tlName = val.trim();
        if (!explicitTlCode) {
          const tlMatch = findTLByName(result.tlName);
          if (tlMatch) result.tlCode = tlMatch.tlCode;
        }
      } else if (key.includes('ae') || key.includes('sales')) {
        result.aeName = val.trim();
        const matched = findTeamByAE(val);
        if (matched) {
          result.aeName = matched.aeName;
          if (!explicitTlCode) result.tlCode = matched.tlCode;
          if (!explicitTlName && !explicitTlCode) result.tlName = matched.tlName;
          result.vendor = matched.vendor;
        }
      } else if (key.includes('vendor')) {
        result.vendor = val.trim();
      }
    }
  }

  // 2. Fallback regex parsers for unformatted / free-text pasted blocks
  // Tikor (lat,lng)
  if (!result.tikor) {
    const tikorMatch = text.match(/(-?\d+\.\d+)\s*,\s*(-?\d+\.\d+)/);
    if (tikorMatch) result.tikor = `${tikorMatch[1]},${tikorMatch[2]}`;
  }

  // Email
  if (!result.email) {
    const emailMatch = text.match(/([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/);
    if (emailMatch) {
      result.email = emailMatch[1].trim();
      result.username = result.email.split('@')[0];
    }
  }

  // Phone (only matches 08... or +628... or 628...)
  if (!result.noHp) {
    const phoneMatch = text.match(/(?:\+62|62|0)8[0-9\s-]{8,14}/);
    if (phoneMatch) {
      let clean = phoneMatch[0].replace(/\D/g, '');
      if (clean.startsWith('62')) clean = '0' + clean.substring(2);
      result.noHp = clean;
    }
  }

  // Homepass / Home ID (Strict: requires Homepass or Home ID keyword, or format 28xxxH...)
  if (!result.homeId) {
    const hpMatch = text.match(/(?:Home\s*pass|Homepass|Home\s*ID|ID\s*Home)[ \t]*[:;]?[ \t]*([A-Za-z0-9\.\-_]+)/i)
      || text.match(/\b([1-9][0-9]{4}[A-Za-z][A-Za-z0-9\.\-_]{3,25})\b/);
    if (hpMatch) {
      result.homeId = hpMatch[1].trim();
      const zipMatch = result.homeId.match(/^([1-9][0-9]{4})/);
      if (zipMatch && !result.kodePos) {
        result.kodePos = zipMatch[1];
      }
    }
  }

  // Auto Kode Pos from Home ID if not set
  if (!result.kodePos && result.homeId) {
    const zip = result.homeId.match(/^([1-9][0-9]{4})/);
    if (zip) result.kodePos = zip[1];
  }

  // Auto Username from Email if not set
  if (!result.username && result.email) {
    result.username = result.email.split('@')[0];
  }

  // Fallback package detection from unlabelled text
  if (!result.service) {
    const pkgMatch = text.match(/\b((?:fb|fiber)?\s*20\s*(?:\+|plus)?\s*(?:stb\s*v\.?3|stb|dens\s*tv\s*v\.?3)|stb\s*v\.?3|200\s*\+\s*200|fiber\s*200|fb\s*200|200\s*mbps|150\s*\+\s*150|fiber\s*150|fb\s*150|150\s*mbps|100\s*\+\s*100|fiber\s*100|fb\s*100|100\s*mbps|50\s*\+\s*50|fiber\s*50|fb\s*50|50\s*mbps|20\s*\+\s*20|fiber\s*20|fb\s*20|20\s*mbps)\b/i);
    if (pkgMatch) {
      result.service = normalizeServiceName(pkgMatch[1]);
      result.templateType = resolveTemplateType(pkgMatch[1]);
    }
  }

  // Auto TL Code / TL Name fallback from free-text MMPxxx token
  if (!result.tlCode) {
    const mmpMatch = text.match(/\b(MMP\s*\d{3})\b/i);
    if (mmpMatch) {
      result.tlCode = normalizeTLCode(mmpMatch[1]);
      const tlMatch = findTLByCode(result.tlCode);
      if (tlMatch && !result.tlName) {
        result.tlName = tlMatch.tlName;
      }
    }
  } else {
    result.tlCode = normalizeTLCode(result.tlCode);
    if (!explicitTlName) {
      const tlMatch = findTLByCode(result.tlCode);
      if (tlMatch) result.tlName = tlMatch.tlName;
    }
  }

  return result;
}

/**
 * Maps a raw speed/package string to template type ('FB 20', 'FB 20 + STB V3', 'FB 100', 'FB 150', 'FB 200')
 */
function resolveTemplateType(raw) {
  const s = String(raw || '');
  if (/stb|v\.?3|dens\s*tv/i.test(s)) return 'FB 20 + STB V3';
  const num = parseInt(s.match(/\d+/)?.[0] || '20', 10);
  if (num >= 200) return 'FB 200';
  if (num >= 150) return 'FB 150';
  if (num >= 100) return 'FB 100';
  return 'FB 20';
}

/**
 * Normalizes package name to CBN standard format
 */
function normalizeServiceName(raw) {
  if (!raw) return config.DEFAULT_SERVICE;
  if (/stb|v\.?3|dens\s*tv/i.test(raw)) {
    return 'FB 20 + STB V3';
  }
  if (/150/.test(raw)) {
    return 'CBN FIBER, FIBER 150';
  }
  const num = raw.match(/\d+/)?.[0];
  if (num) {
    return `CBN FIBER, FIBER ${num}`;
  }
  return raw.toUpperCase();
}

/**
 * Generates WhatsApp Sales Order Text matching Image 2
 */
function formatSalesOrder(data) {
  const soDate = data.soDate || getFormattedToday();
  const vendor = data.vendor || config.DEFAULT_VENDOR;
  const tlCode = data.tlCode || config.DEFAULT_TL_CODE;
  const tlName = data.tlName || config.DEFAULT_TL_NAME;
  const aeName = data.aeName || config.DEFAULT_AE_NAME;

  const nama = cleanCustomerName(data.nama);
  const nik = (data.nik || '').replace(/\D/g, '');
  const ttlPlace = cleanCustomerName(data.tempatLahir);
  const ttl = `${ttlPlace}, ${data.tanggalLahir || ''}`;
  const gender = (data.jenisKelamin || '').toLowerCase();
  const noHp = data.noHp || '';
  const alamat = cleanAddress(data.alamat);
  const kelurahan = (data.kelurahan || '').toUpperCase();
  const kecamatan = (data.kecamatan || '').toUpperCase();
  const kodePos = data.kodePos || (data.homeId ? data.homeId.substring(0, 5) : '');
  const tikor = data.tikor || '';
  const homeId = data.homeId || '';
  const username = data.username || (data.email ? data.email.split('@')[0] : '');
  const service = data.service || config.DEFAULT_SERVICE;
  const email = data.email || '';

  return `Sales Order
Vendor:\t${vendor}
SO Date:\t${soDate}
TL Code:\t${tlCode}
TL Name:\t${tlName}
AE Name:\t${aeName}
 
Nama Pelanggan : ${nama}
Nomor KTP:\t${nik}
TTL: ${ttl}
Jenis Kelamin:\t${gender}
NO HP: ${noHp}
Alamat Pemasangan : ${alamat}
Kelurahan:\t${kelurahan}
Kecamatan:\t${kecamatan}
Kode Pos:\t${kodePos}
Tikor:\t${tikor}
Home ID: ${homeId}
Username:${username}
Service:\t${service}
Email Pelanggan : ${email}`;
}

module.exports = {
  parseSalesMessage,
  normalizeServiceName,
  getFormattedToday,
  getIndonesianDayName,
  formatSalesOrder
};
