// Deleting a project from the platform (owner only). The project and everything on it stop being shown or counted anywhere: the
// projects view leaves it out (db/067). Nothing is removed: its files stay in SharePoint, and the owner can restore it from Admin.
// The lead it came from is unlinked (it shows no "Open the project" link) and linked again on restore.
import { q, tx } from './db.js';
import { bad, HttpError } from './http.js';

export async function deleteProject(user, id, { confirmName } = {}) {
  const [p] = await q('SELECT id, name, opportunity_id FROM projects WHERE id=$1', [id]); if (!p) throw new HttpError(404, 'Project not found.');
  if (String(confirmName || '').trim().toLowerCase() !== p.name.trim().toLowerCase()) throw bad(`Type the project name exactly (${p.name}) to delete it.`);
  await tx(async (t) => {
    await t('UPDATE projects_all SET deleted_at=now(), deleted_by=$2, active=false WHERE id=$1', [id, user.id]);
    for (const o of await t('UPDATE opportunities SET project_id=NULL WHERE project_id=$1 RETURNING id', [id]))
      await t(`INSERT INTO opportunity_notes(opportunity_id,user_id,kind,body) VALUES ($1,$2,'System',$3)`, [o.id, user.id, `The project "${p.name}" made from this lead was deleted from the platform by ${user.name || user.email}. Its files stay in SharePoint; the owner can restore it in Admin, Company.`]);
  });
  return { ok: true, name: p.name };
}
export async function deletedProjects() {
  return (await q(`SELECT p.id, p.name, p.ref_code, p.deleted_at, u.name AS by_name, u.email AS by_email, g.name AS gc FROM projects_all p LEFT JOIN app_users u ON u.id=p.deleted_by LEFT JOIN gcs g ON g.id=p.gc_id
    WHERE p.deleted_at IS NOT NULL ORDER BY p.deleted_at DESC LIMIT 200`)).map((r) => ({ id: r.id, name: r.name, code: r.ref_code, gc: r.gc, deletedAt: r.deleted_at, deletedBy: r.by_name || r.by_email || null }));
}
// Back on the platform (inactive, so it is counted but not shown until someone marks it active); its lead is linked again.
export async function restoreProject(user, id) {
  const [p] = await q('SELECT id, name, opportunity_id FROM projects_all WHERE id=$1 AND deleted_at IS NOT NULL', [id]); if (!p) throw new HttpError(404, 'That project is not in the deleted list.');
  await tx(async (t) => {
    await t('UPDATE projects_all SET deleted_at=NULL, deleted_by=NULL WHERE id=$1', [id]);
    if (p.opportunity_id) { const [o] = await t('UPDATE opportunities SET project_id=$2 WHERE id=$1 AND project_id IS NULL RETURNING id', [p.opportunity_id, id]);
      if (o) await t(`INSERT INTO opportunity_notes(opportunity_id,user_id,kind,body) VALUES ($1,$2,'System',$3)`, [o.id, user.id, `The project "${p.name}" was restored by ${user.name || user.email}.`]); }
  });
  return { ok: true, name: p.name };
}
