import assert from "node:assert/strict";
import { aggregate, normalizePhone, normalizeEmail, findServiceContacts, filterRecords, normalizeRecords } from "../lib/aggregate.js";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));

// --- unit checks -----------------------------------------------------------
assert.equal(normalizePhone("8 999 123 45 67"), "+79991234567");
assert.equal(normalizePhone("+7 (999) 123-45-67"), "+79991234567");
assert.equal(normalizePhone("9005551212"), "+79005551212");
assert.equal(normalizePhone("123"), null);
assert.equal(normalizePhone("не указан"), null);
assert.equal(normalizePhone("abc"), null);

assert.equal(normalizeEmail("  BOB@Site.RU "), "bob@site.ru");
assert.equal(normalizeEmail("not-an-email"), null);

// --- service contacts on the real dataset ----------------------------------
const crm = [
  { id: "L1", name: "Иван Петров", phone: "8 999 123 45 67", email: "ivan@x.ru", amount: 1000, updated_at: "2026-10-01T10:00:00Z", status: "active" },
  { id: "L3", name: "Анна Волкова", phone: "+79160000001", email: "anna@mail.ru", amount: 300, updated_at: "2026-10-01T10:00:00Z", status: "active" },
  { id: "L4", name: "Анна (рабочий)", phone: "+79165550000", email: "anna.work@corp.ru", amount: 900, updated_at: "2026-10-06T10:00:00Z", status: "active" },
  { id: "L5", name: "Борис Сайтов", phone: "123", email: "bob@site.ru", amount: 400, updated_at: "2026-10-02T10:00:00Z", status: "active" },
  { id: "L6", name: "Павел Орлов", phone: "9005551212", email: "pavel@x.ru", amount: 500, updated_at: "2026-10-02T10:00:00Z", status: "active" },
  { id: "L7", name: "Елена Морозова", phone: "+7 926 777 88 99", email: "elena@x.ru", amount: 700, updated_at: "2026-10-04T10:00:00Z", status: "active" },
  { id: "L8", name: "Пётр (CRM)", phone: "8 (916) 445 56 67", email: "", amount: 1200, updated_at: "2026-10-05T10:00:00Z", status: "active" },
  { id: "L9", name: "Без контактов", phone: "", email: "", amount: 999, updated_at: "2026-10-01T10:00:00Z", status: "active" },
  { id: "L10", name: "Сергей Зайцев", phone: "+79211112233", email: "sergey@x.ru", amount: 250, updated_at: "2026-10-03T10:00:00Z", status: "active" },
  { id: "L11", name: "Иван Петров (актуальн)", phone: "", email: "ivan@x.ru", amount: 150, updated_at: "2026-10-07T10:00:00Z", status: "active" },
  { id: "L12", name: "Мусор", phone: "не указан", email: "", amount: 50, updated_at: "2026-10-01T10:00:00Z", status: "active" },
  { id: "L13", name: "Сотрудник A", phone: "+74951234567", email: "worker.a@corp.ru", amount: 110, updated_at: "2026-10-02T10:00:00Z", status: "active" },
  { id: "L14", name: "Сотрудник B", phone: "+74951234567", email: "worker.b@corp.ru", amount: 120, updated_at: "2026-10-03T10:00:00Z", status: "active" },
  { id: "L15", name: "Гость 1", phone: "+79201110001", email: "info@bestcompany.ru", amount: 60, updated_at: "2026-10-02T10:00:00Z", status: "active" },
  { id: "L16", name: "Гость 2", phone: "+79201110002", email: "info@bestcompany.ru", amount: 70, updated_at: "2026-10-03T10:00:00Z", status: "active" },
  { id: "L17", name: "Акция Выгода", phone: "+79995550077", email: "promo@spam-forms.ru", amount: 500, updated_at: "2026-10-05T10:00:00Z", status: "spam" },
  { id: "L18", name: "Розыгрыш призов", phone: "+79995550088", email: "win@spam-forms.ru", amount: 600, updated_at: "2026-10-06T10:00:00Z", status: "spam" },
];

const erp = [
  { code: "C1", full_name: "Петров Иван", contacts: { phones: ["+7 (999) 123-45-67"], emails: ["ivan@x.ru"] }, balance: 500, changed: "2026-10-02T10:00:00Z" },
  { code: "C2", full_name: "Волкова А.", contacts: { phones: ["+79160000001", "+79165550000"], emails: [] }, balance: 700, changed: "2026-10-05T10:00:00Z" },
  { code: "C3", full_name: "Сайтов Б.", contacts: { phones: ["+79031112233"], emails: ["BOB@site.ru"] }, balance: 600, changed: "2026-10-03T10:00:00Z" },
  { code: "C4", full_name: "Морозова Е.", contacts: { phones: ["8 926 777 88 99"], emails: ["elena@x.ru"] }, balance: 800, changed: "2026-10-06T10:00:00Z" },
  { code: "C5", full_name: "Мария Эрпова", contacts: { phones: ["+79990001122"], emails: ["maria@erp.ru"] }, balance: 300, changed: "2026-10-02T10:00:00Z" },
  { code: "C6", full_name: "Олег Эрпов", contacts: { phones: [], emails: ["oleg@erp.ru"] }, balance: 450, changed: "2026-10-04T10:00:00Z" },
  { code: "C7", full_name: "Битый клиент", contacts: { phones: ["abc"], emails: [] }, balance: 100, changed: "2026-10-01T10:00:00Z" },
  { code: "C8", full_name: "Пётр (1С)", contacts: { phones: ["+79164455667"], emails: ["petr@erp.ru"] }, balance: 200, changed: "2026-10-04T10:00:00Z" },
  { code: "C9", full_name: "Сотрудник C", contacts: { phones: ["+74951234567"], emails: ["worker.c@corp.ru"] }, balance: 130, changed: "2026-10-04T10:00:00Z" },
  { code: "C10", full_name: "Сотрудник D", contacts: { phones: ["+74951234567"], emails: ["worker.d@corp.ru"] }, balance: 140, changed: "2026-10-05T10:00:00Z" },
  { code: "C11", full_name: "Гость 3", contacts: { phones: ["+79201110003"], emails: ["info@bestcompany.ru"] }, balance: 80, changed: "2026-10-04T10:00:00Z" },
];

const records = normalizeRecords({ crm, erp });
const { kept, dropped } = filterRecords(records);
const service = findServiceContacts(kept);
assert.deepEqual([...service.servicePhones].sort(), ["+74951234567"]);
assert.deepEqual([...service.serviceEmails].sort(), ["info@bestcompany.ru"]);

const result = aggregate({ crm, erp });
assert.deepEqual(result.stats, {
  crm_fetched: 17,
  erp_fetched: 11,
  records_dropped: 5,
  duplicates_merged: 7,
  unique_clients: 16,
});

// Shared contacts never leak into the output and never link people.
for (const client of result.clients) {
  assert.ok(!client.phones.includes("+74951234567"));
  assert.ok(!client.emails.includes("info@bestcompany.ru"));
}

const ivan = result.clients.find((c) => c.emails.includes("ivan@x.ru"));
assert.equal(ivan.amount, 1650);
assert.equal(ivan.name, "Иван Петров (актуальн)");

const anna = result.clients.find((c) => c.emails.includes("anna@mail.ru"));
assert.equal(anna.amount, 1900);
assert.deepEqual(anna.phones, ["+79160000001", "+79165550000"]);

// Idempotency: two runs produce identical payloads.
assert.deepEqual(aggregate({ crm, erp }), aggregate({ crm, erp }));

// Snapshot must match the freshly computed payload.
const snapshot = JSON.parse(await readFile(join(__dirname, "..", "public", "result.json"), "utf8"));
assert.deepEqual(snapshot, { clients: result.clients, stats: result.stats });

console.log("all tests passed");
