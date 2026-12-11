CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE TABLE users (id UUID PRIMARY KEY DEFAULT gen_random_uuid(), name TEXT NOT NULL, email TEXT UNIQUE NOT NULL, password_hash TEXT NOT NULL, created_at TIMESTAMPTZ DEFAULT now());
CREATE TABLE workspaces (id UUID PRIMARY KEY DEFAULT gen_random_uuid(), name TEXT NOT NULL, created_by UUID REFERENCES users(id), created_at TIMESTAMPTZ DEFAULT now());
CREATE TABLE memberships (workspace_id UUID REFERENCES workspaces(id) ON DELETE CASCADE, user_id UUID REFERENCES users(id) ON DELETE CASCADE, role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('owner','admin','member')), PRIMARY KEY(workspace_id,user_id));
CREATE TABLE groups (id UUID PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE, name TEXT NOT NULL, emoji TEXT DEFAULT '✦', created_at TIMESTAMPTZ DEFAULT now());
CREATE TABLE expenses (id UUID PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE, group_id UUID NOT NULL REFERENCES groups(id) ON DELETE CASCADE, title TEXT NOT NULL, amount NUMERIC(12,2) NOT NULL CHECK(amount > 0), paid_by UUID REFERENCES users(id), split_among UUID[] NOT NULL, category TEXT DEFAULT 'Other', receipt_text TEXT, created_at TIMESTAMPTZ DEFAULT now());
CREATE INDEX expenses_workspace_group_idx ON expenses(workspace_id,group_id);


CREATE TABLE IF NOT EXISTS group_memberships(group_id UUID REFERENCES groups(id) ON DELETE CASCADE,user_id UUID REFERENCES users(id) ON DELETE CASCADE,role TEXT NOT NULL DEFAULT 'member' CHECK(role IN ('admin','member','viewer')),PRIMARY KEY(group_id,user_id));
CREATE TABLE IF NOT EXISTS expense_splits(id UUID PRIMARY KEY DEFAULT gen_random_uuid(),expense_id UUID REFERENCES expenses(id) ON DELETE CASCADE,user_id UUID REFERENCES users(id),amount NUMERIC(12,2) NOT NULL CHECK(amount>=0),percentage NUMERIC(7,3));
CREATE TABLE IF NOT EXISTS expense_items(id UUID PRIMARY KEY DEFAULT gen_random_uuid(),expense_id UUID REFERENCES expenses(id) ON DELETE CASCADE,name TEXT NOT NULL,quantity NUMERIC(10,2) DEFAULT 1,unit_price NUMERIC(12,2) NOT NULL,assigned_to UUID[] NOT NULL DEFAULT '{}');
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS merchant TEXT;
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS expense_date DATE;
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS split_method TEXT NOT NULL DEFAULT 'equal';
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS created_by UUID REFERENCES users(id);
CREATE TABLE IF NOT EXISTS settlements(id UUID PRIMARY KEY DEFAULT gen_random_uuid(),group_id UUID REFERENCES groups(id) ON DELETE CASCADE,from_user UUID REFERENCES users(id),to_user UUID REFERENCES users(id),amount NUMERIC(12,2) NOT NULL CHECK(amount>0),status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','settled')),marked_by UUID REFERENCES users(id),settled_at TIMESTAMPTZ,created_at TIMESTAMPTZ DEFAULT now());
CREATE TABLE IF NOT EXISTS audit_logs(id BIGSERIAL PRIMARY KEY,workspace_id UUID NOT NULL REFERENCES workspaces(id),group_id UUID REFERENCES groups(id),actor_id UUID REFERENCES users(id),action TEXT NOT NULL,message TEXT NOT NULL,metadata JSONB DEFAULT '{}',created_at TIMESTAMPTZ DEFAULT now());
CREATE OR REPLACE FUNCTION prevent_audit_mutation() RETURNS trigger AS $$ BEGIN RAISE EXCEPTION 'Audit log entries are immutable'; END; $$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS audit_logs_immutable ON audit_logs;
CREATE TRIGGER audit_logs_immutable BEFORE UPDATE OR DELETE ON audit_logs FOR EACH ROW EXECUTE FUNCTION prevent_audit_mutation();
CREATE INDEX IF NOT EXISTS audit_group_created_idx ON audit_logs(group_id,created_at DESC);
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT now();
ALTER TABLE expenses ALTER COLUMN split_among SET DEFAULT '{}';

ALTER TABLE groups ADD COLUMN IF NOT EXISTS is_archived BOOLEAN NOT NULL DEFAULT FALSE;
