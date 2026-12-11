// Cloudflare Pages Function : /api/sync/* — relais de synchronisation chiffrée de bout en bout (bêta, sans compte, sans e-mail).
// Le serveur ne reçoit que du texte chiffré par les appareils (AES-GCM) : ni contenu, ni clé de l'espace, ni nom d'appareil en clair
// (sauf le nom proposé par un appareil qui demande à rejoindre, effacé dès que l'appairage est terminé).
// Il voit : adresse IP, identifiant d'espace (aléatoire), clés publiques des appareils, tailles et dates.
// Liaison Cloudflare à créer dans le projet Pages : SYNC_DB (D1) ; variable SYNC_ENABLED = 1. Pas de R2 : les révisions chiffrées sont découpées en morceaux de 1 Mo dans la table `chunks` (limite D1 : 2 Mo par ligne).
// Schéma : voir schema.sql (créé aussi automatiquement au premier appel).

const POW_BITS = 14, MAX_BYTES = 8 * 1024 * 1024, KEEP = 5, MIN_GAP_MS = 5000, SKEW_MS = 120000, PAIR_TTL_MS = 600000, MAX_DEVICES = 10, MAX_FAILS = 10, FAIL_WINDOW_MS = 600000, IDLE_PURGE_MS = 365 * 86400000;

export const SCHEMA = [
  "CREATE TABLE IF NOT EXISTS spaces(id TEXT PRIMARY KEY, created INTEGER, epoch INTEGER DEFAULT 1, head_rev INTEGER DEFAULT 0, head_ts INTEGER DEFAULT 0, head_dev TEXT DEFAULT '', last_write INTEGER DEFAULT 0, recovery TEXT DEFAULT '', rec_auth TEXT DEFAULT '', last_seen INTEGER DEFAULT 0)",
  "CREATE TABLE IF NOT EXISTS devices(space TEXT, id TEXT, sign_pub TEXT, ecdh_pub TEXT, name_enc TEXT DEFAULT '', added INTEGER, last_seen INTEGER, wrapped TEXT DEFAULT '', wrapped_epoch INTEGER DEFAULT 0, wrapper_ecdh TEXT DEFAULT '', PRIMARY KEY(space,id))",
  "CREATE TABLE IF NOT EXISTS pairings(id TEXT PRIMARY KEY, space TEXT, code_hash TEXT, expires INTEGER, creator TEXT, creator_ecdh TEXT, joiner_id TEXT DEFAULT '', joiner_sign TEXT DEFAULT '', joiner_ecdh TEXT DEFAULT '', joiner_name TEXT DEFAULT '', status TEXT DEFAULT 'open', wrapped TEXT DEFAULT '', epoch INTEGER DEFAULT 0, secret_hash TEXT DEFAULT '', proof TEXT DEFAULT '')",
  "CREATE TABLE IF NOT EXISTS revisions(space TEXT, rev INTEGER, epoch INTEGER, device TEXT, ts INTEGER, size INTEGER, PRIMARY KEY(space,rev))",
  "CREATE TABLE IF NOT EXISTS fails(k TEXT PRIMARY KEY, n INTEGER, win INTEGER)",
  "CREATE TABLE IF NOT EXISTS chunks(space TEXT, rev INTEGER, idx INTEGER, data TEXT, PRIMARY KEY(space,rev,idx))"
];
const CHUNK = 1024 * 1024;
let schemaReady = false;

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
const bad = (reason, status = 400) => json({ ok: false, reason }, status);
const enc = new TextEncoder();
function b64d(s) { const b = atob(s), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; }
function b64e(u) { let s = ""; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode.apply(null, u.subarray(i, i + 8192)); return btoa(s); }
const hex = (buf) => [...new Uint8Array(buf)].map((x) => x.toString(16).padStart(2, "0")).join("");
async function sha256Hex(data) { return hex(await crypto.subtle.digest("SHA-256", typeof data === "string" ? enc.encode(data) : data)); }
const isB64 = (s, max) => typeof s === "string" && s.length > 0 && s.length <= max && /^[A-Za-z0-9+/=]+$/.test(s);
const isId = (s) => typeof s === "string" && /^[a-f0-9]{16,64}$/.test(s);

function leadingZeroBits(buf) { let n = 0; for (const b of new Uint8Array(buf)) { if (b === 0) { n += 8; continue; } n += Math.clz32(b) - 24; break; } return n; }

async function init(env) {
  if (schemaReady) return;
  await env.SYNC_DB.batch(SCHEMA.map((s) => env.SYNC_DB.prepare(s)));
  for (const col of ["secret_hash", "proof"]) { try { await env.SYNC_DB.prepare("ALTER TABLE pairings ADD COLUMN " + col + " TEXT DEFAULT ''").run(); } catch (e) { /* colonne déjà présente */ } }   // bases créées avant l'appairage par QR
  schemaReady = true;
}
async function first(env, sql, ...args) { return env.SYNC_DB.prepare(sql).bind(...args).first(); }
async function run(env, sql, ...args) { return env.SYNC_DB.prepare(sql).bind(...args).run(); }
async function all(env, sql, ...args) { return (await env.SYNC_DB.prepare(sql).bind(...args).all()).results || []; }

// Requête signée par un appareil : X-Space, X-Device, X-Ts, X-Sig (ECDSA P-256 sur méthode, chemin, horodatage et empreinte du corps).
async function authenticate(env, request, path, body) {
  const h = request.headers, space = h.get("x-space") || "", dev = h.get("x-device") || "", ts = Number(h.get("x-ts")), sig = h.get("x-sig") || "";
  if (!isId(space) || !isId(dev) || !Number.isFinite(ts) || !isB64(sig, 200)) return null;
  if (Math.abs(Date.now() - ts) > SKEW_MS) return null;
  const d = await first(env, "SELECT * FROM devices WHERE space=? AND id=?", space, dev);
  if (!d) return null;
  try {
    const key = await crypto.subtle.importKey("raw", b64d(d.sign_pub), { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
    const msg = enc.encode(request.method + "\n" + path + "\n" + ts + "\n" + await sha256Hex(body));
    const ok = await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, key, b64d(sig), msg);
    if (!ok) return null;
  } catch (e) { return null; }
  await run(env, "UPDATE devices SET last_seen=? WHERE space=? AND id=?", Date.now(), space, dev);
  await run(env, "UPDATE spaces SET last_seen=? WHERE id=?", Date.now(), space);
  return { space, dev };
}
async function ipKey(request) { return sha256Hex("ip:" + (request.headers.get("cf-connecting-ip") || "local")); }
async function tooManyFails(env, request) {
  const k = await ipKey(request), r = await first(env, "SELECT n, win FROM fails WHERE k=?", k);
  return !!(r && Date.now() - r.win < FAIL_WINDOW_MS && r.n >= MAX_FAILS);
}
async function addFail(env, request) {
  const k = await ipKey(request), now = Date.now(), r = await first(env, "SELECT n, win FROM fails WHERE k=?", k);
  if (!r || now - r.win >= FAIL_WINDOW_MS) await run(env, "INSERT OR REPLACE INTO fails(k,n,win) VALUES(?,?,?)", k, 1, now);
  else await run(env, "UPDATE fails SET n=n+1 WHERE k=?", k);
}
// Une révision chiffrée = plusieurs lignes `chunks` (base 64), écrites dans le même lot que la ligne `revisions` : tout ou rien.
function chunkStatements(env, space, rev, bytes) {
  const st = [], size = Number(env.SYNC_CHUNK_BYTES || CHUNK);
  for (let i = 0, k = 0; i < bytes.length; i += size, k++) st.push(env.SYNC_DB.prepare("INSERT OR REPLACE INTO chunks(space,rev,idx,data) VALUES(?,?,?,?)").bind(space, rev, k, b64e(bytes.subarray(i, i + size))));
  return st;
}
async function readRevision(env, space, rev) {
  const rows = await all(env, "SELECT data FROM chunks WHERE space=? AND rev=? ORDER BY idx", space, rev);
  if (!rows.length) return null;
  const parts = rows.map((r) => b64d(r.data)), out = new Uint8Array(parts.reduce((a, p) => a + p.length, 0));
  let o = 0; for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
async function deleteSpace(env, space) {
  await env.SYNC_DB.batch(["spaces", "devices", "revisions", "chunks"].map((t) => env.SYNC_DB.prepare("DELETE FROM " + t + (t === "spaces" ? " WHERE id=?" : " WHERE space=?")).bind(space)).concat([env.SYNC_DB.prepare("DELETE FROM pairings WHERE space=?").bind(space)]));
}
async function dropOldRevisions(env, space, headRev) {
  const old = await all(env, "SELECT rev FROM revisions WHERE space=? AND rev<=?", space, headRev - KEEP);
  for (const r of old) await env.SYNC_DB.batch([env.SYNC_DB.prepare("DELETE FROM chunks WHERE space=? AND rev=?").bind(space, r.rev), env.SYNC_DB.prepare("DELETE FROM revisions WHERE space=? AND rev=?").bind(space, r.rev)]);
}
async function listDevices(env, space) {
  return (await all(env, "SELECT id, ecdh_pub, name_enc, added, last_seen FROM devices WHERE space=? ORDER BY added", space)).map((d) => ({ id: d.id, ecdh: d.ecdh_pub, name: d.name_enc, added: d.added, lastSeen: d.last_seen }));
}

export async function onRequest(context) {
  const { request, env } = context;
  const first0 = [].concat(context.params && context.params.path || []).filter(Boolean)[0] || "";
  if (request.method === "GET" && first0 === "ping") return json({ ok: true, enabled: !!env && env.SYNC_ENABLED === "1" && !!env.SYNC_DB });   // sans erreur HTTP : l'atelier sait ainsi si la synchronisation est proposée
  if (!env || env.SYNC_ENABLED !== "1") return bad("disabled", 404);
  if (!env.SYNC_DB) return bad("not_configured", 503);
  await init(env);
  const segs = [].concat(context.params && context.params.path || []).filter(Boolean), route = segs[0] || "", method = request.method;
  const path = "/api/sync/" + segs.join("/");
  let body = new Uint8Array(0);
  if (method !== "GET" && method !== "DELETE" || request.headers.get("content-length") > 0) {
    const buf = await request.arrayBuffer();
    if (buf.byteLength > MAX_BYTES * 1.4 + 1024) return bad("too_large", 413);
    body = new Uint8Array(buf);
  }
  const parse = () => { try { return JSON.parse(new TextDecoder().decode(body) || "{}"); } catch (e) { return null; } };
  const now = Date.now();

  // ---- sans authentification : création d'espace, rejoindre, récupération
  if (method === "POST" && route === "space") {
    const j = parse(); if (!j) return bad("json");
    if (!isId(j.space) || !isId(j.device) || !isB64(j.signPub, 200) || !isB64(j.ecdhPub, 200) || !isB64(j.recovery, 400) || !/^[a-f0-9]{64}$/.test(j.recAuth || "")) return bad("fields");
    if (!j.pow || !Number.isFinite(j.pow.ts) || Math.abs(now - j.pow.ts) > 600000 || leadingZeroBits(await crypto.subtle.digest("SHA-256", enc.encode(j.space + ":" + j.device + ":" + j.pow.ts + ":" + j.pow.nonce))) < POW_BITS) return bad("pow", 429);
    if (await first(env, "SELECT id FROM spaces WHERE id=?", j.space)) return bad("exists", 409);
    await env.SYNC_DB.batch([
      env.SYNC_DB.prepare("INSERT INTO spaces(id,created,recovery,rec_auth,last_seen) VALUES(?,?,?,?,?)").bind(j.space, now, j.recovery, await sha256Hex(j.recAuth), now),
      env.SYNC_DB.prepare("INSERT INTO devices(space,id,sign_pub,ecdh_pub,name_enc,added,last_seen) VALUES(?,?,?,?,?,?,?)").bind(j.space, j.device, j.signPub, j.ecdhPub, String(j.name || "").slice(0, 400), now, now)
    ]);
    return json({ ok: true, epoch: 1 });
  }
  if (method === "POST" && route === "pair" && segs[1] === "join") {
    if (await tooManyFails(env, request)) return bad("rate", 429);
    const j = parse();
    const key = j && (j.secretHash || j.codeHash);   // code à 8 chiffres ou secret du QR
    if (!j || !/^[a-f0-9]{64}$/.test(key || "") || !isId(j.device) || !isB64(j.signPub, 200) || !isB64(j.ecdhPub, 200) || (j.proof && !/^[a-f0-9]{64}$/.test(j.proof))) return bad("fields");
    const p = await first(env, "SELECT * FROM pairings WHERE (code_hash=? OR secret_hash=?) AND status='open' AND expires>?", key, key, now);
    if (!p) { await addFail(env, request); return bad("code", 404); }
    await run(env, "UPDATE pairings SET status='joined', joiner_id=?, joiner_sign=?, joiner_ecdh=?, joiner_name=?, proof=? WHERE id=?", j.device, j.signPub, j.ecdhPub, String(j.name || "").slice(0, 60), j.proof || "", p.id);
    return json({ ok: true, pairId: p.id, creator: p.creator, creatorEcdh: p.creator_ecdh, expires: p.expires });
  }
  if (method === "POST" && route === "pair" && segs[1] === "poll") {
    const j2 = parse();
    const key = j2 && (j2.secretHash || j2.codeHash);
    const j = j2; if (!j || !isId(j.pairId) || !/^[a-f0-9]{64}$/.test(key || "")) return bad("fields");
    const p = await first(env, "SELECT * FROM pairings WHERE id=? AND (code_hash=? OR secret_hash=?)", j.pairId, key, key);
    if (!p || p.expires < now) return bad("gone", 404);
    if (p.status === "approved") { const out = { ok: true, status: "approved", wrapped: p.wrapped, epoch: p.epoch, creatorEcdh: p.creator_ecdh, space: p.space }; return json(out); }
    return json({ ok: true, status: p.status });
  }
  if (method === "POST" && route === "recover") {
    if (await tooManyFails(env, request)) return bad("rate", 429);
    const j = parse(); if (!j || !isId(j.space) || !/^[a-f0-9]{64}$/.test(j.recAuth || "") || !isId(j.device) || !isB64(j.signPub, 200) || !isB64(j.ecdhPub, 200)) return bad("fields");
    const s = await first(env, "SELECT * FROM spaces WHERE id=?", j.space);
    if (!s || s.rec_auth !== await sha256Hex(j.recAuth)) { await addFail(env, request); return bad("recovery", 404); }
    const n = (await first(env, "SELECT COUNT(*) AS n FROM devices WHERE space=?", j.space)).n;
    if (n >= MAX_DEVICES) return bad("devices_max", 409);
    await run(env, "INSERT OR REPLACE INTO devices(space,id,sign_pub,ecdh_pub,name_enc,added,last_seen,wrapped,wrapped_epoch) VALUES(?,?,?,?,?,?,?,'',0)", j.space, j.device, j.signPub, j.ecdhPub, String(j.name || "").slice(0, 400), now, now);
    return json({ ok: true, recovery: s.recovery, epoch: s.epoch, rev: s.head_rev });
  }

  // ---- avec authentification
  const A = await authenticate(env, request, path, body);
  if (!A) return json({ ok: false, reason: "auth", now: Date.now() }, 401);   // `now` : permet au client de distinguer une horloge décalée d'un appareil révoqué
  const sp = await first(env, "SELECT * FROM spaces WHERE id=?", A.space);
  if (!sp) return bad("auth", 401);

  if (method === "GET" && route === "head") {
    return json({ ok: true, epoch: sp.epoch, rev: sp.head_rev, ts: sp.head_ts, device: sp.head_dev, devices: await listDevices(env, A.space), now });
  }
  if (method === "GET" && route === "key") {
    const d = await first(env, "SELECT wrapped, wrapped_epoch, wrapper_ecdh FROM devices WHERE space=? AND id=?", A.space, A.dev);
    if (!d.wrapped) return bad("no_key", 404);
    return json({ ok: true, wrapped: d.wrapped, epoch: d.wrapped_epoch, wrapperEcdh: d.wrapper_ecdh });
  }
  if (method === "PUT" && route === "rev") {
    const ifm = Number(request.headers.get("if-match")), epoch = Number(request.headers.get("x-epoch"));
    if (body.length < 29 || body.length > MAX_BYTES) return bad("size", 413);
    if (epoch !== sp.epoch) return json({ ok: false, reason: "epoch", epoch: sp.epoch }, 409);
    if (ifm !== sp.head_rev) return json({ ok: false, reason: "conflict", rev: sp.head_rev, epoch: sp.epoch }, 409);
    if (now - sp.last_write < Number(env.SYNC_MIN_GAP_MS !== undefined ? env.SYNC_MIN_GAP_MS : MIN_GAP_MS)) return bad("rate", 429);
    const rev = sp.head_rev + 1;
    await env.SYNC_DB.batch(chunkStatements(env, A.space, rev, body).concat([
      env.SYNC_DB.prepare("INSERT INTO revisions(space,rev,epoch,device,ts,size) VALUES(?,?,?,?,?,?)").bind(A.space, rev, epoch, A.dev, now, body.length),
      env.SYNC_DB.prepare("UPDATE spaces SET head_rev=?, head_ts=?, head_dev=?, last_write=? WHERE id=?").bind(rev, now, A.dev, now, A.space)
    ]));
    await dropOldRevisions(env, A.space, rev);
    return json({ ok: true, rev, ts: now });
  }
  if (method === "GET" && route === "rev") {
    const n = segs[1] === "head" ? sp.head_rev : Number(segs[1]);
    const r = await first(env, "SELECT * FROM revisions WHERE space=? AND rev=?", A.space, n);
    if (!r) return bad("none", 404);
    const obj = await readRevision(env, A.space, n);
    if (!obj) return bad("none", 404);
    return new Response(obj, { status: 200, headers: { "content-type": "application/octet-stream", "cache-control": "no-store", "x-epoch": String(r.epoch), "x-device": r.device, "x-ts": String(r.ts), "x-rev": String(r.rev) } });
  }
  if (method === "POST" && route === "pair" && segs[1] === "start") {
    const j = parse(); if (!j || !isId(j.pairId) || !/^[a-f0-9]{64}$/.test(j.codeHash || "") || (j.secretHash && !/^[a-f0-9]{64}$/.test(j.secretHash))) return bad("fields");
    const me = await first(env, "SELECT ecdh_pub FROM devices WHERE space=? AND id=?", A.space, A.dev);
    if ((await first(env, "SELECT COUNT(*) AS n FROM devices WHERE space=?", A.space)).n >= MAX_DEVICES) return bad("devices_max", 409);
    await run(env, "DELETE FROM pairings WHERE space=? OR expires<?", A.space, now);
    if (await first(env, "SELECT id FROM pairings WHERE code_hash=? AND status<>'done'", j.codeHash)) return bad("code_taken", 409);
    await run(env, "INSERT INTO pairings(id,space,code_hash,expires,creator,creator_ecdh,secret_hash) VALUES(?,?,?,?,?,?,?)", j.pairId, A.space, j.codeHash, now + PAIR_TTL_MS, A.dev, me.ecdh_pub, j.secretHash || "");
    return json({ ok: true, expires: now + PAIR_TTL_MS });
  }
  if (method === "GET" && route === "pair" && segs[1]) {
    const p = await first(env, "SELECT * FROM pairings WHERE id=? AND space=?", segs[1], A.space);
    if (!p || p.expires < now) return bad("gone", 404);
    return json({ ok: true, status: p.status, joiner: p.status === "joined" ? { id: p.joiner_id, name: p.joiner_name, ecdh: p.joiner_ecdh, sign: p.joiner_sign, proof: p.proof } : null });
  }
  if (method === "POST" && route === "pair" && segs[1] === "approve") {
    const j = parse(); if (!j || !isId(j.pairId) || !isB64(j.wrapped, 400) || !isB64(j.nameEnc || "x", 400)) return bad("fields");
    const p = await first(env, "SELECT * FROM pairings WHERE id=? AND space=? AND status='joined' AND expires>?", j.pairId, A.space, now);
    if (!p) return bad("gone", 404);
    await env.SYNC_DB.batch([
      env.SYNC_DB.prepare("INSERT OR REPLACE INTO devices(space,id,sign_pub,ecdh_pub,name_enc,added,last_seen,wrapped,wrapped_epoch,wrapper_ecdh) VALUES(?,?,?,?,?,?,?,?,?,?)").bind(A.space, p.joiner_id, p.joiner_sign, p.joiner_ecdh, j.nameEnc || "", now, now, j.wrapped, sp.epoch, p.creator_ecdh),
      env.SYNC_DB.prepare("UPDATE pairings SET status='approved', wrapped=?, epoch=?, joiner_name='' WHERE id=?").bind(j.wrapped, sp.epoch, p.id)
    ]);
    return json({ ok: true });
  }
  if (method === "POST" && route === "pair" && segs[1] === "deny") {
    const j = parse(); if (!j || !isId(j.pairId)) return bad("fields");
    await run(env, "DELETE FROM pairings WHERE id=? AND space=?", j.pairId, A.space);
    return json({ ok: true });
  }
  if (method === "PUT" && route === "device") {
    const j = parse(); if (!j || !isId(segs[1] || "") || !isB64(j.nameEnc, 400)) return bad("fields");
    await run(env, "UPDATE devices SET name_enc=? WHERE space=? AND id=?", j.nameEnc, A.space, segs[1]);
    return json({ ok: true });
  }
  if (method === "POST" && route === "revoke") {
    // Révocation : nouvelle époque (nouvelle clé d'espace), clé enveloppée pour chaque appareil restant, révision rechiffrée et blob de récupération renouvelé, en une seule opération.
    const j = parse(); if (!j || !isId(j.device) || j.epoch !== sp.epoch + 1 || !isB64(j.blob, MAX_BYTES * 1.4) || !isB64(j.recovery, 400) || !j.wrapped || typeof j.wrapped !== "object") return bad("fields");
    if (j.device === A.dev) return bad("self", 400);
    const keep = (await listDevices(env, A.space)).filter((d) => d.id !== j.device), want = keep.map((d) => d.id).sort().join(","), got = Object.keys(j.wrapped).sort().join(",");
    if (!keep.length || want !== got) return bad("wrapped_mismatch", 409);
    const blob = b64d(j.blob); if (blob.length < 29 || blob.length > MAX_BYTES) return bad("size", 413);
    const me = await first(env, "SELECT ecdh_pub FROM devices WHERE space=? AND id=?", A.space, A.dev), rev = sp.head_rev + 1;
    const st = chunkStatements(env, A.space, rev, blob).concat([env.SYNC_DB.prepare("DELETE FROM devices WHERE space=? AND id=?").bind(A.space, j.device)]);
    for (const d of keep) st.push(env.SYNC_DB.prepare("UPDATE devices SET wrapped=?, wrapped_epoch=?, wrapper_ecdh=? WHERE space=? AND id=?").bind(String(j.wrapped[d.id]).slice(0, 400), j.epoch, me.ecdh_pub, A.space, d.id));
    st.push(env.SYNC_DB.prepare("INSERT INTO revisions(space,rev,epoch,device,ts,size) VALUES(?,?,?,?,?,?)").bind(A.space, rev, j.epoch, A.dev, now, blob.length));
    st.push(env.SYNC_DB.prepare("UPDATE spaces SET epoch=?, head_rev=?, head_ts=?, head_dev=?, last_write=?, recovery=? WHERE id=?").bind(j.epoch, rev, now, A.dev, now, j.recovery, A.space));
    st.push(env.SYNC_DB.prepare("DELETE FROM pairings WHERE space=?").bind(A.space));
    await env.SYNC_DB.batch(st);
    const olds = await all(env, "SELECT rev FROM revisions WHERE space=? AND epoch<?", A.space, j.epoch);   // les anciennes révisions sont chiffrées avec l'ancienne clé : supprimées
    for (const r of olds) await env.SYNC_DB.batch([env.SYNC_DB.prepare("DELETE FROM chunks WHERE space=? AND rev=?").bind(A.space, r.rev), env.SYNC_DB.prepare("DELETE FROM revisions WHERE space=? AND rev=?").bind(A.space, r.rev)]);
    return json({ ok: true, epoch: j.epoch, rev });
  }
  if (method === "DELETE" && route === "device" && segs[1] === "self") {   // quitter l'espace
    await run(env, "DELETE FROM devices WHERE space=? AND id=?", A.space, A.dev);
    if (!(await first(env, "SELECT id FROM devices WHERE space=?", A.space))) await deleteSpace(env, A.space);
    return json({ ok: true });
  }
  if (method === "DELETE" && route === "space") { await deleteSpace(env, A.space); return json({ ok: true }); }
  return bad("route", 404);
}
