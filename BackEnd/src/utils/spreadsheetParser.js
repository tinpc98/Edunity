const zlib = require("node:zlib");
const { buildXlsxBuffer } = require("./xlsxBuilder");
const { validationError } = require("./http");

const MAX_ZIP_ENTRIES = 200;
const MAX_UNCOMPRESSED_BYTES = 10 * 1024 * 1024; // 10 MB anti-zip-bomb guard

const TEMPLATE_HEADERS = [
  "Loại câu hỏi",
  "Nội dung câu hỏi",
  "Đáp án A",
  "Đáp án B",
  "Đáp án C",
  "Đáp án D",
  "Đáp án đúng",
  "Lời giải",
  "Độ khó",
  "Điểm gợi ý",
];

const TEMPLATE_SAMPLE_ROWS = [
  [
    "SINGLE_CHOICE",
    "Tác phẩm 'Dế Mèn phiêu lưu ký' do nhà văn nào sáng tác?",
    "Tô Hoài",
    "Nam Cao",
    "Ngô Tất Tố",
    "Vũ Trọng Phụng",
    "A",
    "Dế Mèn phiêu lưu ký là tác phẩm nổi tiếng nhất của nhà văn Tô Hoài.",
    "EASY",
    1,
  ],
  [
    "TRUE_FALSE",
    "Truyền thuyết Thánh Gióng thể hiện tinh thần yêu nước và sức mạnh đoàn kết chống giặc ngoại xâm.",
    "",
    "",
    "",
    "",
    "TRUE",
    "Đúng. Đây là giá trị nội dung tiêu biểu của truyền thuyết Thánh Gióng.",
    "MEDIUM",
    1,
  ],
  [
    "SHORT_ANSWER",
    "Nêu ý nghĩa hình ảnh chiếc roi sắt gãy và Thánh Gióng nhổ tre bên đường đánh giặc.",
    "",
    "",
    "",
    "",
    "Thể hiện tinh thần bất khuất, tận dụng mọi vũ khí thiên nhiên quê hương để bảo vệ đất nước.",
    "Chấm đủ 2 ý: tinh thần chiến đấu kiên cường và sức mạnh gắn bó với quê hương.",
    "HARD",
    2,
  ],
];

function csvEscapeCell(val) {
  if (val === null || val === undefined) return "";
  const str = String(val);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function buildQuestionTemplateCsv() {
  const rows = [TEMPLATE_HEADERS, ...TEMPLATE_SAMPLE_ROWS];
  const body = rows.map((row) => row.map(csvEscapeCell).join(",")).join("\r\n");
  // Prefix UTF-8 BOM so Microsoft Excel renders Vietnamese characters accurately
  return Buffer.from(`\uFEFF${body}\r\n`, "utf8");
}

function buildQuestionTemplateXlsx() {
  return buildXlsxBuffer("MauCauHoi", [TEMPLATE_HEADERS, ...TEMPLATE_SAMPLE_ROWS]);
}

function parseCsvBuffer(buf) {
  if (!Buffer.isBuffer(buf) || buf.length === 0) {
    throw validationError("File CSV trống.");
  }
  let text = buf.toString("utf8");
  if (text.charCodeAt(0) === 0xfeff) {
    text = text.slice(1);
  }
  if (text.includes("\u0000")) {
    throw validationError("File CSV không đúng định dạng văn bản UTF-8.");
  }

  const rows = [];
  let row = [];
  let cell = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      if (cell.length === 0) {
        inQuotes = true;
      } else {
        cell += ch;
      }
    } else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\r") {
      if (text[i + 1] === "\n") i += 1;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else if (ch === "\n") {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += ch;
    }
  }
  if (inQuotes) {
    throw validationError("File CSV có dấu ngoặc kép không đóng hợp lệ.");
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

function decodeXmlEntities(str) {
  return String(str || "")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : "";
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = parseInt(dec, 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : "";
    })
    .replace(/&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&gt;/g, ">")
    .replace(/&lt;/g, "<")
    .replace(/&amp;/g, "&");
}

function colLettersToIndex(letters) {
  let idx = 0;
  const upper = String(letters || "").toUpperCase();
  for (let i = 0; i < upper.length; i += 1) {
    idx = idx * 26 + (upper.charCodeAt(i) - 64);
  }
  return idx - 1;
}

function extractZipEntries(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 22) {
    throw validationError("File Excel (.xlsx) không hợp lệ.");
  }
  // Locate End of Central Directory (EOCD) signature 0x06054b50 from end
  const minOffset = Math.max(0, buf.length - 65557);
  let eocdOffset = -1;
  for (let i = buf.length - 22; i >= minOffset; i -= 1) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw validationError("File Excel (.xlsx) bị hỏng hoặc không đúng định dạng nén chuẩn.");
  }

  const totalEntries = buf.readUInt16LE(eocdOffset + 10);
  const centralDirOffset = buf.readUInt32LE(eocdOffset + 16);
  if (totalEntries > MAX_ZIP_ENTRIES) {
    throw validationError("File Excel chứa quá nhiều thành phần, không thể xử lý.");
  }

  const entries = new Map();
  let offset = centralDirOffset;
  let totalUncompressed = 0;

  for (let i = 0; i < totalEntries; i += 1) {
    if (offset + 46 > buf.length || buf.readUInt32LE(offset) !== 0x02014b50) {
      throw validationError("Cấu trúc file Excel (.xlsx) không hợp lệ.");
    }
    const method = buf.readUInt16LE(offset + 10);
    const compressedSize = buf.readUInt32LE(offset + 20);
    const uncompressedSize = buf.readUInt32LE(offset + 24);
    const nameLen = buf.readUInt16LE(offset + 28);
    const extraLen = buf.readUInt16LE(offset + 30);
    const commentLen = buf.readUInt16LE(offset + 32);
    const localHeaderOffset = buf.readUInt32LE(offset + 42);

    const name = buf.slice(offset + 46, offset + 46 + nameLen).toString("utf8");
    offset += 46 + nameLen + extraLen + commentLen;

    // Reject macro-enabled workbooks
    if (/vbaProject\.bin$/i.test(name) || /\.bin$/i.test(name) && /macro/i.test(name)) {
      throw validationError("Không hỗ trợ file Excel chứa macro (.xlsm/VBA).");
    }

    totalUncompressed += uncompressedSize;
    if (totalUncompressed > MAX_UNCOMPRESSED_BYTES) {
      throw validationError("Dung lượng dữ liệu bên trong file Excel vượt quá giới hạn cho phép.");
    }

    if (localHeaderOffset + 30 > buf.length || buf.readUInt32LE(localHeaderOffset) !== 0x04034b50) {
      throw validationError("Dữ liệu bên trong file Excel bị lỗi.");
    }
    const localNameLen = buf.readUInt16LE(localHeaderOffset + 26);
    const localExtraLen = buf.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > buf.length) {
      throw validationError("Dữ liệu nén trong file Excel bị cắt cụt.");
    }

    const raw = buf.slice(dataStart, dataEnd);
    let content;
    if (method === 0) {
      content = raw;
    } else if (method === 8) {
      content = zlib.inflateRawSync(raw, { maxOutputLength: MAX_UNCOMPRESSED_BYTES });
    } else {
      continue;
    }
    entries.set(name.replace(/^\/+/, ""), content);
  }

  return entries;
}

function parseSharedStrings(xml) {
  const strings = [];
  const siRegex = /<si\b[^>]*>([\s\S]*?)<\/si>/gi;
  let match;
  while ((match = siRegex.exec(xml)) !== null) {
    const inner = match[1];
    const parts = [];
    const tRegex = /<t\b[^>]*>([\s\S]*?)<\/t>/gi;
    let tMatch;
    while ((tMatch = tRegex.exec(inner)) !== null) {
      parts.push(decodeXmlEntities(tMatch[1]));
    }
    strings.push(parts.join(""));
  }
  return strings;
}

function parseWorksheetRows(xml, sharedStrings) {
  const rows = [];
  const rowRegex = /<row\b[^>]*>([\s\S]*?)<\/row>/gi;
  let rowMatch;
  while ((rowMatch = rowRegex.exec(xml)) !== null) {
    const rowBody = rowMatch[1];
    const cells = [];
    const cellRegex = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/gi;
    let cellMatch;
    let fallbackCol = 0;

    while ((cellMatch = cellRegex.exec(rowBody)) !== null) {
      const attrs = cellMatch[1] || "";
      const inner = cellMatch[2] || "";
      const refMatch = /\br="([A-Z]+)\d+"/i.exec(attrs);
      const colIdx = refMatch ? colLettersToIndex(refMatch[1]) : fallbackCol;
      fallbackCol = colIdx + 1;

      const typeMatch = /\bt="([^"]+)"/i.exec(attrs);
      const cellType = typeMatch ? typeMatch[1] : "";

      let value = "";
      if (cellType === "inlineStr") {
        const parts = [];
        const tRegex = /<t\b[^>]*>([\s\S]*?)<\/t>/gi;
        let tMatch;
        while ((tMatch = tRegex.exec(inner)) !== null) {
          parts.push(decodeXmlEntities(tMatch[1]));
        }
        value = parts.join("");
      } else {
        const vMatch = /<v\b[^>]*>([\s\S]*?)<\/v>/i.exec(inner);
        if (vMatch) {
          const rawVal = decodeXmlEntities(vMatch[1]);
          if (cellType === "s") {
            const sIdx = Number(rawVal);
            value = Number.isInteger(sIdx) && sharedStrings[sIdx] !== undefined ? sharedStrings[sIdx] : "";
          } else if (cellType === "b") {
            value = rawVal === "1" ? "TRUE" : "FALSE";
          } else {
            value = rawVal;
          }
        }
      }

      while (cells.length <= colIdx) cells.push("");
      cells[colIdx] = value;
    }

    rows.push(cells);
  }
  return rows;
}

function parseXlsxBuffer(buf) {
  const entries = extractZipEntries(buf);
  const sharedStringsXml = entries.get("xl/sharedStrings.xml");
  const sharedStrings = sharedStringsXml ? parseSharedStrings(sharedStringsXml.toString("utf8")) : [];

  // Prefer sheet1.xml, or first xl/worksheets/sheet*.xml entry
  let sheetBuf = entries.get("xl/worksheets/sheet1.xml");
  if (!sheetBuf) {
    const firstSheetKey = [...entries.keys()].find((k) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(k));
    if (firstSheetKey) sheetBuf = entries.get(firstSheetKey);
  }
  if (!sheetBuf) {
    throw validationError("Không tìm thấy trang tính hợp lệ trong file Excel (.xlsx).");
  }
  return parseWorksheetRows(sheetBuf.toString("utf8"), sharedStrings);
}

module.exports = {
  TEMPLATE_HEADERS,
  TEMPLATE_SAMPLE_ROWS,
  buildQuestionTemplateCsv,
  buildQuestionTemplateXlsx,
  parseCsvBuffer,
  parseXlsxBuffer,
};
