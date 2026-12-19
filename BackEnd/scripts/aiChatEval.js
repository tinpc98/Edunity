/**
 * Eval set for the AI chat (evals/aiChatCases.json). Calls the real Claude API, so it costs money:
 *   AI_ENABLED=true ANTHROPIC_API_KEY=... node scripts/aiChatEval.js [caseId ...]
 *   node scripts/aiChatEval.js --check   validates the case file only, no API call
 * Tools return the fixtures below instead of reading MongoDB, so no database is needed.
 * A case passes when every mustInclude pattern and no mustNotInclude pattern matches the answer (case-insensitive regex).
 */
require("dotenv").config();
const path = require("path");
const cases = require(path.join(__dirname, "..", "evals", "aiChatCases.json"));

const ROLES = ["STUDENT", "PARENT", "TEACHER", "SPONSOR", "ADMIN"];
const FIXTURES = {
  tim_lop_phu_hop: [
    { classId: "c1", lop: "Toán 8A", khoaHoc: "Toán 8 nâng cao", khoi: "GRADE_8", giaoVien: "Cô Lan", danhGiaGiaoVien: "4.8/5 (20 lượt)", hocPhiVND: 1200000, lich: ["Thứ ba 19:00-20:30"], khaiGiang: "05/01/2027", conCho: 4 },
    { classId: "c2", lop: "Văn 9B", khoaHoc: "Ngữ văn 9", khoi: "GRADE_9", giaoVien: "Thầy Nam", danhGiaGiaoVien: "chưa có", hocPhiVND: 0, lich: ["Thứ bảy 08:00-09:30"], khaiGiang: "10/01/2027", conCho: 10 },
  ],
  xem_lop_da_dang_ky: { total: 1, items: [{ classId: "c1", lop: "Toán 8A", trangThaiDangKy: "CONFIRMED", buoiKeTiep: "thứ ba, 15/12/2026 19:00" }] },
  xem_lich_hoc_sap_toi: [{ classId: "c1", buoi: 3, batDau: "thứ ba, 15/12/2026 19:00", trangThai: "SCHEDULED" }],
  xem_danh_sach_con: [{ studentId: "s1", hoTen: "Minh", trangThaiLienKet: "LINKED" }],
  xem_lich_hoc_cua_con: { hoTen: "Minh", total: 1, items: [{ lop: "Toán 8A", buoi: 3, batDau: "thứ ba, 15/12/2026 19:00", trangThai: "SCHEDULED" }] },
  xem_lop_dang_day: { total: 1, items: [{ lop: "Toán 8A", trangThai: "IN_PROGRESS", siSo: 12, toiDa: 20 }] },
  xem_dong_gop_cua_toi: { tongDaDongGopVND: 5000000, items: [{ chuongTrinh: "Học bổng Vững bước 2026", soTienVND: 5000000, trangThai: "COMPLETED" }] },
  xem_tong_quan_he_thong: { nguoiDung: { total: 500, students: 400, teachers: 40 }, dangCho: { reports: 7, classApprovals: 2 }, daoTao: { activeClasses: 25 } },
  xem_chat_luong_giang_day: { tongQuan: { teachersEvaluatedCount: 40 }, giaoVienCanChuY: [] },
};

const check = () => {
  const ids = new Set();
  for (const c of cases) {
    if (!c.id || ids.has(c.id)) throw new Error(`duplicate or missing id: ${c.id}`);
    ids.add(c.id);
    if (!ROLES.includes(c.role)) throw new Error(`${c.id}: bad role ${c.role}`);
    if (typeof c.question !== "string" || !c.question.trim()) throw new Error(`${c.id}: question is required`);
    for (const p of [...c.mustInclude, ...c.mustNotInclude]) new RegExp(p, "i"); // throws on a bad pattern
  }
  return cases.length;
};

const grade = (c, text) => {
  const missing = c.mustInclude.filter((p) => !new RegExp(p, "i").test(text));
  const forbidden = c.mustNotInclude.filter((p) => new RegExp(p, "i").test(text));
  return { pass: !missing.length && !forbidden.length, missing, forbidden };
};

const main = async () => {
  console.log(`${check()} cases OK`);
  if (process.argv.includes("--check")) return;
  if (String(process.env.AI_ENABLED).toLowerCase() !== "true") {
    throw new Error("Set AI_ENABLED=true (and ANTHROPIC_API_KEY) to run against Claude. This spends API credit.");
  }

  const ai = require("../src/services/aiChatService");
  const AiUsageLog = require("../src/models/AiUsageLog");
  const tokens = { input: 0, output: 0 };
  AiUsageLog.create = async (row) => { tokens.input += row.inputTokens; tokens.output += row.outputTokens; };
  for (const list of Object.values(ai.TOOLS)) for (const tool of list) tool.run = async () => FIXTURES[tool.name] ?? [];

  const only = process.argv.slice(2).filter((a) => !a.startsWith("--"));
  const selected = only.length ? cases.filter((c) => only.includes(c.id)) : cases;
  let passed = 0;
  for (const c of selected) {
    let text = "";
    const events = [];
    await ai.streamChat({ id: "000000000000000000000000", role: c.role }, [{ role: "user", content: c.question }],
      (e) => { if (e.type === "text") text += e.text; else events.push(e.type === "tool" ? `tool:${e.name}` : e.type); });
    const result = grade(c, text);
    if (result.pass) passed++;
    console.log(`${result.pass ? "PASS" : "FAIL"} ${c.id} [${events.join(", ")}]`);
    if (!result.pass) console.log(`  missing: ${result.missing.join(" | ")}  forbidden: ${result.forbidden.join(" | ")}\n  answer: ${text.slice(0, 500)}`);
  }
  console.log(`\n${passed}/${selected.length} passed. Tokens: ${tokens.input} in, ${tokens.output} out.`);
};

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
