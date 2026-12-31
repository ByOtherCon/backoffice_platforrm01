import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { q } from './db.js';
import { HttpError, readJson, readRaw, send, bad } from './http.js';
import * as auth from './auth.js';
import * as admin from './admin.js';
import * as pj from './projectApi.js';
import * as bl from './billingApi.js';
import * as track from './tracking.js';
import * as tc from './timeclock.js';
import * as cp from './compliance.js';
import * as ap from './approvals.js';
import * as dc from './documents.js';
import * as rc from './receipts.js';
import * as ai from './ai.js';
import * as oh from './overheadApi.js';
import * as ms from './messaging.js';
import * as es from './estimating.js';
import * as fu from './followups.js';
import * as aiu from './aiUsage.js';
import * as folders from './folders.js';
import * as sharepoint from './sharepoint.js';
import { verifyAddress } from './address.js';
import * as db from './dashboard.js';
import * as rp from './reports.js';
import * as tk from './takeoff.js';
import * as bd from './bids.js';
import * as pw from './passwords.js';
import * as ct from './contracts.js';
import * as pd from './projectDraft.js';
import * as cod from './changeOrderDoc.js';
import * as ppr from './projectProposals.js';
import * as ph from './projectsHome.js';
import * as qbc from './qbCosts.js';
import * as sv from './subVerify.js';
import * as qbo from './quickbooks.js';
import * as qbr from './qbReset.js';
import * as va from './vendorAccounts.js';
import { helpDocs } from './help.js';
import * as vr from './vendorRead.js';
import * as bn from './bundles.js';
import * as cal from './calendar.js';
import * as sms from './sms.js';
import * as esign from './esign.js';
import * as ec from './estimateChat.js';
import * as calc from './calc/index.js';
import * as pastJobs from './priceHistory.js';
import * as avs from './aiVsSubmitted.js';
import * as gcRecord from './gcRecord.js';
import * as rcv from './receivables.js';
import * as qbi from './qbImport.js';
import * as acc from './access.js';
import * as gl from './googleLogin.js';
import * as lt from './loginTime.js';
import * as xw from './extraWork.js';
import * as pa from './payApps.js';
import * as lw from './lienWaivers.js';
import * as da from './dailyAlerts.js';
import * as lb from './laborBudget.js';
import * as pr from './productionRates.js';
import { bootstrapOwner, recoverOwner } from './bootstrap.js';

const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const SECURE = process.env.NODE_ENV === 'production';
const routes = [];
export const _routes = routes;   // for the access tests
const route = (method, pattern, handler, opts = {}) => routes.push({ ...opts, method, pattern, re: new RegExp('^' + pattern.replace(/:[a-z]+/gi, '([^/]+)') + '$'), names: [...pattern.matchAll(/:([a-z]+)/gi)].map((m) => m[1]), handler });
const uuid = (v) => { if (!/^[0-9a-f-]{36}$/i.test(v)) throw new HttpError(404, 'Not found.'); return v; };
const manage = (u) => { auth.requireRole(u, auth.MANAGE); };
const adminOnly = (u) => { auth.requireRole(u, auth.SUPER); };
// Owner only, with a plain message for office staff that says what to do instead (anyone else gets the usual refusal).
const ownerOr = (u, msg) => { if (u && auth.MANAGE.includes(u.role) && !auth.SUPER.includes(u.role)) throw new HttpError(403, msg); auth.requireRole(u, auth.SUPER); };
const OWNER_PAYS = 'Only the owner records a payment directly. Use Request Payment to send it for approval.';

route('POST', '/api/login', async ({ body, res }) => {
  const { token, user } = await auth.login(body.email, body.password);
  send(res, 200, { user }, { 'set-cookie': auth.sessionCookie(token, SECURE) });
  return 'sent';
});
// Sign in with Google (company Workspace accounts only). These pages are public: the person is not signed in yet.
route('GET', '/api/auth/options', async () => gl.options());
route('GET', '/api/auth/google/start', async ({ res }) => { const s = gl.start(SECURE); res.writeHead(302, { location: s.url, 'set-cookie': s.setCookie, 'cache-control': 'no-store' }); res.end(); return 'sent'; });
route('GET', '/api/auth/google/callback', async ({ req, res }) => {
  const p = new URL(req.url, 'http://x').searchParams;
  const r = p.get('error') ? { error: 'Google did not allow the sign-in.' } : await gl.finish(req, p.get('code'), p.get('state'));
  const headers = { 'cache-control': 'no-store', 'set-cookie': [gl.clearNonce(SECURE)], location: '/#/dashboard' };
  if (r.token) headers['set-cookie'].push(auth.sessionCookie(r.token, SECURE)); else headers.location = '/?login_error=' + encodeURIComponent(r.error);
  res.writeHead(302, headers); res.end(); return 'sent';
});
route('POST', '/api/logout', async ({ user, res }) => { if (user) await auth.logout(user.token); send(res, 200, { ok: true }, { 'set-cookie': auth.clearCookie(SECURE) }); return 'sent'; });
route('GET', '/api/me', async ({ user }) => { if (!user) throw new HttpError(401, 'Sign in required.'); return { user: { id: user.id, email: user.email, name: user.name, role: user.role, areas: acc.areasFor(user), clock: !!user.linkedEmployeeId } }; });
route('GET', '/api/access/options', async ({ user }) => { auth.requireRole(user, auth.SUPER); return acc.options(db.widgetList()); });

route('POST', '/api/me/password', async ({ user, body }) => { if (!user) throw new HttpError(401, 'Sign in required.'); return pw.changeOwn(user, body.current, body.next); });
// Reset links by email are switched off. The three routes stay, and stay public, so an old page or an old link gets a clear answer.
route('POST', '/api/password/forgot', async () => pw.requestReset());
route('GET', '/api/password/reset/:token', async () => pw.checkReset());
route('POST', '/api/password/reset', async () => pw.finishReset());

// Admin: master records
const seen = (user) => ({ rates: auth.SUPER.includes(user.role), approver: auth.APPROVERS.includes(user.role) });   // pay rates: the owner only; the W-9 file: approvers
for (const kind of Object.keys(admin.KINDS)) {
  // A project manager picks from these lists but does not need contact details, addresses or tax and insurance status: they get names only.
  route('GET', `/api/admin/${kind}`, async ({ user }) => { auth.requireRole(user, [...auth.MANAGE, 'Project Manager']); const rows = await admin.list(kind, seen(user)); return auth.MANAGE.includes(user.role) ? rows : rows.map((r) => Object.fromEntries(['id', 'name', 'archived', 'active', 'sort', 'provider_type', 'position'].filter((k) => k in r).map((k) => [k, r[k]]))); });
  route('POST', `/api/admin/${kind}`, async ({ user, body }) => { manage(user); if (admin.touchesPay(kind, body)) auth.requireRole(user, auth.SUPER); return admin.shown(kind, await admin.create(kind, body), seen(user)); });
  route('PUT', `/api/admin/${kind}/:id`, async ({ user, body, params }) => { manage(user); if (admin.touchesPay(kind, body)) auth.requireRole(user, auth.SUPER); return admin.shown(kind, await admin.update(kind, uuid(params.id), body), seen(user)); });
  route('DELETE', `/api/admin/${kind}/:id`, async ({ user, params }) => { manage(user); await admin.remove(kind, uuid(params.id)); return { ok: true }; });
}
route('GET', '/api/admin/users', async ({ user }) => { adminOnly(user); return admin.listUsers(); });
route('POST', '/api/admin/users', async ({ user, body }) => { adminOnly(user); return admin.createUser(body); });
route('PUT', '/api/admin/users/:id', async ({ user, body, params }) => { adminOnly(user); return admin.updateUser(uuid(params.id), body, user); });
route('GET', '/api/admin/password-resets', async ({ user }) => { adminOnly(user); return pw.listResets(); });   // owner only: every reset link ever asked for, read-only
// Login time (Admin, Company): who is signed in and active now, and today's active hours per person. Super Admin and Sub Admin.
route('GET', '/api/admin/login-time', async ({ user }) => { auth.requireRole(user, auth.APPROVERS); return lt.today(); });

// People who can be assigned estimating work: the owner, Sub Admins, and Estimators
route('GET', '/api/team/estimators', async ({ user }) => { auth.requireRole(user, [...auth.MANAGE, 'Estimator', 'Project Manager']); return q(`SELECT id, name, email, title FROM app_users WHERE active AND role IN ('Super Admin','Sub Admin','Estimator') ORDER BY name`); });

// Dashboard and projects
route('GET', '/api/dashboard', async ({ user }) => { auth.requireRole(user, [...auth.MANAGE, 'Project Manager', 'Estimator']); return pj.dashboard(user, auth.MANAGE.includes(user.role)); });
route('GET', '/api/projects', async ({ user }) => { auth.requireRole(user, [...auth.MANAGE, 'Project Manager']); return pj.listProjects(user, auth.MANAGE.includes(user.role)); });
route('GET', '/api/projects/deleted', async ({ user }) => { auth.requireRole(user, ['Super Admin']); return (await import('./projectDelete.js')).deletedProjects(); });
route('GET', '/api/projects/home', async ({ req, user }) => { auth.requireRole(user, [...auth.MANAGE, 'Project Manager']); return ph.projectsHome(user, auth.MANAGE.includes(user.role), q1(req, 'year')); });
route('POST', '/api/projects', async ({ user, body }) => { manage(user); return pj.createProject(body); });
route('GET', '/api/projects/:id', async ({ user, params }) => { await auth.requireProject(user, uuid(params.id)); return pj.getProject(params.id); });
route('POST', '/api/projects/:id/locate', async ({ user, params, body }) => { manage(user); const g = await pj.locateProject(uuid(params.id), { enable: !!body?.enable }); if (!g) throw new HttpError(422, 'The address could not be found on the map. Check the project address, or enter the coordinates by hand.'); return g; });
route('PUT', '/api/projects/:id', async ({ user, params, body }) => { manage(user); await pj.updateProject(uuid(params.id), body); return { ok: true }; });
// deleting a project from the platform (owner only; it can be restored from Admin, its files stay in SharePoint)
route('POST', '/api/projects/:id/delete', async ({ user, params, body }) => { auth.requireRole(user, ['Super Admin']); return (await import('./projectDelete.js')).deleteProject(user, uuid(params.id), { confirmName: body?.confirmName }); });
route('POST', '/api/projects/:id/restore', async ({ user, params }) => { auth.requireRole(user, ['Super Admin']); return (await import('./projectDelete.js')).restoreProject(user, uuid(params.id)); });
route('POST', '/api/projects/:id/trades', async ({ user, params, body }) => { manage(user); await pj.addTrade(uuid(params.id), body); return { ok: true }; });
route('PUT', '/api/projects/:id/trades/:tid', async ({ user, params, body }) => { manage(user); await pj.setTradeAmount(uuid(params.id), uuid(params.tid), body); return { ok: true }; });
route('DELETE', '/api/projects/:id/trades/:tid', async ({ user, params }) => { manage(user); await pj.removeTrade(uuid(params.id), uuid(params.tid)); return { ok: true }; });
// Change orders from a document (read into a draft first; nothing is added to the trades until it is confirmed).
route('POST', '/api/projects/:id/change-orders/read', async ({ req, user, params }) => { manage(user); return cod.readChangeOrder(user, uuid(params.id), await readRaw(req), fname(req)); }, { raw: true });
route('POST', '/api/projects/:id/change-orders/read-sharepoint', async ({ user, params, body }) => { manage(user); return cod.readChangeOrderFromSharePoint(user, uuid(params.id), body.itemId); });
route('POST', '/api/projects/:id/change-orders/from-document', async ({ user, params, body }) => { manage(user); return pj.addChangeOrdersFromDocument(uuid(params.id), body); });
route('DELETE', '/api/projects/:id/change-orders/draft/:docId', async ({ user, params }) => { manage(user); await cod.discardDraftFile(uuid(params.id), uuid(params.docId)); return { ok: true }; });
route('POST', '/api/projects/:id/change-orders/:cid/file', async ({ req, user, params }) => { manage(user); return cod.setChangeOrderFile(user, uuid(params.id), uuid(params.cid), await readRaw(req), fname(req)); }, { raw: true });
route('DELETE', '/api/projects/:id/change-orders/:cid/file', async ({ user, params }) => { manage(user); await cod.removeChangeOrderFile(uuid(params.id), uuid(params.cid)); return { ok: true }; });
// Extra work tickets on a project (Change Orders tab). The same people who add change orders: the office, and a project manager on the project.
const onProject = async (user, params) => { await auth.requireProject(user, uuid(params.id)); if (user.role === 'Employee') throw new HttpError(403, 'Your role does not permit this.'); return { projectId: params.id }; };
route('GET', '/api/projects/:id/extra-work', async ({ user, params }) => xw.list(await onProject(user, params)));
route('POST', '/api/projects/:id/extra-work', async ({ user, params, body }) => xw.create(await onProject(user, params), body, user));
route('GET', '/api/projects/:id/extra-work/:tid', async ({ user, params }) => { const s = await onProject(user, params), ticket = await xw.get(s, uuid(params.tid)); return ticket.canMakeChangeOrder ? { ...ticket, changeOrderDraft: await xw.prefill(s.projectId, ticket.id) } : ticket; });
route('PUT', '/api/projects/:id/extra-work/:tid', async ({ user, params, body }) => xw.update(await onProject(user, params), uuid(params.tid), body));
route('DELETE', '/api/projects/:id/extra-work/:tid', async ({ user, params }) => xw.remove(await onProject(user, params), uuid(params.tid)));
route('POST', '/api/projects/:id/extra-work/:tid/photos', async ({ req, user, params }) => { const s = await onProject(user, params); return xw.addPhoto(s, uuid(params.tid), fname(req), await readRaw(req, ms.PHOTO_MAX_BYTES + 1024 * 1024)); }, { raw: true });
route('GET', '/api/projects/:id/extra-work/:tid/photos/:pid', async ({ res, user, params }) => sendFile(res, await xw.photoFile(await onProject(user, params), uuid(params.tid), uuid(params.pid))));
route('DELETE', '/api/projects/:id/extra-work/:tid/photos/:pid', async ({ user, params }) => xw.removePhoto(await onProject(user, params), uuid(params.tid), uuid(params.pid)));
route('POST', '/api/projects/:id/extra-work/:tid/sign', async ({ user, params, body }) => xw.sign(await onProject(user, params), uuid(params.tid), body));
route('POST', '/api/projects/:id/extra-work/:tid/not-signed', async ({ user, params, body }) => xw.notSigned(await onProject(user, params), uuid(params.tid), body));
route('POST', '/api/projects/:id/extra-work/:tid/void', async ({ user, params, body }) => { const s = await onProject(user, params); return xw.voidTicket(user, s.projectId, uuid(params.tid), body); });
route('GET', '/api/projects/:id/extra-work/:tid/signature', async ({ res, user, params }) => { const s = await onProject(user, params), f = await xw.signatureFile(s.projectId, uuid(params.tid)); res.writeHead(200, fileHead(f)); res.end(f.bytes); return 'sent'; });
route('GET', '/api/projects/:id/extra-work/:tid/pdf', async ({ res, user, params }) => { const s = await onProject(user, params), f = await xw.pdf(s.projectId, uuid(params.tid)); res.writeHead(200, fileHead(f)); res.end(f.bytes); return 'sent'; });
route('POST', '/api/projects/:id/extra-work/:tid/change-order', async ({ user, params, body }) => { const s = await onProject(user, params); return xw.createChangeOrder(user, s.projectId, uuid(params.tid), body); });
// Added Hours on a change order changes a trade's labor budget, so only the roles that edit a project's trades may send it.
const coHours = (user, body) => { if (body?.addedHours !== undefined && !auth.MANAGE.includes(user.role)) throw new HttpError(403, 'Only the office sets Added Hours on a change order. Save the change order without it.'); };
// after a change order is saved the trade's budget may be higher: alerts already raised are armed again right away (lb.rearm)
route('POST', '/api/projects/:id/change-orders', async ({ user, params, body }) => { await auth.requireProject(user, uuid(params.id)); coHours(user, body); const r = await pj.addChangeOrder(params.id, body); await lb.rearm(params.id); return r; });
route('PUT', '/api/projects/:id/change-orders/:cid', async ({ user, params, body }) => { await auth.requireProject(user, uuid(params.id)); coHours(user, body); await pj.updateChangeOrder(params.id, uuid(params.cid), body); await lb.rearm(params.id); return { ok: true }; });
route('DELETE', '/api/projects/:id/change-orders/:cid', async ({ user, params }) => { await auth.requireProject(user, uuid(params.id)); await pj.deleteChangeOrder(params.id, uuid(params.cid)); return { ok: true }; });
// Proposals and change order proposals written on a live project (the official proposal document; Mark Approved adds the change orders).
route('GET', '/api/projects/:id/proposals', async ({ user, params }) => { await auth.requireProject(user, uuid(params.id)); return ppr.listProposals(params.id); });
route('POST', '/api/projects/:id/proposals/preview', async ({ res, user, params, body }) => { manage(user); const f = await ppr.previewPdf(uuid(params.id), body); res.writeHead(200, fileHead({ mime: 'application/pdf', name: f.name })); res.end(f.bytes); return 'sent'; });
route('POST', '/api/projects/:id/proposals', async ({ user, params, body }) => { manage(user); return ppr.createProposal(user, uuid(params.id), body); });
route('PUT', '/api/projects/:id/proposals/:pid', async ({ user, params, body }) => { manage(user); return ppr.reviseProposal(user, uuid(params.id), uuid(params.pid), body); });
route('POST', '/api/projects/:id/proposals/:pid/status', async ({ user, params, body }) => { manage(user); return ppr.setStatus(uuid(params.id), uuid(params.pid), body.status); });
route('POST', '/api/projects/:id/proposals/:pid/approve', async ({ user, params, body }) => { manage(user); return ppr.approveProposal(user, uuid(params.id), uuid(params.pid), body); });

// Progress billing and costs. Reads: Admin/Sub-Admin/Office or an assigned PM. Writes: Admin/Sub-Admin/Office only.
const view = async (user, params) => { await auth.requireProject(user, uuid(params.id)); return params.id; };
const write = (user, params) => { manage(user); return uuid(params.id); };
route('GET', '/api/projects/:id/billing', async ({ user, params }) => bl.getBilling(await view(user, params)));
// billing notes: anyone who can see the billing adds them; the writer or an admin changes or removes one
route('GET', '/api/projects/:id/billing-notes', async ({ user, params }) => bl.billingNotes(uuid(await view(user, params)), user));
route('POST', '/api/projects/:id/billing-notes', async ({ user, params, body }) => bl.addBillingNote(uuid(await view(user, params)), user, body));
route('PUT', '/api/projects/:id/billing-notes/:nid', async ({ user, params, body }) => bl.updateBillingNote(uuid(await view(user, params)), user, uuid(params.nid), body));
route('DELETE', '/api/projects/:id/billing-notes/:nid', async ({ user, params }) => bl.deleteBillingNote(uuid(await view(user, params)), user, uuid(params.nid)));
route('POST', '/api/projects/:id/invoices', async ({ user, params, body }) => bl.addInvoice(write(user, params), body));
route('GET', '/api/projects/:id/retainage-check', async ({ user, params }) => { const c = await bl.retainageCheck(write(user, params)); return { pct: c.pct, rows: c.rows, unclear: c.unclear, totals: c.totals }; });
route('POST', '/api/projects/:id/retainage-apply', async ({ user, params }) => bl.retainageApply(write(user, params)));
route('PUT', '/api/projects/:id/invoices/:iid', async ({ user, params, body }) => { await bl.updateInvoice(write(user, params), uuid(params.iid), body); return { ok: true }; });
route('DELETE', '/api/projects/:id/invoices/:iid', async ({ user, params }) => { await bl.deleteInvoice(write(user, params), uuid(params.iid)); return { ok: true }; });
// Pay applications: the schedule of values and the numbered applications for payment. Read by whoever reads the billing; made, saved,
// submitted and deleted by the people who add invoices here (the office). Only the owner reopens a submitted one.
route('GET', '/api/projects/:id/pay-apps', async ({ user, params }) => pa.overview(await view(user, params), user));
route('PUT', '/api/projects/:id/pay-apps/schedule', async ({ user, params, body }) => pa.saveSchedule(write(user, params), body));
route('POST', '/api/projects/:id/pay-apps', async ({ user, params, body }) => pa.create(write(user, params), user, body));
route('GET', '/api/projects/:id/pay-apps/:aid', async ({ user, params }) => pa.getApplication(await view(user, params), uuid(params.aid)));
route('PUT', '/api/projects/:id/pay-apps/:aid', async ({ user, params, body }) => pa.save(write(user, params), uuid(params.aid), body));
route('DELETE', '/api/projects/:id/pay-apps/:aid', async ({ user, params }) => pa.remove(write(user, params), uuid(params.aid)));
route('POST', '/api/projects/:id/pay-apps/:aid/submit', async ({ user, params, body }) => pa.submit(write(user, params), uuid(params.aid), user, body));
route('POST', '/api/projects/:id/pay-apps/:aid/reopen', async ({ user, params, body }) => { ownerOr(user, 'Only the owner reopens a submitted pay application. Correct it with the next pay application, or ask the owner.'); return pa.reopen(await view(user, params), uuid(params.aid), body); });
route('GET', '/api/projects/:id/pay-apps/:aid/pdf', async ({ res, user, params }) => { const f = await pa.pdf(await view(user, params), uuid(params.aid)); res.writeHead(200, fileHead(f)); res.end(f.bytes); return 'sent'; });
// The company name printed on forms (From on a pay application). The office reads it; the owner sets it.
route('GET', '/api/settings/company', async ({ user }) => { manage(user); return pa.company(); });
route('PUT', '/api/settings/company', async ({ user, body }) => { auth.requireRole(user, auth.SUPER); return pa.saveCompany(body); });
// Lien waivers. Ours to the GC follow Progress Billing: read by whoever reads the project's billing, produced by the office. The
// subcontractors' follow Costs & Payables: the office files the signed waiver against a payment, marks it Not Required, or takes it
// off again, and prints the blank form to send. A missing waiver only warns; no route here stops a payment.
route('GET', '/api/projects/:id/lien-waivers', async ({ user, params }) => lw.listOurs(await view(user, params)));
route('POST', '/api/projects/:id/lien-waivers', async ({ user, params, body }) => lw.produce(write(user, params), user, body));
route('POST', '/api/projects/:id/sub-payments/:pid/waiver', async ({ req, user, params }) => lw.uploadSubWaiver(user, write(user, params), uuid(params.pid), await readRaw(req), fname(req)), { raw: true });
route('PUT', '/api/projects/:id/sub-payments/:pid/waiver', async ({ user, params, body }) => lw.markNotRequired(user, write(user, params), uuid(params.pid), body));
route('DELETE', '/api/projects/:id/sub-payments/:pid/waiver', async ({ user, params }) => lw.clearSubWaiver(write(user, params), uuid(params.pid)));
route('GET', '/api/projects/:id/commitments/:cid/waiver-form', async ({ req, res, user, params }) => { const f = await lw.subForm(write(user, params), uuid(params.cid), { kind: q1(req, 'kind'), amount: q1(req, 'amount'), throughDate: q1(req, 'through'), ownerName: new URL(req.url, 'http://x').searchParams.get('owner') ?? undefined }); res.writeHead(200, fileHead(f)); res.end(f.bytes); return 'sent'; });
route('POST', '/api/projects/:id/invoices/:iid/payments', async ({ user, params, body }) => { await bl.addClientPayment(write(user, params), uuid(params.iid), body); return { ok: true }; });
route('PUT', '/api/projects/:id/invoices/:iid/payments/:pid', async ({ user, params, body }) => bl.updateClientPayment(write(user, params), uuid(params.iid), uuid(params.pid), body));
route('DELETE', '/api/projects/:id/invoices/:iid/payments/:pid', async ({ user, params }) => { await bl.deleteClientPayment(write(user, params), uuid(params.iid), uuid(params.pid)); return { ok: true }; });
// Labor budget: hours against Budget Hours per trade. Hours only (no pay, no cost), so it reads like the Labor tab; typing a budget or a percent is for the roles that edit a project's trades.
route('GET', '/api/projects/:id/labor-budget', async ({ user, params }) => lb.overview(await view(user, params)));
// the writes also check the project is there (not deleted), so a save and its answer never disagree
route('PUT', '/api/projects/:id/labor-budget/:tid', async ({ user, params, body }) => { const id = write(user, params); await auth.requireProject(user, id); return lb.save(id, uuid(params.tid), user, body); });
// Quantities installed per trade (asked for when a project is closed) and the real hours per unit they make. Hours and quantities only,
// so they read like the Labor tab; typing a quantity is for the roles that edit a project; leaving a job out of the company average is the owner's.
route('GET', '/api/projects/:id/quantities', async ({ user, params }) => pr.projectQuantities(await view(user, params)));
route('PUT', '/api/projects/:id/quantities', async ({ user, params, body }) => { const id = write(user, params); await auth.requireProject(user, id); return pr.saveQuantities(id, user, body); });
route('PUT', '/api/projects/:id/quantities/:tid/leave-out', async ({ user, params, body }) => { ownerOr(user, 'Only the owner leaves a job out of the company average, or puts it back.'); const id = uuid(params.id); await auth.requireProject(user, id); return pr.leaveOut(id, uuid(params.tid), user, body); });
route('GET', '/api/projects/:id/costs', async ({ user, params }) => lw.withWaivers(await bl.getCosts(await view(user, params), { rates: auth.SUPER.includes(user.role) })));   // each payment with its lien waiver, each subcontractor with the reminder about their last payment
route('POST', '/api/projects/:id/commitments', async ({ user, params, body }) => bl.addCommitment(write(user, params), body));
route('PUT', '/api/projects/:id/commitments/:cid', async ({ user, params, body }) => { await bl.updateCommitment(write(user, params), uuid(params.cid), body); return { ok: true }; });
route('DELETE', '/api/projects/:id/commitments/:cid', async ({ user, params }) => { await bl.deleteCommitment(write(user, params), uuid(params.cid), { approver: auth.APPROVERS.includes(user.role) }); return { ok: true }; });
route('POST', '/api/projects/:id/commitments/:cid/bills', async ({ user, params, body }) => bl.addSubBill(write(user, params), uuid(params.cid), body));
route('PUT', '/api/projects/:id/commitments/:cid/bills/:bid', async ({ user, params, body }) => bl.updateSubBill(write(user, params), uuid(params.cid), uuid(params.bid), body));
route('DELETE', '/api/projects/:id/commitments/:cid/bills/:bid', async ({ user, params }) => { await bl.deleteSubBill(write(user, params), uuid(params.cid), uuid(params.bid), { approver: auth.APPROVERS.includes(user.role) }); return { ok: true }; });
route('POST', '/api/projects/:id/sub-bills/:bid/payments', async ({ user, params, body }) => { ownerOr(user, OWNER_PAYS); await bl.addSubPayment(write(user, params), uuid(params.bid), body, { allowUnverified: user.role === 'Super Admin' && body?.confirmUnverified === true }); return { ok: true }; });
route('POST', '/api/projects/:id/commitments/:cid/pay-without-invoice', async ({ user, params, body }) => { ownerOr(user, OWNER_PAYS); return bl.addPaymentWithoutInvoice(write(user, params), uuid(params.cid), body, { allowUnverified: user.role === 'Super Admin' && body?.confirmUnverified === true }); });
route('POST', '/api/projects/:id/commitments/:cid/request-without-invoice', async ({ user, params, body }) => ap.requestPaymentWithoutInvoice(user, write(user, params), uuid(params.cid), body));
route('POST', '/api/projects/:id/sub-bills/:bid/payment-requests', async ({ user, params, body }) => ap.requestPayment(user, write(user, params), uuid(params.bid), body));
route('PUT', '/api/projects/:id/sub-payments/:pid', async ({ user, params, body }) => { auth.requireRole(user, auth.APPROVERS); return bl.updateSubPayment(write(user, params), uuid(params.pid), body, { owner: auth.SUPER.includes(user.role) }); });   // a Sub Admin corrects the date; only the owner changes the amount
route('DELETE', '/api/projects/:id/sub-payments/:pid', async ({ user, params }) => { auth.requireRole(user, auth.APPROVERS); await bl.deleteSubPayment(write(user, params), uuid(params.pid)); return { ok: true }; });
route('POST', '/api/supplier-invoices', async ({ user, body }) => { manage(user); const r = await bl.addSupplierInvoice(body); await va.creditAfter({ invoiceId: r.id }); return r; });
route('GET', '/api/supplier-invoices/:id', async ({ user, params }) => { manage(user); return rc.getSupplierInvoice(uuid(params.id)); });
// after a bill is changed or deleted, any payment credit on the vendor's account is applied to its open bills again
route('PUT', '/api/supplier-invoices/:id', async ({ user, params, body }) => { manage(user); const [old] = await q('SELECT supplier_id FROM supplier_invoices WHERE id=$1', [uuid(params.id)]); const r = await rc.updateSupplierInvoice(params.id, body); await va.creditAfter({ invoiceId: params.id, supplierId: old?.supplier_id }); return r; });
route('DELETE', '/api/supplier-invoices/:id', async ({ user, params }) => { manage(user); const [s] = await q('SELECT supplier_id FROM supplier_invoices WHERE id=$1', [uuid(params.id)]); await bl.deleteSupplierInvoice(params.id); await va.creditAfter({ supplierId: s?.supplier_id }); return { ok: true }; });
// tracking numbers on purchases: delivery alerts to the project (the office, or a project manager on the job)
const shipper = (u) => { auth.requireRole(u, [...auth.MANAGE, 'Project Manager']); return u; };
route('GET', '/api/projects/:id/shipments', async ({ user, params }) => track.projectShipments(uuid(await view(user, params))));
route('GET', '/api/supplier-invoices/:id/shipments', async ({ user, params }) => track.invoiceShipments(shipper(user), uuid(params.id)));
route('POST', '/api/shipments', async ({ user, body }) => track.addShipments(shipper(user), { ...body, supplierInvoiceId: body.supplierInvoiceId ? uuid(body.supplierInvoiceId) : null, projectId: body.projectId ? uuid(body.projectId) : null }));
route('POST', '/api/shipments/:id/check', async ({ user, params }) => track.checkOne(shipper(user), uuid(params.id)));
route('PUT', '/api/shipments/:id', async ({ user, params, body }) => track.updateShipment(shipper(user), uuid(params.id), body));
route('DELETE', '/api/shipments/:id', async ({ user, params }) => track.removeShipment(shipper(user), uuid(params.id)));
route('POST', '/api/supplier-invoices/:id/payments', async ({ user, params, body }) => { manage(user); await bl.addSupplierPayment(uuid(params.id), body); return { ok: true }; });

// Time clock. Employees sign in with a PIN (separate from office logins); the office sees and corrects entries.
const emp = (u) => { if (!u || u.role !== 'Employee') throw new HttpError(401, 'Sign in with your PIN.'); return u.employeeId; };
route('GET', '/api/clock/roster', async () => tc.roster());
// A starter PIN gives no sign-in and no cookie: the page shows Choose Your PIN and calls again with newPin. The message is for a page left open from before, which only shows the text.
route('POST', '/api/clock/login', async ({ body, res }) => { const r = await tc.clockLogin(body.employeeId, body.pin, body.newPin); if (r.choosePin) { send(res, 409, { error: 'Close the Time Clock and open it again to choose your own PIN.', choosePin: true }); return 'sent'; } send(res, 200, { employee: r.employee }, { 'set-cookie': auth.sessionCookie(r.token, SECURE) }); return 'sent'; });
// The same clock, from inside the platform, for a login that is linked to an employee (Admin → Company → Users & access).
const myClock = (u) => { if (!u?.id) throw new HttpError(401, 'Sign in required.'); if (!u.linkedEmployeeId) throw new HttpError(403, 'Your login is not linked to a time clock employee. Ask the owner to link it.'); return u.linkedEmployeeId; };
route('GET', '/api/me/clock/home', async ({ user }) => tc.clockHome(myClock(user)));
route('POST', '/api/me/clock/in', async ({ user, body }) => tc.clockIn(myClock(user), body));
route('POST', '/api/me/clock/out', async ({ user, body }) => tc.clockOut(myClock(user), body));
route('POST', '/api/me/clock/manual', async ({ user, body }) => tc.manualEntry(myClock(user), body));
route('PUT', '/api/me/clock/entries/:id', async ({ user, params, body }) => { await tc.employeeEdit(myClock(user), uuid(params.id), body); return { ok: true }; });
route('POST', '/api/me/clock/entries/:id/request', async ({ user, params, body }) => tc.requestChange(myClock(user), uuid(params.id), body));
route('GET', '/api/clock/home', async ({ user }) => tc.clockHome(emp(user)));
route('POST', '/api/clock/in', async ({ user, body }) => tc.clockIn(emp(user), body));
route('POST', '/api/clock/out', async ({ user, body }) => tc.clockOut(emp(user), body));
route('POST', '/api/clock/manual', async ({ user, body }) => tc.manualEntry(emp(user), body));
route('PUT', '/api/clock/entries/:id', async ({ user, params, body }) => { await tc.employeeEdit(emp(user), uuid(params.id), body); return { ok: true }; });
route('POST', '/api/clock/entries/:id/request', async ({ user, params, body }) => tc.requestChange(emp(user), uuid(params.id), body));
// Extra work tickets on the Time Clock (PIN sign-in). Every one of these checks that the signed-in employee is a supervisor, and reaches only
// tickets that supervisor wrote. No answer carries a price. The office's side is under /api/projects/:id/extra-work.
const sup = (u) => ({ employeeId: emp(u) });
route('GET', '/api/clock/tickets', async ({ user }) => { const s = sup(user); await xw.supervisor(s.employeeId); return xw.list(s); });
route('POST', '/api/clock/tickets', async ({ user, body }) => xw.create(sup(user), body));
route('GET', '/api/clock/tickets/:id', async ({ user, params }) => { const s = sup(user); await xw.supervisor(s.employeeId); return xw.get(s, uuid(params.id)); });
route('PUT', '/api/clock/tickets/:id', async ({ user, params, body }) => xw.update(sup(user), uuid(params.id), body));
route('DELETE', '/api/clock/tickets/:id', async ({ user, params }) => xw.remove(sup(user), uuid(params.id)));
route('POST', '/api/clock/tickets/:id/photos', async ({ req, user, params }) => { const s = sup(user); await xw.supervisor(s.employeeId); return xw.addPhoto(s, uuid(params.id), fname(req), await readRaw(req, ms.PHOTO_MAX_BYTES + 1024 * 1024)); }, { raw: true });
route('GET', '/api/clock/tickets/:id/photos/:pid', async ({ res, user, params }) => sendFile(res, await xw.photoFile(sup(user), uuid(params.id), uuid(params.pid))));
route('DELETE', '/api/clock/tickets/:id/photos/:pid', async ({ user, params }) => xw.removePhoto(sup(user), uuid(params.id), uuid(params.pid)));
route('POST', '/api/clock/tickets/:id/sign', async ({ user, params, body }) => xw.sign(sup(user), uuid(params.id), body));
route('POST', '/api/clock/tickets/:id/not-signed', async ({ user, params, body }) => xw.notSigned(sup(user), uuid(params.id), body));
route('GET', '/api/time/active', async ({ user }) => { auth.requireRole(user, [...auth.MANAGE, 'Project Manager']); return tc.activeNow(); });
route('GET', '/api/time/entries', async ({ req, user }) => { manage(user); const u = new URL(req.url, 'http://x').searchParams; return tc.listEntries({ from: u.get('from'), to: u.get('to'), employeeId: u.get('employeeId'), projectId: u.get('projectId') }); });
route('PUT', '/api/time/entries/:id', async ({ user, params, body }) => { manage(user); await tc.editEntry(uuid(params.id), body, user.id); return { ok: true }; });
route('DELETE', '/api/time/entries/:id', async ({ user, params }) => { manage(user); await tc.deleteEntry(uuid(params.id)); return { ok: true }; });
route('PUT', '/api/admin/employees/:id/pin', async ({ user, params, body }) => { manage(user); if (body.default) await tc.applyDefaultPin(uuid(params.id), { force: true }); else await tc.setPin(uuid(params.id), body.pin); return { ok: true }; });
// The office's weekly tally, adding or changing a day for anyone, requests to change older days, and the Excel-ready export.
route('GET', '/api/time/summary', async ({ req, user }) => { manage(user); const u = new URL(req.url, 'http://x').searchParams; return tc.summary({ start: u.get('start'), scope: u.get('scope') === 'all' ? 'all' : 'week', showPay: auth.SUPER.includes(user.role) }); });
route('POST', '/api/time/entries', async ({ user, body }) => { manage(user); return tc.manualEntry(uuid(body.employeeId || ''), body, { office: true, userId: user.id }); });
route('GET', '/api/time/corrections', async ({ req, user }) => { manage(user); return tc.listCorrections(new URL(req.url, 'http://x').searchParams.get('status') || 'Pending'); });
route('POST', '/api/time/corrections/:id/apply', async ({ user, params, body }) => { manage(user); await tc.decideCorrection(user.id, uuid(params.id), true, body.note); return { ok: true }; });
route('POST', '/api/time/corrections/:id/decline', async ({ user, params, body }) => { manage(user); await tc.decideCorrection(user.id, uuid(params.id), false, body.note); return { ok: true }; });
route('GET', '/api/time/export', async ({ req, res, user }) => { manage(user); const u = new URL(req.url, 'http://x').searchParams; const cfg = { source: 'time_lines', ...(u.get('from') || u.get('to') ? { dateRange: { col: 'date', from: u.get('from') || undefined, to: u.get('to') || undefined } } : {}), sort: { col: 'date', dir: 'asc' } }; const f = await rp.exportCsv(user, cfg); res.writeHead(200, { ...SEC, 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="${f.name}"`, 'cache-control': 'private, no-store' }); res.end(f.body); return 'sent'; });
route('GET', '/api/settings/timeclock', async ({ user }) => { manage(user); return tc.getSettings(); });
route('PUT', '/api/settings/timeclock', async ({ user, body }) => { auth.requireRole(user, auth.APPROVERS); return tc.saveSettings(body); });
route('POST', '/api/time/recalculate', async ({ user }) => { auth.requireRole(user, auth.APPROVERS); return tc.recalcAll(); });

// Compliance, approvals, notifications, notices to owner
route('GET', '/api/compliance/vendors', async ({ user }) => { manage(user); return cp.vendorCompliance(); });
route('GET', '/api/help', async ({ user }) => { if (!user?.id) throw new HttpError(401, 'Sign in required.'); return helpDocs(); });   // Admin, Help: how-to pages and release notes
// Compliance, Money Owed To Us: open invoices to GCs, chasing them, and Days To Pay By GC. The office sees the card, opens the reminder and
// logs a chase; pressing Send is for the owner and Sub Admins, the same people who send the queued email to subcontractors.
route('GET', '/api/compliance/receivables', async ({ user }) => { manage(user); return rcv.moneyOwed(user); });
route('POST', '/api/compliance/receivables/draft', async ({ user, body }) => { manage(user); return rcv.chaseDraft(user, body); });
route('POST', '/api/compliance/receivables/send', async ({ user, body }) => { auth.requireRole(user, auth.APPROVERS); return rcv.sendChase(user, body); });
route('POST', '/api/compliance/receivables/chases', async ({ user, body }) => { manage(user); return rcv.logChase(user, body); });
route('DELETE', '/api/compliance/receivables/chases/:id', async ({ user, params }) => { manage(user); return rcv.deleteChase(user, uuid(params.id)); });
route('GET', '/api/compliance/vendor-balances', async ({ user }) => { manage(user); return (await import('./vendorBalances.js')).vendorBalances(); });
// Vendor accounts: payments to a vendor as a whole (applied oldest bill first), statements uploaded and matched line by line
route('POST', '/api/vendors/:id/payments', async ({ user, params, body }) => { manage(user); return va.recordPayment(user, uuid(params.id), body); });
route('DELETE', '/api/vendor-payments/:id', async ({ user, params }) => { auth.requireRole(user, auth.APPROVERS); return va.deletePayment(uuid(params.id)); });
route('POST', '/api/vendors/:id/statements', async ({ req, user, params }) => { manage(user); return va.uploadStatement(user, uuid(params.id), await readRaw(req), fname(req), { statementDate: q1(req, 'statementDate'), closingBalance: q1(req, 'closingBalance') }); }, { raw: true });
route('GET', '/api/vendor-statements/:id', async ({ user, params }) => { manage(user); return va.getStatement(uuid(params.id)); });
route('PUT', '/api/vendor-statements/:id', async ({ user, params, body }) => { manage(user); return va.updateStatement(uuid(params.id), body); });
route('DELETE', '/api/vendor-statements/:id', async ({ user, params }) => { auth.requireRole(user, auth.APPROVERS); return va.deleteStatement(uuid(params.id)); });
route('POST', '/api/vendor-statements/:id/lines', async ({ user, params, body }) => { manage(user); return va.addLines(uuid(params.id), body.lines); });
route('POST', '/api/vendor-statements/:id/rematch', async ({ user, params }) => { manage(user); return va.rematch(uuid(params.id)); });
route('POST', '/api/vendor-statement-lines/:id', async ({ user, params, body }) => { manage(user); await va.resolveLine(user, uuid(params.id), body); return { ok: true }; });
route('POST', '/api/admin/subcontractors/:id/documents', async ({ user, params, body }) => { manage(user); return cp.setVendorDoc(uuid(params.id), body); });
route('POST', '/api/admin/subcontractors/:id/confirm-address', async ({ user, params, body }) => { manage(user); await cp.confirmAddress(uuid(params.id), user.id, body.confirm !== false); return { ok: true }; });
route('POST', '/api/admin/subcontractors/:id/verify', async ({ user, params, body }) => { auth.requireRole(user, auth.SUPER); await cp.setVerifyOverride(uuid(params.id), user.id, body.override !== false); return { ok: true }; });
route('POST', '/api/admin/employees/:id/confirm-address', async ({ user, params, body }) => { manage(user); await cp.confirmEmployeeAddress(uuid(params.id), user.id, body.confirm !== false); return { ok: true }; });
// 1099 readiness: who needs a 1099 for a year, what they were paid (crew pay for the Super Admin only), and whose address / W-9 is still missing or does not match.
route('GET', '/api/tax/1099', async ({ req, user }) => { manage(user); const y = new URL(req.url, 'http://x').searchParams.get('year'); return { year: y ? Number(y) : null, rows: await cp.taxSummary(y || null, { showCrewPay: auth.SUPER.includes(user.role) }) }; });
route('GET', '/api/tax/1099/export', async ({ req, res, user }) => { manage(user); const y = new URL(req.url, 'http://x').searchParams.get('year'); const f = await rp.exportCsv(user, { source: 'tax_1099', ...(y ? { filters: [{ col: 'year', op: 'eq', value: y }] } : {}), sort: { col: 'payee', dir: 'asc' } }); res.writeHead(200, { ...SEC, 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="${f.name}"`, 'cache-control': 'private, no-store' }); res.end(f.body); return 'sent'; });
route('POST', '/api/admin/subcontractors/:id/folder', async ({ user, params }) => { manage(user); return sv.ensureSubFolder(uuid(params.id)); });
route('DELETE', '/api/admin/subcontractors/:id/documents/:cat', async ({ user, params }) => { manage(user); await cp.clearVendorDoc(uuid(params.id), decodeURIComponent(params.cat)); return { ok: true }; });
route('POST', '/api/compliance/scan', async ({ user }) => { manage(user); const a = await cp.scan(), b = await cp.scanNtos(); return { ...a, ntos: b, ...(await cp.sendQueued()) }; });
route('GET', '/api/payment-requests', async ({ req, user }) => { manage(user); const u = new URL(req.url, 'http://x').searchParams; return lw.withPreviousWaiver(await ap.listRequests({ status: u.get('status'), projectId: u.get('projectId') })); });
route('POST', '/api/payment-requests/:id/approve', async ({ user, params, body }) => { ownerOr(user, ap.OWNER_DECIDES); await ap.approve(user, uuid(params.id), body); return { ok: true }; });
route('POST', '/api/payment-requests/:id/reject', async ({ user, params, body }) => { ownerOr(user, ap.OWNER_DECIDES); await ap.reject(user, uuid(params.id), body.reason); return { ok: true }; });
route('POST', '/api/payment-requests/:id/pay', async ({ user, params, body }) => { manage(user); await ap.pay(user, uuid(params.id), body); return { ok: true }; });
route('DELETE', '/api/payment-requests/:id', async ({ user, params }) => { manage(user); await ap.cancel(user, uuid(params.id)); return { ok: true }; });
route('GET', '/api/notifications', async ({ user }) => { if (!user?.id) throw new HttpError(401, 'Sign in required.'); return cp.listNotifications(user.id); });
route('POST', '/api/notifications/clear', async ({ user, body }) => { if (!user?.id) throw new HttpError(401, 'Sign in required.'); await cp.clearNotifications(user.id, body.all ? 'all' : (Array.isArray(body.ids) ? body.ids : []).map(uuid)); return { ok: true }; });
route('POST', '/api/projects/home/alerts/clear', async ({ user, body }) => { auth.requireRole(user, [...auth.MANAGE, 'Project Manager']); return ph.clearAlerts(user, body); });
route('POST', '/api/notifications/read', async ({ user, body }) => { if (!user?.id) throw new HttpError(401, 'Sign in required.'); await cp.markRead(user.id, body.all ? 'all' : (Array.isArray(body.ids) ? body.ids : []).map(uuid)); return { ok: true }; });
route('GET', '/api/outbox', async ({ user }) => { manage(user); return { connected: cp.emailConnected(), emails: await cp.listOutbox() }; });
route('POST', '/api/outbox/send', async ({ user }) => { auth.requireRole(user, auth.APPROVERS); return cp.sendQueued(); });
route('POST', '/api/outbox/:id/retry', async ({ user, params }) => { auth.requireRole(user, auth.APPROVERS); await cp.retryEmail(uuid(params.id)); return { ok: true }; });
route('GET', '/api/ntos', async ({ req, user }) => { auth.requireRole(user, [...auth.MANAGE, 'Project Manager']); return cp.listNtos(new URL(req.url, 'http://x').searchParams.get('year')); });
route('GET', '/api/projects/:id/nto', async ({ user, params }) => { await auth.requireProject(user, uuid(params.id)); return cp.getNto(params.id); });
route('PUT', '/api/projects/:id/nto', async ({ user, params, body }) => { manage(user); await cp.updateNto(uuid(params.id), body); return { ok: true }; });

// Health check for the host: confirms the app is up and can reach the database. Reveals nothing else.
route('GET', '/api/health', async () => { await q('SELECT 1'); return { ok: true }; });

// Dashboard widgets and saved layouts (per user)
route('GET', '/api/dashboard/widgets', async ({ user, req }) => { auth.requireRole(user, [...auth.MANAGE, 'Estimator', 'Project Manager']); return { ...(await db.widgetData(user, { period: q1(req, 'period') || 'month' })), all: db.WIDGETS, prefs: await db.getPrefs(user, 'dashboard') }; });
route('GET', '/api/prefs/:key', async ({ user, params }) => { if (!user?.id) throw new HttpError(401, 'Sign in required.'); return (await db.getPrefs(user, params.key)) ?? {}; });
route('PUT', '/api/prefs/:key', async ({ user, params, body }) => { if (!user?.id) throw new HttpError(401, 'Sign in required.'); return db.savePrefs(user, params.key, body); });

// Reports: any source, filtered / grouped / totaled, exported as CSV. Each source lists the roles allowed to see it.
const rpUser = (u) => { auth.requireRole(u, [...auth.MANAGE, 'Estimator', 'Project Manager']); return u; };
route('GET', '/api/reports/sources', async ({ user }) => ({ sources: rp.listSources(rpUser(user)), presets: rp.PRESETS.filter((p) => rp.listSources(user).some((s) => s.id === p.source)) }));
route('POST', '/api/reports/run', async ({ user, body }) => rp.run(rpUser(user), body));
route('POST', '/api/reports/export', async ({ user, body, res }) => { const f = await rp.exportCsv(rpUser(user), body); res.writeHead(200, { ...SEC, 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="${f.name}"`, 'cache-control': 'no-store' }); res.end(f.body); return 'sent'; });

// Estimating. Read: management and estimators. Write: Super Admin, Sub Admin, Estimator.
const estRead = (u) => { auth.requireRole(u, [...auth.MANAGE, 'Estimator']); return u; };
const estWrite = (u) => { auth.requireRole(u, es.EST_ROLES); return u; };
route('GET', '/api/estimating/options', async ({ user }) => { estRead(user); return es.options(); });
route('GET', '/api/gcs/known', async ({ user }) => { estRead(user); return es.knownGcs(); });
// Every address box in the app (projects, vendors, subcontractors, the estimating form) checks itself here. Any signed-in office user may.
route('POST', '/api/address/verify', async ({ user, body }) => {
  if (!user) throw new HttpError(401, 'Sign in required.'); if (user.role === 'Employee') throw new HttpError(403, 'Not allowed.');
  const kind = ['gc', 'project', 'other'].includes(body.kind) ? body.kind : 'project'; const label = { gc: 'GC address', project: 'Project address', other: 'Address' }[kind];
  return verifyAddress(body, { florida: kind === 'project', label });
});
route('GET', '/api/opportunities', async ({ req, user }) => { estRead(user); return es.list({ tab: q1(req, 'tab'), search: q1(req, 'q'), showAll: q1(req, 'all') === '1', filter: q1(req, 'filter'), scope: q1(req, 'scope'), userId: user.id, period: q1(req, 'period'), from: q1(req, 'from'), to: q1(req, 'to') }); });   // period, from, to: which dates the figures strip counts (see estfigures.js)
route('POST', '/api/opportunities', async ({ user, body }) => es.create(estWrite(user), body));
route('POST', '/api/opportunities/import', async ({ user, body }) => es.importLeads(estWrite(user), body));
route('GET', '/api/opportunities/missing-due', async ({ user }) => { estRead(user); const dd = await import('./duedates.js'); return { leads: await dd.missingDueDates() }; });
route('POST', '/api/opportunities/due-from-bookmark', async ({ user, body }) => { const dd = await import('./duedates.js'); return dd.dueFromBookmark(estWrite(user), { ...body, leadId: body.leadId ? uuid(body.leadId) : null }); });
route('POST', '/api/opportunities/:id/due', async ({ user, params, body }) => { const dd = await import('./duedates.js'); return dd.setDueDate(estWrite(user), uuid(params.id), body); });
route('POST', '/api/opportunities/:id/due-from-page', async ({ user, params, body }) => { const dd = await import('./duedates.js'); return dd.dueFromPaste(estWrite(user), uuid(params.id), body); });
route('GET', '/api/opportunities/bundles', async ({ user }) => { estRead(user); return { groups: await bn.findDuplicates() }; });
route('GET', '/api/opportunities/similar', async ({ req, user }) => { estRead(user); return { leads: await bn.similarFor({ name: q1(req, 'name'), city: q1(req, 'city'), address: q1(req, 'address'), gc: q1(req, 'gc') }) }; });
// E-signatures (DocuSign). The owner connects the account; office staff and a project's manager send that project's PDFs for signature.
const SIGN = [...auth.MANAGE, 'Project Manager'];
route('GET', '/api/docusign/status', async ({ user }) => { auth.requireRole(user, auth.SUPER); return esign.status(); });
route('GET', '/api/docusign/connect', async ({ user }) => { auth.requireRole(user, auth.SUPER); return { url: esign.connectUrl(user) }; });
route('GET', '/api/docusign/callback', async ({ req, res, user }) => {
  auth.requireRole(user, auth.SUPER); const p = new URL(req.url, 'http://x').searchParams;
  if (p.get('error')) throw bad('DocuSign did not allow the connection (' + p.get('error') + ').');
  await esign.finishConnect(p.get('code'), p.get('state'), user.id); res.writeHead(302, { location: '/#/admin/connections', 'cache-control': 'no-store' }); res.end(); return 'sent';
});
route('DELETE', '/api/docusign', async ({ user }) => { auth.requireRole(user, auth.SUPER); await esign.disconnect(); return { ok: true }; });
route('GET', '/api/projects/:id/esign', async ({ user, params }) => { await auth.requireProject(user, uuid(params.id)); return esign.listForProject(params.id); });
route('POST', '/api/documents/:id/esign', async ({ user, params, body }) => { auth.requireRole(user, SIGN); await auth.requireProject(user, await esign.documentProject(uuid(params.id))); return esign.send(user, params.id, body || {}); });
route('POST', '/api/esign/:id/refresh', async ({ user, params }) => { auth.requireRole(user, SIGN); await auth.requireProject(user, await esign.envelopeProject(uuid(params.id))); return esign.refresh(params.id); });
route('POST', '/api/esign/:id/cancel', async ({ user, params, body }) => { auth.requireRole(user, SIGN); await auth.requireProject(user, await esign.envelopeProject(uuid(params.id))); return esign.cancel(user, params.id, body || {}); });
// Text messages (Twilio): the owner sees the set-up and the log, changes which alerts run and when, and can send a test.
route('GET', '/api/sms/status', async ({ user }) => { auth.requireRole(user, auth.SUPER); return sms.status(); });
route('PUT', '/api/sms/settings', async ({ user, body }) => { auth.requireRole(user, auth.SUPER); return sms.saveSettings(body || {}); });
route('POST', '/api/sms/test', async ({ user, body }) => { auth.requireRole(user, auth.SUPER); return sms.sendTest(user, body || {}); });
// Bid due dates on a person's own calendar: a private link their calendar app subscribes to (the key in the link stands in for a sign-in).
route('GET', '/api/calendar/link', async ({ user }) => cal.linkFor(estRead(user)));
route('POST', '/api/calendar/link/reset', async ({ user }) => cal.resetLink(estRead(user)));
route('GET', '/api/calendar/bids.ics', async ({ req, res }) => {
  const p = new URL(req.url, 'http://x').searchParams, text = await cal.feed(p.get('key'), { mine: p.get('mine') === '1' });
  res.writeHead(200, { 'content-type': 'text/calendar; charset=utf-8', 'content-disposition': 'inline; filename="byother-bids.ics"', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' }); res.end(text); return 'sent';
});
route('POST', '/api/opportunities/find-several', async ({ user, body }) => { estWrite(user); return es.findSeveral(body || {}); });
route('POST', '/api/opportunities/:id/invitations/remove', async ({ user, params, body }) => bn.removeInvitation(estWrite(user), uuid(params.id), body || {}));
route('POST', '/api/opportunities/bundle', async ({ user, body }) => { const u = estWrite(user); if (!Array.isArray(body.otherIds)) throw bad('Choose the leads to join.'); return bn.mergeInto(u, uuid(body.primaryId), body.otherIds.map(uuid), { folderPerGc: body.folderPerGc === undefined ? undefined : !!body.folderPerGc }); });
// the same job found by a person: possible matches (asked after a submission), join two leads, or say they are not the same
// the GC's record on a lead: bids sent and won, win rate, average days to pay (read only)
route('GET', '/api/opportunities/:id/gc-record', async ({ user, params }) => { estRead(user); return gcRecord.forLead(uuid(params.id)); });
route('GET', '/api/opportunities/:id/possible-matches', async ({ user, params }) => { estRead(user); return { leads: await bn.possibleMatches(uuid(params.id)) }; });
route('POST', '/api/opportunities/:id/merge', async ({ user, params, body }) => bn.mergeLeads(estWrite(user), uuid(params.id), uuid(body.otherId)));
route('POST', '/api/opportunities/:id/not-same', async ({ user, params, body }) => bn.notSameJob(estWrite(user), uuid(params.id), uuid(body.otherId)));
route('POST', '/api/opportunities/:id/find-due', async ({ user, params }) => es.findDueDateNow(estWrite(user), uuid(params.id)));
route('POST', '/api/opportunities/:id/files/copy', async ({ user, params, body }) => es.copyProposalFile(estWrite(user), uuid(params.id), uuid(body.fileId)));
route('POST', '/api/opportunities/:id/unbundle', async ({ user, params }) => bn.unmerge(estWrite(user), uuid(params.id)));
route('GET', '/api/opportunities/:id', async ({ user, params }) => { estRead(user); const d = await es.get(uuid(params.id)); return d.projectId && auth.MANAGE.includes(user.role) ? { ...d, projectDocs: await es.projectDocsForLead(d.projectId) } : d; });
// The same lead files and job-folder listing, seen from the project (people on the project do not need Estimating access).
route('GET', '/api/projects/:id/lead-files', async ({ user, params }) => { await auth.requireProject(user, uuid(params.id)); return es.leadFilesForProject(params.id); });
route('GET', '/api/projects/:id/lead-files/:fid', async ({ res, user, params }) => {
  await auth.requireProject(user, uuid(params.id)); const d = await es.leadFileForProject(params.id, uuid(params.fid)); if (!fs.existsSync(d.file)) throw new HttpError(404, 'File is missing from storage.');
  res.writeHead(200, fileHead(d));
  fs.createReadStream(d.file).pipe(res); return 'sent';
});
route('GET', '/api/projects/:id/lead-folder-files', async ({ user, params }) => { await auth.requireProject(user, uuid(params.id)); const [o] = await q('SELECT id FROM opportunities WHERE project_id=$1', [params.id]); return o ? folders.folderFiles(o.id) : { enabled: false, plans: [], proposals: [] }; });
route('PUT', '/api/opportunities/:id', async ({ user, params, body }) => { await es.update(estWrite(user), uuid(params.id), body); return { ok: true }; });
route('GET', '/api/opportunities/:id/folder-files', async ({ user, params }) => { estRead(user); return folders.folderFiles(uuid(params.id)); });
// The lead and its library folder kept in step: the folder is made if it is missing, files held in the app are copied in as a backup, and
// what is in the library (a proposal saved there by hand) is read back.
route('GET', '/api/opportunities/:id/latest-pdfs', async ({ user, params }) => { estRead(user); return folders.latestProposalPdfs(uuid(params.id)); });   // the Submittal Tracker: the latest proposal PDF, one per GC for a bundled job
route('GET', '/api/opportunities/:id/proposal-files', async ({ user, params }) => { estRead(user); return folders.proposalView(uuid(params.id)); });
route('POST', '/api/opportunities/:id/sync', async ({ user, params, body }) => { estWrite(user); const id = uuid(params.id), sync = await folders.syncOpportunity(id, { force: !!body?.force }); return { sync, ...(await folders.proposalView(id)) }; });
route('GET', '/api/projects/:id/lead-proposals', async ({ user, params }) => { await auth.requireProject(user, uuid(params.id)); const [o] = await q('SELECT id FROM opportunities WHERE project_id=$1', [params.id]); return o ? folders.proposalView(o.id) : { enabled: false, linked: false, total: 0, latestPdf: null, latestWord: null, earlier: [], plans: [] }; });
route('POST', '/api/opportunities/:id/folder', async ({ user, params }) => { estWrite(user); return folders.ensureOpportunityFolder(uuid(params.id)); });
route('POST', '/api/projects/:id/folder', async ({ user, params }) => { manage(user); return folders.ensureProjectFolder(uuid(params.id)); });
// Open The Project Folder: sends the browser to where the folder is now in SharePoint (folders.projectFolderLink), or shows why it cannot.
const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
async function openFolder(res, back, find) {
  try {
    const url = await find(); if (!/^https:\/\//i.test(url || '')) throw new HttpError(404, 'This folder has no SharePoint address yet.');
    res.writeHead(302, { location: url, 'cache-control': 'no-store' }); res.end();
  } catch (e) {
    if (!(e instanceof HttpError)) console.error('open folder', e);
    const msg = e instanceof HttpError ? e.message : 'SharePoint could not be reached. Try again shortly.';
    res.writeHead(e instanceof HttpError ? e.status : 502, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
    res.end(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Project Folder</title></head><body style="font-family:system-ui,sans-serif;max-width:36rem;margin:3rem auto;padding:0 16px;line-height:1.5"><h1 style="font-size:1.3rem">The Folder Could Not Be Opened</h1><p>${esc(msg)}</p><p><a href="${esc(back)}">Back To The Platform</a></p></body></html>`);
  }
  return 'sent';
}
const mayRole = (u, roles, req) => !!u && roles.includes(u.role) && req.headers['sec-fetch-site'] !== 'cross-site';   // a link followed from another website only opens, never makes a folder
route('GET', '/api/projects/:id/bid-set', async ({ user, params }) => { const id = uuid(params.id); await auth.requireProject(user, id); return folders.projectBidSet(id); });   // Bid Set Plans and the submitted proposal
route('GET', '/api/projects/:id/folder/open', async ({ req, user, params, res }) => openFolder(res, `/#/projects/${encodeURIComponent(params.id)}`, async () => { const id = uuid(params.id); await auth.requireProject(user, id); return folders.projectFolderLink(id, { canMake: mayRole(user, auth.MANAGE, req) }); }));
route('GET', '/api/opportunities/:id/folder/open', async ({ req, user, params, res }) => openFolder(res, `/#/estimating`, async () => { estRead(user); return folders.opportunityFolderLink(uuid(params.id), q1(req, 'gc') || null, { canMake: mayRole(user, es.EST_ROLES, req) }); }));
route('GET', '/api/quickbooks/status', async ({ user }) => { auth.requireRole(user, auth.SUPER); return { ...(await qbo.status()), lastSync: await qbi.lastSync(), counts: await qbi.counts(), settings: await qbi.getSettings(), testData: await qbr.summary() }; });
// What the invoice-matching page needs to know, for anyone with that area (no keys, no connection controls).
route('GET', '/api/quickbooks/review', async ({ user }) => { manage(user); const st = await qbo.status(); return { configured: st.configured, connected: st.connected, company: st.company, environment: st.environment, connectedEnvironment: st.connectedEnvironment, lastSync: await qbi.lastSync(), counts: await qbi.counts(), settings: await qbi.getSettings() }; });
route('GET', '/api/quickbooks/invoices', async ({ req, user }) => { manage(user); return qbi.list(q1(req, 'status') || 'New', q1(req, 'search') || ''); });
route('GET', '/api/quickbooks/settings', async ({ user }) => { manage(user); return qbi.getSettings(); });
route('PUT', '/api/quickbooks/settings', async ({ user, body }) => { manage(user); return qbi.saveSettings(body); });
route('POST', '/api/quickbooks/invoices/ignore-unmatched', async ({ user }) => { manage(user); return qbi.ignoreUnmatched(); });
route('GET', '/api/projects/:id/qb-suggestions', async ({ user, params }) => { manage(user); return qbi.projectSuggestions(uuid(params.id)); });
route('POST', '/api/quickbooks/sync', async ({ user }) => { manage(user); return qbi.sync(); });
route('GET', '/api/quickbooks/invoices/:id/prepare', async ({ req, user, params }) => { manage(user); return qbi.guessTrades(uuid(params.id), uuid(q1(req, 'projectId') || '')); });
route('PUT', '/api/quickbooks/invoices/:id/project', async ({ user, params, body }) => { manage(user); await qbi.setProject(uuid(params.id), body.projectId ? uuid(body.projectId) : null); return { ok: true }; });
route('POST', '/api/quickbooks/invoices/:id/import', async ({ user, params, body }) => { manage(user); return qbi.importInvoice(uuid(params.id), body); });
route('POST', '/api/quickbooks/invoices/:id/reopen', async ({ user, params }) => { manage(user); return qbi.reopen(uuid(params.id)); });
route('POST', '/api/quickbooks/invoices/:id/ignore', async ({ user, params }) => { manage(user); await qbi.ignore(uuid(params.id), true); return { ok: true }; });
route('POST', '/api/quickbooks/invoices/:id/restore', async ({ user, params }) => { manage(user); await qbi.ignore(uuid(params.id), false); return { ok: true }; });
// QuickBooks costs (bills, checks, expenses, card charges): reviewed, then imported as vendor invoices; non-project vendors can be hidden.
route('GET', '/api/quickbooks/costs', async ({ req, user }) => { manage(user); return qbc.list(q1(req, 'status') || 'New', q1(req, 'search') || ''); });
route('GET', '/api/quickbooks/costs/status', async ({ user }) => { manage(user); return { lastSync: await qbc.lastSync(), counts: await qbc.counts() }; });
route('POST', '/api/quickbooks/costs/sync', async ({ user }) => { manage(user); return qbc.sync(); });
route('GET', '/api/quickbooks/costs/hidden', async ({ req, user }) => { manage(user); return qbc.hiddenList(q1(req, 'search') || ''); });
route('DELETE', '/api/quickbooks/costs/rules/:id', async ({ user, params }) => { manage(user); return qbc.removeRule(uuid(params.id)); });
route('GET', '/api/quickbooks/costs/:id/prepare', async ({ req, user, params }) => { manage(user); const p = q1(req, 'projectId'); return qbc.prepare(uuid(params.id), p ? uuid(p) : null); });
route('POST', '/api/quickbooks/costs/:id/import', async ({ user, params, body }) => { manage(user); return qbc.importCost(user, uuid(params.id), body); });
route('POST', '/api/quickbooks/costs/:id/same-cost', async ({ user, params }) => { manage(user); return qbc.decideDuplicate(user, uuid(params.id), true); });        // a held Possible Duplicate: keep the cost already entered
route('POST', '/api/quickbooks/costs/:id/different-cost', async ({ user, params }) => { manage(user); return qbc.decideDuplicate(user, uuid(params.id), false); });   // or let it be imported as its own cost
route('POST', '/api/quickbooks/costs/:id/hide', async ({ user, params, body }) => { manage(user); return qbc.hide(uuid(params.id), { learn: !!body.learn }); });
route('POST', '/api/quickbooks/costs/:id/unhide', async ({ user, params }) => { manage(user); await qbc.unhide(uuid(params.id)); return { ok: true }; });
route('POST', '/api/quickbooks/costs/:id/ignore', async ({ user, params }) => { manage(user); await qbc.ignore(uuid(params.id), true); return { ok: true }; });
route('POST', '/api/quickbooks/costs/:id/restore', async ({ user, params }) => { manage(user); await qbc.ignore(uuid(params.id), false); return { ok: true }; });
route('GET', '/api/quickbooks/connect', async ({ user }) => { auth.requireRole(user, auth.SUPER); return { url: qbo.connectUrl(user) }; });
route('GET', '/api/quickbooks/callback', async ({ req, res, user }) => {
  auth.requireRole(user, auth.SUPER); const p = new URL(req.url, 'http://x').searchParams;
  if (p.get('error')) throw bad('Intuit did not allow the connection (' + p.get('error') + ').');
  await qbo.finishConnect(p.get('code'), p.get('state'), p.get('realmId'), user.id); qbi.sync().catch((e) => console.error('QuickBooks first sync', e.message)); res.writeHead(302, { location: '/#/admin/connections', 'cache-control': 'no-store' }); res.end(); return 'sent';
});
route('POST', '/api/quickbooks/clear-test-data', async ({ user, body }) => { auth.requireRole(user, auth.SUPER); return qbr.clearTestData(user, body); });
route('POST', '/api/quickbooks/clear-leftover', async ({ user, body }) => { auth.requireRole(user, auth.SUPER); return qbr.clearLeftover(user, body); });
route('DELETE', '/api/quickbooks', async ({ user }) => { auth.requireRole(user, auth.SUPER); await qbo.disconnect(); return { ok: true }; });
route('GET', '/api/sharepoint/status', async ({ req, user }) => { auth.requireRole(user, [...auth.MANAGE, 'Estimator']); return q1(req, 'test') === '1' && auth.SUPER.includes(user.role) ? sharepoint.status() : { configured: sharepoint.configured() }; });
route('POST', '/api/opportunities/:id/status', async ({ user, params, body }) => es.transition(estWrite(user), uuid(params.id), body));
route('POST', '/api/opportunities/:id/notes', async ({ user, params, body }) => { await es.addUserNote(estWrite(user), uuid(params.id), body.body); return { ok: true }; });
route('POST', '/api/opportunities/:id/plans', async ({ req, user, params }) => es.uploadPlans(estWrite(user), uuid(params.id), req, fname(req), { revision: q1(req, 'revision') === '1' }), { raw: true });
route('POST', '/api/opportunities/:id/files', async ({ req, user, params }) => es.uploadFile(estWrite(user), uuid(params.id), await readRaw(req), fname(req), q1(req, 'kind') || 'Proposal', q1(req, 'gc') || null), { raw: true });
route('POST', '/api/opportunities/:id/proposals/remove', async ({ user, params, body }) => es.removeProposal(estWrite(user), uuid(params.id), body || {}));
route('DELETE', '/api/opportunities/:id/files/:fid', async ({ user, params }) => { await es.deleteFile(estWrite(user), uuid(params.id), uuid(params.fid)); return { ok: true }; });
route('GET', '/api/opportunity-files/:fid', async ({ res, user, params }) => {
  estRead(user); const d = await es.fileForDownload(uuid(params.fid)); if (!fs.existsSync(d.file)) throw new HttpError(404, 'File is missing from storage.');
  res.writeHead(200, fileHead(d));
  fs.createReadStream(d.file).pipe(res); return 'sent';
});
route('PUT', '/api/opportunities/:id/trade-prices', async ({ user, params, body }) => { await es.setTradePrices(estWrite(user), uuid(params.id), body.prices); return { ok: true }; });
// a submission is compared with the AI's last proposal for the lead right away; a problem there never stops the submission
route('POST', '/api/opportunities/:id/submissions', async ({ user, params, body }) => { const r = await es.addSubmission(estWrite(user), uuid(params.id), body); await avs.compareSubmission(r.id).catch((e) => console.error('AI vs submitted comparison failed', e.message)); return r; });
route('PUT', '/api/opportunities/:id/submissions/:sid', async ({ user, params, body }) => { await es.editSubmission(estWrite(user), uuid(params.id), uuid(params.sid), body); return { ok: true }; });
route('POST', '/api/opportunities/:id/submissions/:sid/void', async ({ user, params, body }) => { await es.voidSubmission(estWrite(user), uuid(params.id), uuid(params.sid), body.reason); return { ok: true }; });
// AI proposal vs submitted proposal: the lead's comparisons, and what the AI learned from all of them (added to its instructions)
route('GET', '/api/opportunities/:id/ai-vs-submitted', async ({ user, params }) => { estRead(user); return avs.forLead(uuid(params.id)); });
route('GET', '/api/estimating/ai-learning', async ({ user }) => { estRead(user); return avs.learnedNotes(); });
route('GET', '/api/followups', async ({ req, user }) => { estRead(user); return fu.list({ filter: q1(req, 'filter') }); });
route('GET', '/api/opportunities/:id/followup', async ({ user, params }) => { estRead(user); return fu.get(user, uuid(params.id)); });
route('POST', '/api/opportunities/:id/followup/log', async ({ user, params, body }) => fu.logActivity(estWrite(user), uuid(params.id), body));
route('POST', '/api/opportunities/:id/followup/classify', async ({ user, params, body }) => fu.classify(estWrite(user), uuid(params.id), body));
route('POST', '/api/opportunities/:id/followup/pause', async ({ user, params, body }) => { await fu.pause(estWrite(user), uuid(params.id), body); return { ok: true }; });
route('POST', '/api/opportunities/:id/followup/resume', async ({ user, params, body }) => { await fu.resume(estWrite(user), uuid(params.id), body); return { ok: true }; });
route('POST', '/api/projects/:id/contract', async ({ req, user, params }) => { manage(user); return ct.readContract(user, uuid(params.id), await readRaw(req), fname(req), q1(req, 'kind') || 'Contract'); }, { raw: true });
// A new project from a document, and the project's contract file (kept at creation; replace or remove it later).
route('POST', '/api/projects/draft', async ({ req, user }) => { manage(user); return pd.readDraft(user, await readRaw(req), fname(req)); }, { raw: true });
route('POST', '/api/projects/draft-sharepoint', async ({ user, body }) => { manage(user); return pd.readDraftFromSharePoint(user, body.itemId); });
route('GET', '/api/sharepoint/browse', async ({ req, user }) => { manage(user); if (!sharepoint.configured()) throw new HttpError(503, 'SharePoint is not connected yet.'); return pd.browse(q1(req, 'id') || 'root'); });
route('POST', '/api/projects/:id/contract-file', async ({ req, user, params }) => { manage(user); return pd.setContractFile(user, uuid(params.id), await readRaw(req), fname(req), q1(req, 'kind') || 'Contract'); }, { raw: true });
route('POST', '/api/projects/:id/contract-file-sharepoint', async ({ user, params, body }) => { manage(user); return pd.setContractFileFromSharePoint(user, uuid(params.id), body.itemId, body.kind); });
route('GET', '/api/projects/:id/contract-file', async ({ user, params }) => { await auth.requireProject(user, uuid(params.id)); return { file: await pd.contractFile(params.id) }; });
route('DELETE', '/api/projects/:id/contract-file', async ({ user, params }) => { manage(user); await pd.removeContractFile(uuid(params.id)); return { ok: true }; });
route('GET', '/api/projects/:id/contract', async ({ user, params }) => { await auth.requireProject(user, uuid(params.id)); return ct.getContract(params.id); });
route('PUT', '/api/contract-runs/:id', async ({ user, params, body }) => { manage(user); await ct.updateRun(uuid(params.id), body); return { ok: true }; });
route('POST', '/api/contract-runs/:id/lines', async ({ user, params, body }) => { manage(user); return ct.addLine(uuid(params.id), body); });
route('POST', '/api/contract-runs/:id/apply', async ({ user, params }) => { manage(user); return ct.applyRun(user, uuid(params.id)); });
route('DELETE', '/api/contract-runs/:id', async ({ user, params }) => { manage(user); await ct.discardRun(uuid(params.id)); return { ok: true }; });
route('PUT', '/api/contract-lines/:id', async ({ user, params, body }) => { manage(user); await ct.updateLine(uuid(params.id), body); return { ok: true }; });
route('DELETE', '/api/contract-lines/:id', async ({ user, params }) => { manage(user); await ct.deleteLine(uuid(params.id)); return { ok: true }; });
route('POST', '/api/projects/:id/invoice-schedule', async ({ user, params, body }) => { manage(user); return ct.addSchedule(uuid(params.id), body); });
route('PUT', '/api/invoice-schedule/:id', async ({ user, params, body }) => { manage(user); await ct.updateSchedule(uuid(params.id), body); return { ok: true }; });
route('DELETE', '/api/invoice-schedule/:id', async ({ user, params }) => { manage(user); await ct.deleteSchedule(uuid(params.id)); return { ok: true }; });
route('GET', '/api/projects/:id/origin', async ({ user, params }) => { await auth.requireProject(user, uuid(params.id)); return es.projectOrigin(params.id); });
route('POST', '/api/opportunities/:id/takeoff', async ({ req, user, params }) => tk.runTakeoff(estWrite(user), uuid(params.id), await readRaw(req), fname(req)), { raw: true });
route('GET', '/api/opportunities/:id/takeoff', async ({ user, params }) => { estRead(user); return tk.getTakeoff(uuid(params.id)); });
// Estimating with AI: the conversation on a lead. Sending a message returns at once; the answer is written in the background and read by asking again.
route('GET', '/api/opportunities/:id/estimate-chat', async ({ req, user, params }) => { const c = q1(req, 'chat'); return ec.getChat(estRead(user), uuid(params.id), c ? uuid(c) : null); });
route('POST', '/api/opportunities/:id/estimate-chat', async ({ user, params, body }) => ec.postMessage(estWrite(user), uuid(params.id), { text: body.text, chatId: body.chatId ? uuid(body.chatId) : null, newChat: !!body.newChat, attachments: Array.isArray(body.attachments) ? body.attachments.map(uuid) : [] }));
// files attached to the estimating chat (PlanSwift takeoffs, photos, documents, a proposal to check), previews, the final files, and the Needs Update list
route('POST', '/api/opportunities/:id/estimate-chat/attachments', async ({ req, user, params }) => ec.uploadAttachment(estWrite(user), uuid(params.id), q1(req, 'purpose'), fname(req), await readRaw(req, 30 * 1024 * 1024)), { raw: true });
route('PUT', '/api/opportunities/:id/estimate-chat/trades', async ({ user, params, body }) => ec.setChatTrades(estWrite(user), uuid(params.id), Array.isArray(body.tradeIds) ? body.tradeIds.map(uuid) : []));
// the Price Calculator (no AI): the lead's quantities and prices, a PlanSwift takeoff read into rows, and what each takeoff name fills in
route('GET', '/api/opportunities/:id/calc', async ({ user, params }) => { estRead(user); return calc.getCalc(uuid(params.id)); });
route('POST', '/api/opportunities/:id/calc', async ({ user, params, body }) => calc.saveCalc(estWrite(user), uuid(params.id), body.inputs || {}));
route('POST', '/api/opportunities/:id/calc/takeoff', async ({ req, user, params }) => { estWrite(user); return calc.readTakeoff(uuid(params.id), fname(req), await readRaw(req, 10 * 1024 * 1024)); }, { raw: true });
route('GET', '/api/opportunities/:id/past-jobs', async ({ user, params }) => { estRead(user); const p = await pastJobs.pageFor(uuid(params.id)); if (!p) throw new HttpError(404, 'Opportunity not found.'); return p; });
route('PUT', '/api/estimating/calc-matches', async ({ user, body }) => calc.saveMatch(estWrite(user), String(body.name || ''), String(body.trade || ''), String(body.input || '')));
route('DELETE', '/api/estimate-attachments/:id', async ({ user, params }) => ec.removeAttachment(estWrite(user), uuid(params.id)));
route('GET', '/api/estimate-attachments/:id', async ({ res, user, params }) => { estRead(user); const f = await ec.attachmentFile(uuid(params.id)); res.writeHead(200, fileHead(f)); fs.createReadStream(f.file).on('error', () => res.destroy()).pipe(res); return 'sent'; });
route('GET', '/api/estimate-drafts/:id/preview.pdf', async ({ res, user, params }) => { estRead(user); const f = await ec.draftPdf(uuid(params.id)); res.writeHead(200, fileHead({ mime: 'application/pdf', name: f.name })); res.end(f.bytes); return 'sent'; });
route('GET', '/api/estimate-drafts/:id/needs-update.pdf', async ({ res, user, params }) => { estRead(user); const f = await ec.draftNeedsUpdatePdf(uuid(params.id)); res.writeHead(200, fileHead({ mime: 'application/pdf', name: f.name })); res.end(f.bytes); return 'sent'; });
route('POST', '/api/estimate-drafts/:id/final', async ({ user, params }) => ec.finalFromDraft(estWrite(user), uuid(params.id)));
route('GET', '/api/estimating/needs-update', async ({ user }) => { estRead(user); return ec.needsUpdateList(); });
route('GET', '/api/estimating/needs-update/report.pdf', async ({ res, user }) => { estRead(user); const f = await ec.needsUpdateReport(); res.writeHead(200, fileHead({ mime: 'application/pdf', name: f.name })); res.end(f.bytes); return 'sent'; });
route('POST', '/api/estimating/needs-update/:id/done', async ({ user, params }) => { auth.requireRole(user, auth.SUPER); return ec.markUpdated(user, uuid(params.id)); });
route('GET', '/api/opportunity-files/:fid/prices', async ({ user, params }) => { estRead(user); return ec.proposalPrices(uuid(params.fid)); });
route('GET', '/api/estimating/instructions', async ({ user }) => { estRead(user); return ec.getInstructions(); });
route('PUT', '/api/estimating/instructions', async ({ user, body }) => { auth.requireRole(user, auth.SUPER); return ec.saveInstructions(user, body); });
// the official proposal template: anyone estimating can see which one is in use and download it; the owner can load a newer one
route('GET', '/api/estimating/proposal-template', async ({ user }) => { estRead(user); return ec.templateInfo(); });
route('GET', '/api/estimating/proposal-template/file', async ({ res, user }) => { estRead(user); const t = await ec.getTemplate(); res.writeHead(200, fileHead({ mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', name: t.name })); res.end(t.bytes); return 'sent'; });
route('POST', '/api/estimating/proposal-template', async ({ req, user }) => { auth.requireRole(user, auth.SUPER); return ec.saveTemplate(user, await readRaw(req), fname(req)); }, { raw: true });
route('DELETE', '/api/estimating/proposal-template', async ({ user }) => { auth.requireRole(user, auth.SUPER); return ec.resetTemplate(); });
// Admin, AI Estimating: the sheet version, the model and effort, the instructions and both templates in one place. The owner changes them.
route('GET', '/api/estimating/setup', async ({ user }) => { auth.requireRole(user, auth.APPROVERS); return ec.setupInfo(user); });
// Admin, AI Estimating: Production Rates From Finished Jobs. The same people who see that tab. Hours and quantities only.
// The Minimum Ticket / Trip Charge per trade (Admin, AI Estimating). Read by the people who see that tab; only the owner sets a price.
route('GET', '/api/settings/ticket-minimums', async ({ user }) => { auth.requireRole(user, auth.APPROVERS); return xw.ticketMinimums(); });
route('PUT', '/api/settings/ticket-minimums', async ({ user, body }) => { auth.requireRole(user, auth.SUPER); return xw.saveTicketMinimums(user, body); });
route('GET', '/api/estimating/production-rates', async ({ user }) => { auth.requireRole(user, auth.APPROVERS); return pr.ratesCard(); });
route('PUT', '/api/estimating/setup/sheet', async ({ user, body }) => { auth.requireRole(user, auth.SUPER); return ec.saveSheetChoice(user, body); });
route('PUT', '/api/estimating/setup/model', async ({ user, body }) => { auth.requireRole(user, auth.SUPER); await ai.saveEstimateSetup(user, body); return ec.setupInfo(user); });
// the change order template: used for the proposals and change orders written on a project (the built-in byOther change order template until the owner loads another)
route('GET', '/api/estimating/co-template', async ({ user }) => { auth.requireRole(user, auth.MANAGE); return ec.templateInfo('co'); });
route('GET', '/api/estimating/co-template/file', async ({ res, user }) => { auth.requireRole(user, auth.MANAGE); const t = await ec.getTemplate('co'); res.writeHead(200, fileHead({ mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', name: t.name })); res.end(t.bytes); return 'sent'; });
route('POST', '/api/estimating/co-template', async ({ req, user }) => { auth.requireRole(user, auth.SUPER); return ec.saveTemplate(user, await readRaw(req), fname(req), 'co'); }, { raw: true });
route('DELETE', '/api/estimating/co-template', async ({ user }) => { auth.requireRole(user, auth.SUPER); return ec.resetTemplate('co'); });
route('POST', '/api/estimating/instructions/file', async ({ req, user }) => { auth.requireRole(user, auth.SUPER); return ec.readInstructionFile(await readRaw(req), fname(req)); }, { raw: true });
route('POST', '/api/takeoff/:id/items', async ({ user, params, body }) => tk.addItem(uuid(params.id), (estWrite(user), body)));
route('PUT', '/api/takeoff/items/:id', async ({ user, params, body }) => { estWrite(user); await tk.updateItem(uuid(params.id), body); return { ok: true }; });
route('DELETE', '/api/takeoff/items/:id', async ({ user, params }) => { estWrite(user); await tk.deleteItem(uuid(params.id)); return { ok: true }; });
route('POST', '/api/takeoff/:id/verify', async ({ user, params }) => { estWrite(user); await tk.verifyRun(uuid(params.id)); return { ok: true }; });
route('POST', '/api/takeoff/:id/apply', async ({ user, params }) => tk.applyRun(estWrite(user), uuid(params.id)));
// Bid inbox feed: Gmail connection (owner only), refresh (estimators and up), settings and city tiers
route('GET', '/api/bids/status', async ({ user }) => { estRead(user); return bd.refreshStatus(); });
route('POST', '/api/bids/refresh', async ({ user, body }) => {
  estWrite(user); const days = [30, 60].includes(Number(body?.days)) ? Number(body.days) : 14;   // a longer look back, after the feed was off
  if (!(await bd.refreshStatus()).connected) throw new HttpError(409, 'Gmail is not connected yet. The owner connects it in Admin.');
  if (!ai.aiConnected()) throw new HttpError(503, 'AI reading is not connected yet, so emails cannot be read. Add the Anthropic API key on the server.');
  const r = await bd.runRefresh({ trigger: 'Manual', userId: user.id, days }); return { id: r.id };
});
route('PUT', '/api/bids/settings', async ({ user, body }) => { auth.requireRole(user, auth.APPROVERS); await bd.saveBidSettings(body); return { ok: true }; });
route('GET', '/api/gmail/connect', async ({ user }) => { estWrite(user); return { url: bd.connectUrl(user) }; });   // anyone estimating can reconnect the feed (to the same mailbox)
route('GET', '/api/gmail/callback', async ({ req, res, user }) => {
  estWrite(user); const p = new URL(req.url, 'http://x').searchParams;
  if (p.get('error')) throw bad('Google did not allow the connection (' + p.get('error') + ').');
  await bd.finishConnect(p.get('code'), p.get('state'), user.id); res.writeHead(302, { location: auth.SUPER.includes(user.role) ? '/#/admin/connections' : '/#/estimating/bids', 'cache-control': 'no-store' }); res.end(); return 'sent';
});
route('DELETE', '/api/gmail', async ({ user }) => { auth.requireRole(user, auth.SUPER); await bd.disconnect(); return { ok: true }; });
route('GET', '/api/regions', async ({ user }) => { estRead(user); return bd.listRegions(); });
route('PUT', '/api/regions', async ({ user, body }) => { auth.requireRole(user, auth.APPROVERS); await bd.saveRegion(body); return { ok: true }; });
route('DELETE', '/api/regions/:city', async ({ user, params }) => { auth.requireRole(user, auth.APPROVERS); await bd.deleteRegion(decodeURIComponent(params.city)); return { ok: true }; });
route('GET', '/api/estimating/insights', async ({ user }) => { estRead(user); return es.insights(); });
route('PUT', '/api/settings/estimating', async ({ user, body }) => { auth.requireRole(user, auth.APPROVERS); await es.saveSettings(body); return { ok: true }; });
route('GET', '/api/estimating/connection', async ({ user }) => { estRead(user); return { buildingConnected: { connected: !!(process.env.APS_CLIENT_ID && process.env.APS_CLIENT_SECRET), note: 'Live BuildingConnected sync needs an Autodesk Platform Services app (client ID and secret) and your approval. Until then, export your bid invitations as CSV and import them here.' } }; });

// Messaging and to-dos (office staff only; field clock users never reach these)
const staff = (u) => { auth.requireRole(u, ms.STAFF); return u; };
route('GET', '/api/team/directory', async ({ user }) => { staff(user); return ms.directory(); });
route('GET', '/api/search/records', async ({ req, user }) => { staff(user); return ms.searchRecords(q1(req, 'kind'), q1(req, 'q')); });
route('GET', '/api/threads', async ({ user }) => ms.listThreads(staff(user).id));
route('POST', '/api/threads', async ({ user, body }) => ms.createThread(staff(user), body));
route('GET', '/api/threads/:id', async ({ user, params }) => ms.getThread(staff(user), uuid(params.id)));
route('POST', '/api/threads/:id/messages', async ({ user, params, body }) => ms.reply(staff(user), uuid(params.id), body));
route('POST', '/api/threads/:id/members', async ({ user, params, body }) => { await ms.addMember(staff(user), uuid(params.id), body.userId); return { ok: true }; });
route('GET', '/api/messages/badge', async ({ user }) => ms.badge(staff(user)));
// photos on messages, to-dos and comments: uploaded first, attached when sent (see messaging.js)
route('POST', '/api/message-photos', async ({ req, user }) => ms.uploadPhoto(staff(user), fname(req), await readRaw(req, ms.PHOTO_MAX_BYTES + 1024 * 1024)), { raw: true });
route('GET', '/api/message-photos/:id', async ({ res, user, params }) => { const f = await ms.photoFile(staff(user), uuid(params.id)); await fs.promises.access(f.file).catch(() => { throw new HttpError(404, 'Photo not found.'); });
  res.writeHead(200, fileHead(f)); fs.createReadStream(f.file).on('error', () => res.destroy()).pipe(res); return 'sent'; });
route('DELETE', '/api/message-photos/:id', async ({ user, params }) => ms.removePhoto(staff(user), uuid(params.id)));
route('POST', '/api/todos/seen', async ({ user }) => { await ms.markSeen(staff(user)); return { ok: true }; });
route('GET', '/api/todos/:id/comments', async ({ user, params }) => ms.listComments(staff(user), uuid(params.id)));
route('POST', '/api/todos/:id/comments', async ({ user, params, body }) => ms.addComment(staff(user), uuid(params.id), body));
route('POST', '/api/todos/:id/send', async ({ user, params, body }) => ms.sendAsMessage(staff(user), uuid(params.id), body));
route('GET', '/api/todos', async ({ req, user }) => ms.listTodos(staff(user), { assignedTo: q1(req, 'assignedTo'), status: q1(req, 'status'), threadId: q1(req, 'threadId'), linkedKind: q1(req, 'kind'), linkedId: q1(req, 'id'), all: q1(req, 'all') === '1' }));
route('POST', '/api/todos', async ({ user, body }) => ms.createTodo(staff(user), body));
route('PUT', '/api/todos/:id', async ({ user, params, body }) => { await ms.updateTodo(staff(user), uuid(params.id), body); return { ok: true }; });
route('DELETE', '/api/todos/:id', async ({ user, params }) => { await ms.deleteTodo(staff(user), uuid(params.id)); return { ok: true }; });
route('GET', '/api/records/:kind/:id/attached', async ({ user, params }) => { staff(user); return ms.forRecord(params.kind, uuid(params.id)); });

// Documents, receipts (AI), overhead
route('GET', '/api/trade-options', async ({ user }) => { manage(user); const ps = await q('SELECT id, name FROM projects WHERE active ORDER BY name'); const ts = ps.length ? await q('SELECT pt.id, pt.project_id, t.name FROM project_trades pt JOIN trades t ON t.id=pt.trade_id WHERE pt.project_id = ANY($1::uuid[]) ORDER BY t.sort, t.name', [ps.map((p) => p.id)]) : []; return ps.map((p) => ({ ...p, trades: ts.filter((t) => t.project_id === p.id).map((t) => ({ id: t.id, name: t.name })) })); });
const q1 = (req, k) => new URL(req.url, 'http://x').searchParams.get(k) || undefined;
const fname = (req) => decodeURIComponent(String(req.headers['x-file-name'] || 'upload'));
// The subcontractor form reads each file as it is chosen (nothing is saved yet) and says how its address compares with what was typed.
route('POST', '/api/subcontractors/read-document', async ({ req, user }) => { manage(user); return vr.previewRead(user, await readRaw(req), fname(req), { name: q1(req, 'name') || '', address: { street: q1(req, 'street') || '', city: q1(req, 'city') || '', state: q1(req, 'state') || '', zip: q1(req, 'zip') || '' } }); }, { raw: true });
route('POST', '/api/documents/upload', async ({ req, user }) => { manage(user); return dc.uploadDocument(user, { category: q1(req, 'category'), name: q1(req, 'name'), filename: fname(req), projectId: q1(req, 'projectId'), subcontractorId: q1(req, 'subcontractorId'), employeeId: q1(req, 'employeeId'), expiresOn: q1(req, 'expiresOn'), contractFile: q1(req, 'contractFile') === '1', bytes: await readRaw(req) }); }, { raw: true });
route('POST', '/api/documents', async ({ user, body }) => { manage(user); return dc.addLink(user, body); });
// a signed document (from DocuSign or anywhere): read and matched to its project; nothing is saved until the person confirms
route('POST', '/api/documents/signed/read', async ({ req, user }) => { manage(user); const sd = await import('./signedDocs.js'); return sd.readSigned(user, await readRaw(req), fname(req)); }, { raw: true });
route('GET', '/api/documents', async ({ req, user }) => { const pid = q1(req, 'projectId'); if (pid) await auth.requireProject(user, uuid(pid)); else manage(user); return dc.listDocuments({ projectId: pid, category: q1(req, 'category') }); });
route('GET', '/api/documents/:id/file', async ({ res, user, params }) => {
  if (!user) throw new HttpError(401, 'Sign in required.');   // sign in first, so a missing file and a private one look the same to a stranger
  if (user.role === 'Employee') throw new HttpError(403, 'Your role does not permit this.');   // a time-clock session has no business with documents
  const d = await dc.getFile(uuid(params.id));
  if (d.category === 'Employee ID' || d.restricted) auth.requireRole(user, auth.APPROVERS); else if (d.project_id) await auth.requireProject(user, d.project_id); else manage(user);
  res.writeHead(200, fileHead(d));
  fs.createReadStream(d.file).pipe(res); return 'sent';
});
route('PUT', '/api/documents/:id', async ({ user, params, body }) => { manage(user); return dc.updateDocument(uuid(params.id), body, user); });
route('DELETE', '/api/documents/:id', async ({ user, params }) => { manage(user); await dc.deleteDocument(uuid(params.id), user); return { ok: true }; });
route('POST', '/api/receipts/parse', async ({ req, user }) => { manage(user); return rc.parseUpload(user, await readRaw(req), fname(req)); }, { raw: true });
route('POST', '/api/receipts', async ({ user, body }) => { manage(user); const r = await rc.createReceipt(user, body); await va.creditAfter({ invoiceId: r.id }); return r; });   // a credit on the vendor's account pays it down
route('GET', '/api/receipts', async ({ user }) => { manage(user); return rc.listReceipts(); });
route('GET', '/api/ai/usage', async ({ user }) => { manage(user); const u = await ai.usageThisMonth(); if (!auth.SUPER.includes(user.role)) delete u.cost; return { connected: ai.aiConnected(), ...u }; });   // AI dollars are the owner's to see
route('GET', '/api/ai/report', async ({ req, user }) => { auth.requireRole(user, auth.SUPER); return aiu.report(q1(req, 'days')); });
route('GET', '/api/ai/billed', async ({ req, user }) => { auth.requireRole(user, auth.SUPER); return aiu.billed(q1(req, 'month')); });
route('GET', '/api/overhead', async ({ user }) => { auth.requireRole(user, auth.APPROVERS); return oh.overview(user); });
route('POST', '/api/overhead', async ({ user, body }) => { auth.requireRole(user, auth.SUPER); return oh.create(body); });
route('PUT', '/api/overhead/:id', async ({ user, params, body }) => { auth.requireRole(user, auth.SUPER); return oh.update(uuid(params.id), body); });
route('DELETE', '/api/overhead/:id', async ({ user, params }) => { auth.requireRole(user, auth.SUPER); await oh.remove(uuid(params.id)); return { ok: true }; });
route('PUT', '/api/settings/overhead', async ({ user, body }) => { auth.requireRole(user, auth.SUPER); await oh.saveBasis(body.basis); return { ok: true }; });

// Headers for a stored file sent back to the browser. PDFs and pictures open in the browser, everything else downloads.
// A PDF must NOT carry the "sandbox" rule: Chrome's PDF viewer refuses to start under it ("This page has been blocked by Chrome").
// A PDF cannot run script on this site (its type is checked at upload and "nosniff" stops the browser treating it as a web page), so it only needs the no-framing rule.
function fileHead(d) {
  const pdf = d.mime === 'application/pdf', inline = pdf || /^image\//.test(d.mime);
  return { ...SEC, 'content-type': d.mime, 'content-disposition': `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(d.name)}`, 'cache-control': 'private, no-store',
    'content-security-policy': pdf ? "frame-ancestors 'none'" : "default-src 'none'; sandbox" };
}
// A stored photo sent back: a file that is no longer on the disk is "not found", never a broken answer.
async function sendFile(res, f) { await fs.promises.access(f.file).catch(() => { throw new HttpError(404, 'Photo not found.'); }); res.writeHead(200, fileHead(f)); fs.createReadStream(f.file).on('error', () => res.destroy()).pipe(res); return 'sent'; }
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json' };
const SEC = {
  'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY', 'referrer-policy': 'same-origin',
  'content-security-policy': "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
  'permissions-policy': 'geolocation=(self), camera=(), microphone=(), payment=()',   // the time clock uses the location; nothing else needs these
  ...(SECURE ? { 'strict-transport-security': 'max-age=31536000' } : {}),
};
const PACKABLE = new Set(['.html', '.js', '.css', '.svg', '.webmanifest']), packed = new Map();
function serveStatic(req, res) {
  let rel; try { rel = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { res.writeHead(400, SEC); return res.end('Bad request'); }
  if (rel === '/') rel = '/index.html';
  if (rel === '/clock') rel = '/clock.html';
  if (rel === '/terms') rel = '/terms.html';       // public pages Intuit asks for when an app goes live
  if (rel === '/privacy') rel = '/privacy.html';
  const file = path.normalize(path.join(PUBLIC, rel));
  if (!file.startsWith(PUBLIC + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404, SEC); return res.end('Not found'); }
  // The browser still asks every time (so a new version shows at once), but a file that has not changed is answered with "same as you
  // have" and nothing is sent again. Text files travel packed; the packed copy is kept until the file changes.
  const st = fs.statSync(file), ext = path.extname(file), etag = `W/"${st.size}-${Math.round(st.mtimeMs)}"`, head = { ...SEC, 'content-type': TYPES[ext] || 'application/octet-stream', 'cache-control': 'no-cache', etag };
  if (req.headers['if-none-match'] === etag) { res.writeHead(304, head); return res.end(); }
  if (PACKABLE.has(ext) && /\bgzip\b/.test(String(req.headers['accept-encoding'] || '')) && st.size > 1024 && st.size < 5 * 1024 * 1024) {
    let hit = packed.get(file); if (!hit || hit.etag !== etag) { hit = { etag, bytes: zlib.gzipSync(fs.readFileSync(file)) }; packed.set(file, hit); }
    res.writeHead(200, { ...head, 'content-encoding': 'gzip', vary: 'accept-encoding', 'content-length': hit.bytes.length }); return res.end(req.method === 'HEAD' ? undefined : hit.bytes);
  }
  res.writeHead(200, { ...head, vary: 'accept-encoding', 'content-length': st.size });
  if (req.method === 'HEAD') return res.end();
  fs.createReadStream(file).on('error', () => res.destroy()).pipe(res);
}

export const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://x');
    if (!url.pathname.startsWith('/api/')) return serveStatic(req, res);
    const hit = routes.find((r) => r.method === req.method && r.re.test(url.pathname));
    if (!hit) throw new HttpError(404, 'Not found.');
    // A change is only taken from this site's own pages. The browser itself says where a request came from; one sent by another website
    // (or by a sister site on the same domain) is refused before anything runs. Programs that are not browsers send neither header.
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      const from = req.headers['sec-fetch-site'], origin = req.headers.origin; let host = null; if (origin === 'null') { if (from !== 'same-origin') host = ''; } else if (origin) { try { host = new URL(origin).host; } catch { host = ''; } }   // "null": a sandboxed frame or a hidden origin, refused unless the browser itself says same-origin
      if ((from && from !== 'same-origin' && from !== 'none') || (host !== null && host !== req.headers.host)) throw new HttpError(403, 'This request did not come from the by Other Desk Platform. Open the site and try again.');
    }
    if (!hit.raw && req.method !== 'GET' && !String(req.headers['content-type'] || '').startsWith('application/json') && req.headers['content-length'] !== '0' && req.headers['content-length'] !== undefined) throw new HttpError(415, 'Send JSON.');
    const m = url.pathname.match(hit.re);
    const params = Object.fromEntries(hit.names.map((n, i) => [n, m[i + 1]]));
    const user = acc.gate(await auth.userFromRequest(req), url.pathname, req.method);   // an area switched off is refused here; a lent area acts with the lent role
    const body = req.method === 'GET' || req.method === 'DELETE' || hit.raw ? {} : await readJson(req);
    const result = await hit.handler({ req, res, user, params, body });
    if (result !== 'sent') send(res, 200, result);
  } catch (e) {
    if (e instanceof HttpError) return send(res, e.status, { error: e.message });
    // a value the database cannot take (bad uuid or number, a zero byte, a date that does not exist, too long, out of range) is the caller's mistake, not ours
    if (['22P02', '22021', '22003', '22007', '22008', '22001', '22023', '22P05'].includes(e.code)) return send(res, 400, { error: 'Invalid value.' });
    console.error(e);
    send(res, 500, { error: 'Something went wrong on the server.' });
  }
});
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT) || 3000;
  if (!process.env.DATABASE_URL) { console.error('DATABASE_URL is not set.'); process.exit(1); }
  bootstrapOwner().then((r) => console.log(r.created ? `Created the owner login for ${r.email}. Remove ADMIN_PASSWORD from the host settings now.` : r.reason.startsWith('Set ') ? r.reason : 'Owner login already set up.')).then(() => recoverOwner()).then((r) => r.log && console.log(r.log)).catch((e) => console.error('bootstrap failed', e.message));
  server.listen(port, () => { console.log(`by Other Desk Platform on port ${port}`); bd.startScheduler(); sms.startScheduler(); setTimeout(() => import('./subVerify.js').then((m) => m.fileComplianceDocs()).then((r) => r.filed && console.log(`Filed ${r.filed} compliance document(s) in the Subcontractors folders.`)).catch((e) => console.error('compliance filing', e.message)), 30000); track.startScheduler(); esign.startScheduler(); bd.retierOnce().catch((e) => console.error('retier', e.message)); dc.backfillHashes().then((n) => n && console.log(`Fingerprinted ${n} saved file${n === 1 ? '' : 's'}.`)).catch((e) => console.error('fingerprint', e.message)); tc.ensureDefaultPins().then((n) => n && console.log(`Gave ${n} employee${n === 1 ? '' : 's'} a starter time clock PIN (last 4 of the phone).`)).catch((e) => console.error('default PINs', e.message)); setTimeout(() => folders.syncGcs(), 20000); setInterval(() => folders.syncGcs(), 3600000); setInterval(() => { qbo.status().then((st) => st.connected && st.connectedEnvironment === st.environment ? qbi.sync().then(() => qbc.sync()) : null).catch((e) => console.error('QuickBooks sync', e.message)); }, 3600000); setInterval(() => fu.closeDueCases().catch((e) => console.error('follow-up sweep', e.message)), 3600000); });
  const watch = () => cp.scan().then(() => cp.scanNtos()).then(() => va.statementReminders()).then(() => rcv.overdueAlerts()).then(() => xw.staleAlerts()).then(() => lb.budgetAlerts()).then(() => cp.retryAlerts()).then(() => cp.sendQueued()).then(() => cp.purgeOld()).catch((e) => console.error('compliance scan failed', e.message));
  setTimeout(watch, 15_000); setInterval(watch, 6 * 3600_000);
  setInterval(() => lb.budgetAlerts().catch((e) => console.error('labor budget alerts', e.message)), 3600_000);   // hours are clocked every day: checked every hour, not only with the six-hour scan
  // the one daily alert email per person (business days from 7:00 AM Eastern, see dailyAlerts.js): looked at a minute after the start and every five
  // minutes. Each person's day is claimed in the database, so the extra looks, a second server or a restart never send a second email.
  const daily = () => da.dailyAlertEmails().catch((e) => console.error('daily alert email', e.message)); setTimeout(daily, 60_000); setInterval(daily, 5 * 60_000);
  setInterval(() => cp.retryAlerts().then(() => cp.sendQueued({ only: 'user_alert' })).catch((e) => console.error('alert email retry', e.message)), 3600_000);   // an injury alert email that failed is tried again every hour (for two days), not only with the six-hour scan; a daily alert email is retried only by its own run above
  // AI calls stored without a cost because their model had no price then: priced from their stored tokens once a price is on file (rows that have a cost are never touched)
  setTimeout(() => aiu.repriceUnpriced().then((n) => n && console.log(`Priced ${n} earlier AI call${n === 1 ? '' : 's'} that had no price on file.`)).catch((e) => console.error('AI re-pricing failed', e.message)), 25_000);
  setTimeout(() => avs.compareMissing().then((r) => r.compared && console.log(`Compared ${r.compared} earlier submissions with the AI's proposals.`)).catch((e) => console.error('AI vs submitted backfill failed', e.message)), 20_000);
}

process.on('unhandledRejection', (e) => console.error('unhandled', e));
