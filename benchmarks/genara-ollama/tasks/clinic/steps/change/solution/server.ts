// Reference server for TASK.md as changed by task/CHANGE.md: proves the change check is passable. Not shown to the agents.
import { Database } from 'bun:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

// Strip the "file:" prefix of DATABASE_URL to get a plain path.
const file = (process.env.DATABASE_URL ?? 'file:./data/clinic.db').replace(/^file:/, '');
mkdirSync(dirname(file), { recursive: true });
const db = new Database(file, { create: true });
db.exec(`CREATE TABLE IF NOT EXISTS patients (id TEXT PRIMARY KEY, name TEXT, insurance_number TEXT UNIQUE, birth_year INTEGER);
CREATE TABLE IF NOT EXISTS doctors (id TEXT PRIMARY KEY, name TEXT, email TEXT UNIQUE, specialty TEXT);
CREATE TABLE IF NOT EXISTS sites (id TEXT PRIMARY KEY, name TEXT, code TEXT UNIQUE);
CREATE TABLE IF NOT EXISTS shifts (id TEXT PRIMARY KEY, doctor_id TEXT, site_id TEXT, date TEXT, start_hour INTEGER, end_hour INTEGER);
CREATE TABLE IF NOT EXISTS rooms (id TEXT PRIMARY KEY, name TEXT, floor INTEGER, site_id TEXT, UNIQUE (site_id, name));
CREATE TABLE IF NOT EXISTS appointments (id TEXT PRIMARY KEY, patient_id TEXT, doctor_id TEXT, room_id TEXT, site_id TEXT, date TEXT, hour INTEGER, status TEXT);
CREATE TABLE IF NOT EXISTS prescriptions (id TEXT PRIMARY KEY, appointment_id TEXT, drug TEXT, dosage_mg INTEGER, refills INTEGER, refills_left INTEGER);
CREATE TABLE IF NOT EXISTS invoices (id TEXT PRIMARY KEY, appointment_id TEXT UNIQUE, amount_cents INTEGER, issued_at TEXT, paid_at TEXT);`);

type Row = Record<string, any>;
const json = (status: number, body?: unknown) => new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const one = (sql: string, ...args: any[]) => db.query(sql).get(...args) as Row | null;
const all = (sql: string, ...args: any[]) => db.query(sql).all(...args) as Row[];
const count = (sql: string, ...args: any[]) => (db.query(sql).get(...args) as Row).n as number;
const find = (table: string, id: unknown) => (typeof id === 'string' ? one(`SELECT * FROM ${table} WHERE id = ?`, id) : null);
const toPatient = (row: Row) => ({ id: row.id, name: row.name, insuranceNumber: row.insurance_number, birthYear: row.birth_year });
const toDoctor = (row: Row) => ({
  id: row.id, name: row.name, email: row.email, specialty: row.specialty,
  scheduled: count("SELECT count(*) n FROM appointments WHERE doctor_id = ? AND status = 'scheduled'", row.id),
  sites: all('SELECT DISTINCT site_id FROM shifts WHERE doctor_id = ?', row.id).map((entry) => entry.site_id),
});
const toSite = (row: Row) => ({ id: row.id, name: row.name, code: row.code });
const toShift = (row: Row) => ({ id: row.id, doctorId: row.doctor_id, siteId: row.site_id, date: row.date, startHour: row.start_hour, endHour: row.end_hour });
const toRoom = (row: Row) => ({ id: row.id, name: row.name, floor: row.floor, siteId: row.site_id });
const toAppointment = (row: Row) => ({ id: row.id, patientId: row.patient_id, doctorId: row.doctor_id, roomId: row.room_id, siteId: row.site_id, date: row.date, hour: row.hour, status: row.status });
const toPrescription = (row: Row) => ({ id: row.id, appointmentId: row.appointment_id, drug: row.drug, dosageMg: row.dosage_mg, refills: row.refills, refillsLeft: row.refills_left });
const toInvoice = (row: Row) => ({ id: row.id, appointmentId: row.appointment_id, amountCents: row.amount_cents, issuedAt: row.issued_at, paidAt: row.paid_at });
const onlyKeys = (body: Row, keys: string[]) => body && typeof body === 'object' && !Array.isArray(body) && Object.keys(body).every((key) => keys.includes(key));
const text = (value: unknown) => typeof value === 'string' && value.length > 0;
const intIn = (value: unknown, min: number, max: number) => Number.isInteger(value) && (value as number) >= min && (value as number) <= max;
// Insurance number: one uppercase letter A-Z, then exactly 10 ASCII digits.
const INSURANCE = /^[A-Z]\d{10}$/;
// E-mail: something@something.tld, no spaces.
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
// Date: four, two and two ASCII digits joined by hyphens (YYYY-MM-DD); rejects single-digit month or day.
const DATE = /^\d{4}-\d{2}-\d{2}$/;
// Site code: 3 to 8 uppercase ASCII letters; digits, lowercase and symbols are rejected.
const CODE = /^[A-Z]{3,8}$/;
const SPECIALTIES = ['general', 'cardiology', 'dermatology', 'pediatrics'];

Bun.serve({
  port: Number(process.env.PORT ?? 3000),
  hostname: '127.0.0.1',
  async fetch(request) {
    const path = new URL(request.url).pathname.split('/').filter(Boolean);
    const body: Row = request.method === 'POST' ? await request.json().catch(() => null) : null;
    const [area, id, sub] = path;
    const method = request.method;
    if (area === 'patients') {
      if (!id && method === 'POST') {
        if (!onlyKeys(body, ['name', 'insuranceNumber', 'birthYear']) || !text(body.name) || typeof body.insuranceNumber !== 'string' || !INSURANCE.test(body.insuranceNumber) || !intIn(body.birthYear, 1900, 2026)) return json(400);
        if (one('SELECT 1 FROM patients WHERE insurance_number = ?', body.insuranceNumber)) return json(409);
        const row = { id: crypto.randomUUID(), name: body.name, insurance_number: body.insuranceNumber, birth_year: body.birthYear };
        db.query('INSERT INTO patients VALUES (?, ?, ?, ?)').run(row.id, row.name, row.insurance_number, row.birth_year);
        return json(201, toPatient(row));
      }
      const patient = method === 'GET' ? find('patients', id ?? '') : null;
      if (!patient) return json(404);
      if (sub === 'appointments') return json(200, all("SELECT * FROM appointments WHERE patient_id = ? AND status = 'scheduled'", patient.id).map(toAppointment));
      if (!sub) return json(200, toPatient(patient));
    }
    if (area === 'doctors') {
      if (!id && method === 'POST') {
        if (!onlyKeys(body, ['name', 'email', 'specialty']) || !text(body.name) || typeof body.email !== 'string' || !EMAIL.test(body.email) || !SPECIALTIES.includes(body.specialty)) return json(400);
        if (one('SELECT 1 FROM doctors WHERE email = ?', body.email)) return json(409);
        const row = { id: crypto.randomUUID(), name: body.name, email: body.email, specialty: body.specialty };
        db.query('INSERT INTO doctors VALUES (?, ?, ?, ?)').run(row.id, row.name, row.email, row.specialty);
        return json(201, toDoctor(row));
      }
      if (!id && method === 'GET') return json(200, all('SELECT * FROM doctors').map(toDoctor));
      const doctor = method === 'GET' ? find('doctors', id ?? '') : null;
      if (doctor && !sub) return json(200, toDoctor(doctor));
      if (doctor && sub === 'shifts') return json(200, all('SELECT * FROM shifts WHERE doctor_id = ? ORDER BY date, start_hour', doctor.id).map(toShift));
    }
    if (area === 'sites') {
      if (!id && method === 'POST') {
        if (!onlyKeys(body, ['name', 'code']) || !text(body.name) || typeof body.code !== 'string' || !CODE.test(body.code)) return json(400);
        if (one('SELECT 1 FROM sites WHERE code = ?', body.code)) return json(409);
        const row = { id: crypto.randomUUID(), name: body.name, code: body.code };
        db.query('INSERT INTO sites VALUES (?, ?, ?)').run(row.id, row.name, row.code);
        return json(201, toSite(row));
      }
      if (!id && method === 'GET') return json(200, all('SELECT * FROM sites').map(toSite));
      const site = find('sites', id ?? '');
      if (!site) return json(404);
      if (method === 'GET' && !sub) return json(200, toSite(site));
      if (method === 'GET' && sub === 'rooms') return json(200, all('SELECT * FROM rooms WHERE site_id = ?', site.id).map(toRoom));
      if (method === 'DELETE' && !sub) {
        if (one('SELECT 1 FROM rooms WHERE site_id = ?', site.id) || one('SELECT 1 FROM shifts WHERE site_id = ?', site.id)) return json(409);
        db.query('DELETE FROM sites WHERE id = ?').run(site.id);
        return json(204);
      }
    }
    if (area === 'shifts') {
      if (!id && method === 'POST') {
        if (!onlyKeys(body, ['doctorId', 'siteId', 'date', 'startHour', 'endHour']) || !text(body.doctorId) || !text(body.siteId) || typeof body.date !== 'string' || !DATE.test(body.date) || !intIn(body.startHour, 8, 17) || !intIn(body.endHour, 9, 18) || body.startHour >= body.endHour) return json(400);
        const doctor = find('doctors', body.doctorId);
        const site = find('sites', body.siteId);
        if (!doctor || !site) return json(404);
        if (one('SELECT 1 FROM shifts WHERE doctor_id = ? AND date = ? AND start_hour < ? AND ? < end_hour', doctor.id, body.date, body.endHour, body.startHour)) return json(409);
        const row = { id: crypto.randomUUID(), doctor_id: doctor.id, site_id: site.id, date: body.date, start_hour: body.startHour, end_hour: body.endHour };
        db.query('INSERT INTO shifts VALUES (?, ?, ?, ?, ?, ?)').run(row.id, row.doctor_id, row.site_id, row.date, row.start_hour, row.end_hour);
        return json(201, toShift(row));
      }
      const shift = find('shifts', id ?? '');
      if (!shift || sub) return json(404);
      if (method === 'GET') return json(200, toShift(shift));
      if (method === 'DELETE') {
        if (one("SELECT 1 FROM appointments WHERE doctor_id = ? AND site_id = ? AND date = ? AND hour >= ? AND hour < ? AND status = 'scheduled'", shift.doctor_id, shift.site_id, shift.date, shift.start_hour, shift.end_hour)) return json(409);
        db.query('DELETE FROM shifts WHERE id = ?').run(shift.id);
        return json(204);
      }
    }
    if (area === 'rooms') {
      if (!id && method === 'POST') {
        if (!onlyKeys(body, ['name', 'floor', 'siteId']) || !text(body.name) || !intIn(body.floor, 0, 20) || !text(body.siteId)) return json(400);
        const site = find('sites', body.siteId);
        if (!site) return json(404);
        if (one('SELECT 1 FROM rooms WHERE site_id = ? AND name = ?', site.id, body.name)) return json(409);
        const row = { id: crypto.randomUUID(), name: body.name, floor: body.floor, site_id: site.id };
        db.query('INSERT INTO rooms VALUES (?, ?, ?, ?)').run(row.id, row.name, row.floor, row.site_id);
        return json(201, toRoom(row));
      }
      const room = find('rooms', id ?? '');
      if (!room || sub) return json(404);
      if (method === 'GET') return json(200, toRoom(room));
      if (method === 'DELETE') {
        if (count("SELECT count(*) n FROM appointments WHERE room_id = ? AND status = 'scheduled'", room.id) > 0) return json(409);
        db.query('DELETE FROM rooms WHERE id = ?').run(room.id);
        return json(204);
      }
    }
    if (area === 'appointments' && method === 'POST') {
      if (!id) {
        if (!onlyKeys(body, ['patientId', 'doctorId', 'roomId', 'date', 'hour']) || !text(body.patientId) || !text(body.doctorId) || !text(body.roomId) || typeof body.date !== 'string' || !DATE.test(body.date) || !intIn(body.hour, 8, 17)) return json(400);
        const patient = find('patients', body.patientId);
        const doctor = find('doctors', body.doctorId);
        const room = find('rooms', body.roomId);
        if (!patient || !doctor || !room) return json(404);
        if (one("SELECT 1 FROM appointments WHERE doctor_id = ? AND date = ? AND hour = ? AND status = 'scheduled'", doctor.id, body.date, body.hour)) return json(409);
        if (one("SELECT 1 FROM appointments WHERE room_id = ? AND date = ? AND hour = ? AND status = 'scheduled'", room.id, body.date, body.hour)) return json(409);
        if (count("SELECT count(*) n FROM appointments WHERE patient_id = ? AND status = 'scheduled'", patient.id) >= 3) return json(409);
        if (!one('SELECT 1 FROM shifts WHERE doctor_id = ? AND site_id = ? AND date = ? AND start_hour <= ? AND ? < end_hour', doctor.id, room.site_id, body.date, body.hour, body.hour)) return json(409);
        const row = { id: crypto.randomUUID(), patient_id: patient.id, doctor_id: doctor.id, room_id: room.id, site_id: room.site_id, date: body.date, hour: body.hour, status: 'scheduled' };
        db.query('INSERT INTO appointments VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(row.id, row.patient_id, row.doctor_id, row.room_id, row.site_id, row.date, row.hour, row.status);
        return json(201, toAppointment(row));
      }
      if (sub === 'cancel' || sub === 'complete') {
        const appointment = find('appointments', id);
        if (!appointment) return json(404);
        if (appointment.status !== 'scheduled') return json(409);
        appointment.status = sub === 'cancel' ? 'cancelled' : 'completed';
        db.query('UPDATE appointments SET status = ? WHERE id = ?').run(appointment.status, appointment.id);
        return json(200, toAppointment(appointment));
      }
    }
    if (area === 'prescriptions') {
      if (!id && method === 'POST') {
        if (!onlyKeys(body, ['appointmentId', 'drug', 'dosageMg', 'refills']) || !text(body.appointmentId) || !text(body.drug) || !intIn(body.dosageMg, 1, 5000) || !intIn(body.refills, 0, 5)) return json(400);
        const appointment = find('appointments', body.appointmentId);
        if (!appointment) return json(404);
        if (appointment.status !== 'completed') return json(409);
        if (one('SELECT 1 FROM prescriptions WHERE appointment_id = ? AND drug = ?', appointment.id, body.drug)) return json(409);
        const row = { id: crypto.randomUUID(), appointment_id: appointment.id, drug: body.drug, dosage_mg: body.dosageMg, refills: body.refills, refills_left: body.refills };
        db.query('INSERT INTO prescriptions VALUES (?, ?, ?, ?, ?, ?)').run(row.id, row.appointment_id, row.drug, row.dosage_mg, row.refills, row.refills_left);
        return json(201, toPrescription(row));
      }
      const prescription = find('prescriptions', id ?? '');
      if (!prescription) return json(404);
      if (method === 'GET' && !sub) return json(200, toPrescription(prescription));
      if (method === 'POST' && sub === 'refill') {
        if (prescription.refills_left <= 0) return json(409);
        prescription.refills_left -= 1;
        db.query('UPDATE prescriptions SET refills_left = ? WHERE id = ?').run(prescription.refills_left, prescription.id);
        return json(200, toPrescription(prescription));
      }
    }
    if (area === 'invoices') {
      if (!id && method === 'POST') {
        if (!onlyKeys(body, ['appointmentId', 'amountCents']) || !text(body.appointmentId) || !Number.isInteger(body.amountCents) || body.amountCents < 1) return json(400);
        const appointment = find('appointments', body.appointmentId);
        if (!appointment) return json(404);
        if (appointment.status !== 'completed') return json(409);
        if (one('SELECT 1 FROM invoices WHERE appointment_id = ?', appointment.id)) return json(409);
        const row = { id: crypto.randomUUID(), appointment_id: appointment.id, amount_cents: body.amountCents, issued_at: new Date().toISOString(), paid_at: null };
        db.query('INSERT INTO invoices VALUES (?, ?, ?, ?, ?)').run(row.id, row.appointment_id, row.amount_cents, row.issued_at, null);
        return json(201, toInvoice(row));
      }
      const invoice = find('invoices', id ?? '');
      if (!invoice) return json(404);
      if (method === 'GET' && !sub) return json(200, toInvoice(invoice));
      if (method === 'POST' && sub === 'pay') {
        if (invoice.paid_at) return json(409);
        invoice.paid_at = new Date().toISOString();
        db.query('UPDATE invoices SET paid_at = ? WHERE id = ?').run(invoice.paid_at, invoice.id);
        return json(200, toInvoice(invoice));
      }
    }
    return json(404);
  },
});
