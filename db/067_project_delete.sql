-- A project can be deleted from the platform. It is kept in projects_all with deleted_at set (so the owner can restore it), and the name
-- everything uses, projects, becomes a view of the projects that are not deleted: a deleted project is left out of every list, total,
-- report and permission check at once. Its files in SharePoint are not touched.
-- For later migrations: add columns to projects_all, then re-create the view so it shows them:
--   CREATE OR REPLACE VIEW projects AS SELECT * FROM projects_all WHERE deleted_at IS NULL;
-- and point new foreign keys at projects_all(id).
ALTER TABLE projects ADD COLUMN IF NOT EXISTS deleted_at timestamptz, ADD COLUMN IF NOT EXISTS deleted_by uuid REFERENCES app_users(id) ON DELETE SET NULL;
ALTER TABLE projects RENAME TO projects_all;
CREATE VIEW projects AS SELECT * FROM projects_all WHERE deleted_at IS NULL;
