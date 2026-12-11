-- Schéma D1 du relais de synchronisation (créé aussi automatiquement au premier appel de la fonction).
CREATE TABLE IF NOT EXISTS spaces(id TEXT PRIMARY KEY, created INTEGER, epoch INTEGER DEFAULT 1, head_rev INTEGER DEFAULT 0, head_ts INTEGER DEFAULT 0, head_dev TEXT DEFAULT '', last_write INTEGER DEFAULT 0, recovery TEXT DEFAULT '', rec_auth TEXT DEFAULT '', last_seen INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS devices(space TEXT, id TEXT, sign_pub TEXT, ecdh_pub TEXT, name_enc TEXT DEFAULT '', added INTEGER, last_seen INTEGER, wrapped TEXT DEFAULT '', wrapped_epoch INTEGER DEFAULT 0, wrapper_ecdh TEXT DEFAULT '', PRIMARY KEY(space,id));
CREATE TABLE IF NOT EXISTS pairings(id TEXT PRIMARY KEY, space TEXT, code_hash TEXT, expires INTEGER, creator TEXT, creator_ecdh TEXT, joiner_id TEXT DEFAULT '', joiner_sign TEXT DEFAULT '', joiner_ecdh TEXT DEFAULT '', joiner_name TEXT DEFAULT '', status TEXT DEFAULT 'open', wrapped TEXT DEFAULT '', epoch INTEGER DEFAULT 0, secret_hash TEXT DEFAULT '', proof TEXT DEFAULT '');
-- Bases créées avant l'appairage par QR : ALTER TABLE pairings ADD COLUMN secret_hash TEXT DEFAULT ''; ALTER TABLE pairings ADD COLUMN proof TEXT DEFAULT '';
CREATE TABLE IF NOT EXISTS revisions(space TEXT, rev INTEGER, epoch INTEGER, device TEXT, ts INTEGER, size INTEGER, PRIMARY KEY(space,rev));
CREATE TABLE IF NOT EXISTS fails(k TEXT PRIMARY KEY, n INTEGER, win INTEGER);
CREATE TABLE IF NOT EXISTS chunks(space TEXT, rev INTEGER, idx INTEGER, data TEXT, PRIMARY KEY(space,rev,idx));
