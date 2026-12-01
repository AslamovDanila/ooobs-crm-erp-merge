/**
 * Normalisation + transitive merge of CRM leads and 1C clients.
 *
 * Key rules:
 *  - phones -> +7XXXXXXXXXX (strictly 11 digits, leading 7), invalid ones are dropped;
 *  - emails  -> trim + lowercase (basic syntax validation);
 *  - a record with no valid phone AND no valid email is dropped;
 *  - CRM records with status "spam" are dropped as well;
 *  - "service" (shared) contacts are detected and NEVER used for merging and
 *    never exposed in the output;
 *  - the rest is merged transitively by any phone/email intersection.
 */

const PHONE_RE = /^\+\d{11}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function normalizePhone(value) {
  if (value === null || value === undefined) return null;
  let digits = String(value).replace(/\D/g, "");
  if (digits.length === 11 && digits[0] === "8") digits = "7" + digits.slice(1);
  if (digits.length === 10) digits = "7" + digits;
  if (digits.length !== 11 || digits[0] !== "7") return null;
  const phone = "+" + digits;
  return PHONE_RE.test(phone) ? phone : null;
}

export function normalizeEmail(value) {
  if (value === null || value === undefined) return null;
  const email = String(value).trim().toLowerCase();
  return EMAIL_RE.test(email) ? email : null;
}

function unique(values) {
  return [...new Set(values)];
}

/** Turn raw API items into a unified record shape. */
export function normalizeRecords({ crm, erp }) {
  const records = [];

  for (const item of crm) {
    records.push({
      source: "crm",
      id: String(item.id),
      name: item.name ?? "",
      phones: unique([normalizePhone(item.phone)].filter(Boolean)),
      emails: unique([normalizeEmail(item.email)].filter(Boolean)),
      amount: Number(item.amount) || 0,
      timestamp: Date.parse(item.updated_at) || 0,
      status: String(item.status ?? "").toLowerCase(),
    });
  }

  for (const item of erp) {
    const phones = unique((item.contacts?.phones ?? []).map(normalizePhone).filter(Boolean));
    const emails = unique((item.contacts?.emails ?? []).map(normalizeEmail).filter(Boolean));
    records.push({
      source: "erp",
      id: String(item.code),
      name: item.full_name ?? "",
      phones,
      emails,
      amount: Number(item.balance) || 0,
      timestamp: Date.parse(item.changed) || 0,
      status: "active",
    });
  }

  return records;
}

/** Drop spam and records without any usable contact. */
export function filterRecords(records) {
  const kept = [];
  const dropped = [];

  for (const record of records) {
    if (record.status === "spam") {
      dropped.push({ record, reason: "spam" });
    } else if (record.phones.length === 0 && record.emails.length === 0) {
      dropped.push({ record, reason: "no_contacts" });
    } else {
      kept.push(record);
    }
  }

  return { kept, dropped };
}

function contactKeys(record) {
  return [
    ...record.phones.map((phone) => "phone:" + phone),
    ...record.emails.map((email) => "email:" + email),
  ];
}

function groupByContact(records) {
  const index = new Map();
  for (const record of records) {
    for (const key of contactKeys(record)) {
      if (!index.has(key)) index.set(key, []);
      index.get(key).push(record);
    }
  }
  return index;
}

/**
 * How many connected components do `records` form if we ignore one contact key?
 * Used to tell a genuinely shared contact from a personal one:
 * a service contact glues together records that are otherwise unrelated.
 */
function componentCountWithout(records, excludedKey) {
  const parent = records.map((_, i) => i);
  const find = (i) => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]];
      i = parent[i];
    }
    return i;
  };
  const union = (a, b) => {
    a = find(a);
    b = find(b);
    if (a !== b) parent[b] = a;
  };

  const index = new Map();
  records.forEach((record, i) => {
    for (const key of contactKeys(record)) {
      if (key === excludedKey) continue;
      if (!index.has(key)) index.set(key, []);
      index.get(key).push(i);
    }
  });
  for (const positions of index.values()) {
    for (let i = 1; i < positions.length; i++) union(positions[0], positions[i]);
  }

  return new Set(records.map((_, i) => find(i))).size;
}

/**
 * A contact is "service" when it occurs on 3+ different records AND, after
 * removing that single contact, those records still fall apart into 3+
 * separate groups. Example: +74951234567 is used by four employees with four
 * different personal emails -> service. A personal email that appears on three
 * records of the same person does not split them, so it stays personal.
 */
export function findServiceContacts(records) {
  const servicePhones = new Set();
  const serviceEmails = new Set();

  for (const [key, group] of groupByContact(records)) {
    const distinct = unique(group);
    if (distinct.length < 3) continue;
    if (componentCountWithout(distinct, key) < 3) continue;

    const [type, value] = key.split(":");
    if (type === "phone") servicePhones.add(value);
    if (type === "email") serviceEmails.add(value);
  }

  return { servicePhones, serviceEmails };
}

/** Transitive union-find merge by all non-service contacts. */
export function mergeRecords(records, { servicePhones, serviceEmails }) {
  const parent = records.map((_, i) => i);
  const find = (i) => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]];
      i = parent[i];
    }
    return i;
  };
  const union = (a, b) => {
    a = find(a);
    b = find(b);
    if (a !== b) parent[b] = a;
  };

  const owner = new Map();
  records.forEach((record, i) => {
    for (const phone of record.phones) {
      if (servicePhones.has(phone)) continue;
      const key = "phone:" + phone;
      if (owner.has(key)) union(i, owner.get(key));
      else owner.set(key, i);
    }
    for (const email of record.emails) {
      if (serviceEmails.has(email)) continue;
      const key = "email:" + email;
      if (owner.has(key)) union(i, owner.get(key));
      else owner.set(key, i);
    }
  });

  const groups = new Map();
  records.forEach((record, i) => {
    const root = find(i);
    if (!groups.has(root)) groups.set(root, []);
    groups.get(root).push(record);
  });

  return [...groups.values()];
}

export function buildClients(groups, { servicePhones, serviceEmails }) {
  const clients = groups.map((records) => {
    // The freshest record wins the name.
    const freshest = [...records].sort((a, b) => b.timestamp - a.timestamp)[0];

    return {
      name: freshest.name,
      phones: unique(records.flatMap((r) => r.phones))
        .filter((phone) => !servicePhones.has(phone))
        .sort(),
      emails: unique(records.flatMap((r) => r.emails))
        .filter((email) => !serviceEmails.has(email))
        .sort(),
      amount: records.reduce((sum, r) => sum + r.amount, 0),
      sources: unique(records.map((r) => r.source)).sort(),
    };
  });

  // Stable output makes repeated runs byte-for-byte identical (idempotency).
  clients.sort((a, b) => a.name.localeCompare(b.name, "ru"));
  return clients;
}

export function aggregate({ crm, erp }) {
  const records = normalizeRecords({ crm, erp });
  const { kept, dropped } = filterRecords(records);
  const service = findServiceContacts(kept);
  const groups = mergeRecords(kept, service);
  const clients = buildClients(groups, service);

  return {
    clients,
    stats: {
      crm_fetched: crm.length,
      erp_fetched: erp.length,
      records_dropped: dropped.length,
      duplicates_merged: kept.length - clients.length,
      unique_clients: clients.length,
    },
    diagnostics: {
      service_contacts: [
        ...[...service.servicePhones].sort(),
        ...[...service.serviceEmails].sort(),
      ],
      dropped: dropped.map(({ record, reason }) => ({
        source: record.source,
        id: record.id,
        reason,
      })),
    },
  };
}

export async function fetchAllPages(baseUrl, token) {
  const items = [];
  let page = 1;
  let totalPages = 1;

  do {
    const url = new URL(baseUrl);
    url.searchParams.set("page", String(page));
    const response = await fetch(url, {
      headers: { "X-Auth-Token": token, Accept: "application/json" },
    });
    if (!response.ok) {
      throw new Error(`GET ${url} failed: ${response.status} ${response.statusText}`);
    }
    const body = await response.json();
    totalPages = Number(body.total_pages) || 1;
    items.push(...(body.items ?? []));
    page += 1;
  } while (page <= totalPages);

  return items;
}

export async function fetchSources() {
  const token = process.env.OOOBS_TOKEN || "ooobs-task-2026";
  const crmUrl = process.env.CRM_URL || "https://test.ooobs.ru/api/v3/crm";
  const erpUrl = process.env.ERP_URL || "https://test.ooobs.ru/api/v3/erp";

  const [crm, erp] = await Promise.all([
    fetchAllPages(crmUrl, token),
    fetchAllPages(erpUrl, token),
  ]);

  return { crm, erp };
}

/** Full pipeline: fetch both sources -> public JSON payload. */
export async function buildResult() {
  const { crm, erp } = await fetchSources();
  const { clients, stats } = aggregate({ crm, erp });
  return { clients, stats };
}
