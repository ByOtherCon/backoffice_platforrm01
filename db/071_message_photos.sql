-- Photos (mostly screenshots) on messages, to-dos and to-do comments. A photo is uploaded first (owner empty) and is
-- attached to the message, to-do or comment when that is sent; until then only the person who uploaded it can see it.
CREATE TABLE IF NOT EXISTS message_photos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_kind text CHECK (owner_kind IN ('message','todo','todo_comment')),
  owner_id uuid,
  seq int NOT NULL DEFAULT 0,                    -- the order the photos were attached in
  name text NOT NULL,
  mime text NOT NULL,
  size bigint NOT NULL,
  storage_key text NOT NULL,
  created_by uuid REFERENCES app_users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((owner_kind IS NULL) = (owner_id IS NULL))
);
CREATE INDEX IF NOT EXISTS message_photos_owner ON message_photos(owner_kind, owner_id, seq);
CREATE INDEX IF NOT EXISTS message_photos_pending ON message_photos(created_at) WHERE owner_id IS NULL;
-- a message or a comment can be just a photo, with no text
ALTER TABLE messages DROP CONSTRAINT IF EXISTS messages_body_check;
ALTER TABLE messages ADD CONSTRAINT messages_body_check CHECK (length(body) <= 5000);
ALTER TABLE todo_comments DROP CONSTRAINT IF EXISTS todo_comments_body_check;
ALTER TABLE todo_comments ADD CONSTRAINT todo_comments_body_check CHECK (length(body) <= 2000);
