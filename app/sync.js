/* Synchronisation entre appareils : relais chiffré de bout en bout (bêta). Fichier chargé par app/index.html.
   Partie 1 (AtelierSyncCore) : cryptographie WebCrypto et client de l'API /api/sync, sans accès à la page.
   Partie 2 : interface (activer, ajouter un appareil, envoyer, mettre à jour, appareils, récupération), après la partie 1.
   Rien ne quitte l'appareil en clair : le serveur ne reçoit que du texte chiffré avec la clé de l'espace, que seuls les appareils de la personne connaissent. */
var AtelierSyncCore = (function(){
  var enc = new TextEncoder(), dec = new TextDecoder(), S = crypto.subtle;
  function b64e(u){ var s = "", i; for(i = 0; i < u.length; i += 8192){ s += String.fromCharCode.apply(null, u.subarray(i, i + 8192)); } return btoa(s); }
  function b64d(str){ var s = atob(str), u = new Uint8Array(s.length), i; for(i = 0; i < s.length; i++){ u[i] = s.charCodeAt(i); } return u; }
  function hex(buf){ return Array.prototype.map.call(new Uint8Array(buf), function(x){ return x.toString(16).padStart(2, "0"); }).join(""); }
  function rand(n){ return crypto.getRandomValues(new Uint8Array(n)); }
  function sha256Hex(data){ return S.digest("SHA-256", typeof data === "string" ? enc.encode(data) : data).then(hex); }
  function cat(){ var parts = [].slice.call(arguments), n = parts.reduce(function(a, p){ return a + p.length; }, 0), out = new Uint8Array(n), o = 0; parts.forEach(function(p){ out.set(p, o); o += p.length; }); return out; }

  // ---- clés d'appareil : signature (ECDSA) et réception de la clé de l'espace (ECDH), privées non extractibles
  function newDeviceKeys(){
    return Promise.all([S.generateKey({ name: "ECDSA", namedCurve: "P-256" }, false, ["sign", "verify"]), S.generateKey({ name: "ECDH", namedCurve: "P-256" }, false, ["deriveBits"])]).then(function(k){
      return S.exportKey("raw", k[0].publicKey).then(function(raw){ return sha256Hex(new Uint8Array(raw)).then(function(h){ return { deviceId: h.slice(0, 32), sign: k[0], ecdh: k[1] }; }); });
    });
  }
  function pubB64(key){ return S.exportKey("raw", key).then(function(r){ return b64e(new Uint8Array(r)); }); }
  function importEcdhPub(b64){ return S.importKey("raw", b64d(b64), { name: "ECDH", namedCurve: "P-256" }, false, []); }

  // ---- requêtes signées : X-Space, X-Device, X-Ts, X-Sig
  function signedHeaders(keys, spaceId, method, path, body){
    var ts = Date.now(), data = body || new Uint8Array(0);
    return sha256Hex(data).then(function(bh){ return S.sign({ name: "ECDSA", hash: "SHA-256" }, keys.sign.privateKey, enc.encode(method + "\n" + path + "\n" + ts + "\n" + bh)); }).then(function(sig){
      return { "x-space": spaceId, "x-device": keys.deviceId, "x-ts": String(ts), "x-sig": b64e(new Uint8Array(sig)) };
    });
  }

  // ---- clé de l'espace (AES-GCM 256, extractable : elle est enveloppée pour les autres appareils) et révisions
  function newSpaceKey(){ return S.generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt", "decrypt"]); }
  function importSpaceKey(raw){ return S.importKey("raw", raw, "AES-GCM", true, ["encrypt", "decrypt"]); }
  function exportSpaceKey(k){ return S.exportKey("raw", k).then(function(r){ return new Uint8Array(r); }); }
  function aad(spaceId, epoch, rev){ return enc.encode(spaceId + "|" + epoch + "|" + rev); }
  function encryptRev(key, spaceId, epoch, rev, text){
    var iv = rand(12);
    return S.encrypt({ name: "AES-GCM", iv: iv, additionalData: aad(spaceId, epoch, rev) }, key, enc.encode(text)).then(function(ct){ return cat(iv, new Uint8Array(ct)); });
  }
  function decryptRev(key, spaceId, epoch, rev, bytes){
    return S.decrypt({ name: "AES-GCM", iv: bytes.subarray(0, 12), additionalData: aad(spaceId, epoch, rev) }, key, bytes.subarray(12)).then(function(pt){ return dec.decode(pt); });
  }
  function encText(key, text){ var iv = rand(12); return S.encrypt({ name: "AES-GCM", iv: iv }, key, enc.encode(text)).then(function(ct){ return b64e(cat(iv, new Uint8Array(ct))); }); }
  function decText(key, b64){ var u = b64d(b64); return S.decrypt({ name: "AES-GCM", iv: u.subarray(0, 12) }, key, u.subarray(12)).then(function(pt){ return dec.decode(pt); }); }

  // ---- enveloppe de la clé de l'espace pour un autre appareil : ECDH → HKDF → AES-GCM
  function wrapKdf(myEcdhPriv, theirPubB64, info){
    return importEcdhPub(theirPubB64).then(function(pub){ return S.deriveBits({ name: "ECDH", public: pub }, myEcdhPriv, 256); }).then(function(bits){
      return S.importKey("raw", bits, "HKDF", false, ["deriveKey"]);
    }).then(function(hk){ return S.deriveKey({ name: "HKDF", hash: "SHA-256", salt: enc.encode("atelier-wrap"), info: enc.encode(info) }, hk, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]); });
  }
  function wrapFor(rawKey, myEcdhPriv, theirPubB64, info){
    var iv = rand(12);
    return wrapKdf(myEcdhPriv, theirPubB64, info).then(function(k){ return S.encrypt({ name: "AES-GCM", iv: iv }, k, rawKey); }).then(function(ct){ return b64e(cat(iv, new Uint8Array(ct))); });
  }
  function unwrapFrom(wrappedB64, myEcdhPriv, theirPubB64, info){
    var u = b64d(wrappedB64);
    return wrapKdf(myEcdhPriv, theirPubB64, info).then(function(k){ return S.decrypt({ name: "AES-GCM", iv: u.subarray(0, 12) }, k, u.subarray(12)); }).then(function(pt){ return new Uint8Array(pt); });
  }

  // ---- code de récupération : 160 bits en base 32 (Crockford), par groupes de 4 caractères ; il dérive l'identifiant de l'espace, la clé de récupération et la preuve
  var B32 = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
  function formatRecoveryCode(bytes){
    var out = "", bits = 0, val = 0, i;
    for(i = 0; i < bytes.length; i++){ val = (val << 8) | bytes[i]; bits += 8; while(bits >= 5){ out += B32[(val >>> (bits - 5)) & 31]; bits -= 5; } val &= (1 << bits) - 1; }
    return out.match(/.{1,4}/g).join("-");
  }
  function parseRecoveryCode(str){
    var s = String(str).toUpperCase().replace(/[^0-9A-Z]/g, "").replace(/[IL]/g, "1").replace(/O/g, "0"), bytes = [], bits = 0, val = 0, i, c;
    if(s.length !== 32) return null;
    for(i = 0; i < s.length; i++){ c = B32.indexOf(s[i]); if(c < 0) return null; val = (val << 5) | c; bits += 5; if(bits >= 8){ bytes.push((val >>> (bits - 8)) & 255); bits -= 8; val &= (1 << bits) - 1; } }
    return new Uint8Array(bytes);
  }
  function hkdf(secret, info, len){
    return S.importKey("raw", secret, "HKDF", false, ["deriveBits"]).then(function(k){ return S.deriveBits({ name: "HKDF", hash: "SHA-256", salt: enc.encode("atelier-recovery"), info: enc.encode(info) }, k, len * 8); }).then(function(b){ return new Uint8Array(b); });
  }
  function deriveRecovery(secret){
    return Promise.all([hkdf(secret, "space", 16), hkdf(secret, "wrap", 32), hkdf(secret, "auth", 32)]).then(function(r){
      return S.importKey("raw", r[1], "AES-GCM", false, ["encrypt", "decrypt"]).then(function(rk){ return { space: hex(r[0]), recKey: rk, recAuth: hex(r[2]) }; });
    });
  }
  function wrapRecovery(recKey, rawSpaceKey){ var iv = rand(12); return S.encrypt({ name: "AES-GCM", iv: iv }, recKey, rawSpaceKey).then(function(ct){ return b64e(cat(iv, new Uint8Array(ct))); }); }
  function unwrapRecovery(recKey, b64){ var u = b64d(b64); return S.decrypt({ name: "AES-GCM", iv: u.subarray(0, 12) }, recKey, u.subarray(12)).then(function(pt){ return new Uint8Array(pt); }); }

  // ---- ce qui est transmis à un nouvel appareil : clé de l'espace (32 octets) puis secret de récupération (20 octets) ; tout appareil peut ainsi réafficher le code et renouveler la clé
  function packKeys(rawSpaceKey, recSecret){ return cat(rawSpaceKey, recSecret); }
  function unpackKeys(bytes){ return { spaceRaw: bytes.subarray(0, 32), recSecret: bytes.subarray(32, 52) }; }

  // ---- appairage : code à 8 chiffres, code de vérification à 6 chiffres affiché sur les deux appareils
  function newPairCode(){ var n = new Uint32Array(1), v; do { crypto.getRandomValues(n); v = n[0]; } while(v >= 4294967295 - (4294967295 % 100000000)); return String(v % 100000000).padStart(8, "0"); }
  function codeHash(code){ return sha256Hex("atelier-pair:" + String(code).replace(/\D/g, "")); }
  function sas(creatorEcdh, joinerEcdh, code){ return sha256Hex("sas|" + creatorEcdh + "|" + joinerEcdh + "|" + String(code).replace(/\D/g, "")).then(function(h){ return String(parseInt(h.slice(0, 8), 16) % 1000000).padStart(6, "0"); }); }
  function pairInfo(creatorEcdh, joinerEcdh){ return "pair|" + creatorEcdh + "|" + joinerEcdh; }

  // ---- appairage par QR : un secret de 128 bits est dans le lien du QR (partie après #, jamais envoyée au serveur) ; le serveur n'en voit que l'empreinte.
  //      Le nouvel appareil prouve qu'il connaît le secret (HMAC de ses clés publiques), donc l'appareil connecté sait que c'est bien lui qui a scanné, sans comparer de code ;
  //      le QR contient aussi l'empreinte de la clé de l'appareil connecté : le nouvel appareil vérifie qu'un serveur malveillant n'a pas échangé cette clé.
  function b64u(u){ return b64e(u).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); }
  function pairSecret(){ return b64u(rand(16)); }
  function secretHash(secret){ return sha256Hex("atelier-pair-secret:" + secret); }
  function fingerprint(ecdhPubB64){ return S.digest("SHA-256", b64d(ecdhPubB64)).then(function(d){ return b64u(new Uint8Array(d).subarray(0, 16)); }); }
  function pairProof(secret, joinerEcdh, joinerSign, deviceId){
    return S.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]).then(function(k){ return S.sign("HMAC", k, enc.encode("proof|" + joinerEcdh + "|" + joinerSign + "|" + deviceId)); }).then(hex);
  }
  function pairLink(origin, secret, fp){ return origin + "/app/#rejoindre=" + secret + "." + fp; }
  function parsePairLink(text){
    var m = /rejoindre=([A-Za-z0-9_-]{22})\.([A-Za-z0-9_-]{22})/.exec(String(text || ""));
    return m ? { secret: m[1], fp: m[2] } : null;
  }

  // ---- preuve de travail à la création d'un espace (limite les créations en masse)
  function leadingZeroBits(buf){ var n = 0, u = new Uint8Array(buf), i; for(i = 0; i < u.length; i++){ if(u[i] === 0){ n += 8; continue; } n += Math.clz32(u[i]) - 24; break; } return n; }
  function pow(spaceId, deviceId, bits){
    var ts = Date.now(), nonce = 0;
    function step(){
      var p = []; for(var i = 0; i < 256; i++){ p.push(S.digest("SHA-256", enc.encode(spaceId + ":" + deviceId + ":" + ts + ":" + (nonce + i)))); }
      var base = nonce; nonce += 256;
      return Promise.all(p).then(function(rs){ for(var i = 0; i < rs.length; i++){ if(leadingZeroBits(rs[i]) >= bits) return { ts: ts, nonce: base + i }; } return step(); });
    }
    return step();
  }

  // ---- client de l'API : fetch(url, init) injectable pour les tests
  function makeApi(opts){
    var f = opts.fetch || function(u, i){ return fetch(u, i); }, base = opts.base || "/api/sync";
    function call(method, path, body, extra){
      var bytes = body instanceof Uint8Array ? body : (body ? enc.encode(JSON.stringify(body)) : new Uint8Array(0)), url = base + "/" + path;
      var h = opts.keys && opts.spaceId ? signedHeaders(opts.keys, opts.spaceId, method, "/api/sync/" + path, bytes) : Promise.resolve({});
      return h.then(function(hh){
        var headers = Object.assign({}, hh, extra || {}); if(body && !(body instanceof Uint8Array)) headers["content-type"] = "application/json";
        return f(url, { method: method, headers: headers, body: bytes.length ? bytes : undefined });
      });
    }
    function json(r){ return r.json().then(function(j){ j.http = r.status; return j; }); }
    return { call: call, json: json };
  }
  return { b64e: b64e, b64d: b64d, hex: hex, rand: rand, sha256Hex: sha256Hex, newDeviceKeys: newDeviceKeys, pubB64: pubB64, signedHeaders: signedHeaders,
    newSpaceKey: newSpaceKey, importSpaceKey: importSpaceKey, exportSpaceKey: exportSpaceKey, encryptRev: encryptRev, decryptRev: decryptRev, encText: encText, decText: decText,
    packKeys: packKeys, unpackKeys: unpackKeys, wrapFor: wrapFor, unwrapFrom: unwrapFrom, formatRecoveryCode: formatRecoveryCode, parseRecoveryCode: parseRecoveryCode, deriveRecovery: deriveRecovery, wrapRecovery: wrapRecovery, unwrapRecovery: unwrapRecovery,
    pairSecret: pairSecret, secretHash: secretHash, fingerprint: fingerprint, pairProof: pairProof, pairLink: pairLink, parsePairLink: parsePairLink, newPairCode: newPairCode, codeHash: codeHash, sas: sas, pairInfo: pairInfo, pow: pow, makeApi: makeApi, POW_BITS: 14 };
})();

/* ===================== Partie 2 : interface de synchronisation ===================== */
(function(){
  if(typeof document === "undefined") return;
  var C = AtelierSyncCore;
  var SY = { cfg: null, keys: null, spaceKey: null, recSecret: null, api: null, head: null, devices: [], pending: null, avail: null, busy: false, msg: "", pair: null, timer: null, pushTimer: null, recoveryShown: null };
  var $ = function(id){ return document.getElementById(id); };
  var fr = function(ts){ return ts ? new Date(ts).toLocaleString("fr-FR", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" }) : "jamais"; };

  // ---- stockage local : réglages dans la clé « meta » (hors sauvegarde), clés cryptographiques dans IndexedDB
  function idb(){ return new Promise(function(res, rej){ var r = indexedDB.open("atelier-sync", 1); r.onupgradeneeded = function(){ r.result.createObjectStore("kv"); }; r.onsuccess = function(){ res(r.result); }; r.onerror = function(){ rej(r.error); }; }); }
  function idbGet(k){ return idb().then(function(db){ return new Promise(function(res, rej){ var q = db.transaction("kv").objectStore("kv").get(k); q.onsuccess = function(){ res(q.result); }; q.onerror = function(){ rej(q.error); }; }); }); }
  function idbPut(k, v){ return idb().then(function(db){ return new Promise(function(res, rej){ var t = db.transaction("kv", "readwrite"); t.objectStore("kv").put(v, k); t.oncomplete = res; t.onerror = function(){ rej(t.error); }; }); }); }
  window.syncWipeLocal = function(){ SY.cfg = null; SY.keys = null; SY.spaceKey = null; SY.pending = null; return new Promise(function(res){ var r = indexedDB.deleteDatabase("atelier-sync"); r.onsuccess = r.onerror = r.onblocked = function(){ res(); }; }); };
  function cfgSave(){ metaSet({ sync: SY.cfg || null }); }
  function say(t){ SY.msg = t || ""; renderCloud(); }

  async function load(){
    var m = metaGet().sync; if(!m || !m.space) return false;
    SY.cfg = m; SY.keys = await idbGet("device"); SY.spaceKey = await idbGet("spaceKey"); SY.recSecret = await idbGet("recSecret");
    if(!SY.keys || !SY.spaceKey){ SY.cfg = null; return false; }
    SY.api = C.makeApi({ keys: SY.keys, spaceId: m.space });
    return true;
  }
  async function call(method, path, body, extra){ var r = await SY.api.call(method, path, body, extra); return r; }
  async function jcall(method, path, body, extra){ var r = await call(method, path, body, extra), j = {}; try{ j = await r.json(); }catch(e){} j.http = r.status; return j; }
  function deviceDefaultName(){ var u = navigator.userAgent || ""; return /iPhone/.test(u) ? "iPhone" : /iPad/.test(u) ? "iPad" : /Android/.test(u) ? "Téléphone Android" : "Ordinateur"; }

  // ---- contenu synchronisé : toutes les personnes de l'appareil (jamais la clé d'API personnelle, qui reste hors sauvegarde)
  function localPeople(){ persist(); return state.people.map(function(p){ return { id: p.id, nom: personLabel(p), modifiedAt: p.modifiedAt || 0, data: p.data }; }); }
  function contentHash(){ return C.sha256Hex(JSON.stringify(state.people.map(function(p){ return [p.id, p.data]; }))); }
  function payloadText(){ return JSON.stringify({ app: "atelier-candidature", version: 5, people: localPeople() }); }

  // ---- activer : crée l'espace, la clé et le code de récupération
  async function enable(name){
    SY.busy = true; say("Création de l'espace chiffré…");
    try{
      var keys = await C.newDeviceKeys(), secret = C.rand(20), rec = await C.deriveRecovery(secret), spaceKey = await C.newSpaceKey(), raw = await C.exportSpaceKey(spaceKey);
      var pow = await C.pow(rec.space, keys.deviceId, C.POW_BITS);
      var anon = C.makeApi({}), r = await anon.call("POST", "space", { space: rec.space, device: keys.deviceId, signPub: await C.pubB64(keys.sign.publicKey), ecdhPub: await C.pubB64(keys.ecdh.publicKey),
        name: await C.encText(spaceKey, name), recovery: await C.wrapRecovery(rec.recKey, raw), recAuth: rec.recAuth, pow: pow });
      var j = await r.json(); if(!j.ok){ throw new Error(j.reason || "erreur"); }
      await idbPut("device", keys); await idbPut("spaceKey", spaceKey); await idbPut("recSecret", secret);
      SY.cfg = { space: rec.space, device: keys.deviceId, name: name, epoch: 1, rev: 0, lastHash: "", lastSentAt: 0 }; cfgSave();
      SY.keys = keys; SY.spaceKey = spaceKey; SY.recSecret = secret; SY.api = C.makeApi({ keys: keys, spaceId: rec.space });
      SY.recoveryShown = C.formatRecoveryCode(secret);
      await push(true); await check();
      say("");
    }catch(e){ say("Activation impossible : " + (e.message === "pow" ? "preuve de travail refusée" : e.message) + "."); }
    SY.busy = false; renderCloud();
  }

  // ---- envoyer
  async function push(manual){
    if(!SY.cfg || SY.pushing) return; SY.pushing = true;
    try{
      var h = await contentHash();
      if(!manual && h === SY.cfg.lastHash){ SY.pushing = false; return; }
      var text = payloadText(), rev = SY.cfg.rev + 1, bytes = await C.encryptRev(SY.spaceKey, SY.cfg.space, SY.cfg.epoch, rev, text);
      if(bytes.length > 8 * 1024 * 1024){ say("Tes données dépassent 8 Mo : retire une grande photo avant d'envoyer."); SY.pushing = false; return; }
      var j = await jcall("PUT", "rev", bytes, { "if-match": String(SY.cfg.rev), "x-epoch": String(SY.cfg.epoch) });
      if(j.http === 409 && j.reason === "conflict"){ SY.pushing = false; await pull(true); return; }
      if(j.http === 409 && j.reason === "epoch"){ SY.pushing = false; await syncKeys(); return push(manual); }
      if(j.http === 401){ SY.pushing = false; return authFailed(j); }
      if(j.http === 429){ SY.pushing = false; setTimeout(function(){ push(manual); }, 6000); return; }
      if(!j.ok){ say("Envoi impossible : " + (j.reason || "erreur") + "."); SY.pushing = false; return; }
      SY.cfg.rev = j.rev; SY.cfg.lastHash = h; SY.cfg.lastSentAt = j.ts; cfgSave(); SY.pending = null; SY.msg = "Envoyé à " + fr(j.ts) + ".";
    }catch(e){ SY.msg = "Hors ligne : l'envoi aura lieu au prochain essai."; }
    SY.pushing = false; renderCloud(); renderHomeStrip();
  }
  function schedulePush(){ if(!SY.cfg) return; clearTimeout(SY.pushTimer); SY.pushTimer = setTimeout(function(){ push(false); }, 30000); }
  var _persist = window.persist; window.persist = function(){ _persist.apply(this, arguments); schedulePush(); };

  // ---- vérifier s'il existe une version plus récente
  function authFailed(j){
    if(j && j.now && Math.abs(j.now - Date.now()) > 90000){ SY.msg = "L'horloge de cet appareil est décalée de plus de 90 secondes : corrige l'heure puis réessaie."; renderCloud(); return; }
    window.syncWipeLocal().then(function(){ metaSet({ sync: null }); SY.msg = "Cet appareil a été retiré de l'espace de synchronisation (ou l'espace a été supprimé). Les données déjà présentes ici restent en place."; renderCloud(); renderHomeStrip(); });
  }
  async function decryptNames(list){
    var out = [];
    for(var i = 0; i < list.length; i++){ var d = list[i], n = ""; try{ n = d.name ? await C.decText(SY.spaceKey, d.name) : ""; }catch(e){ n = "Appareil"; } out.push({ id: d.id, ecdh: d.ecdh, name: n || "Appareil", added: d.added, lastSeen: d.lastSeen, me: d.id === SY.cfg.device }); }
    return out;
  }
  async function check(){
    if(!SY.cfg || SY.checking) return; SY.checking = true;
    try{
      var j = await jcall("GET", "head");
      if(j.http === 401){ SY.checking = false; return authFailed(j); }
      if(!j.ok){ SY.checking = false; return; }
      SY.head = j;
      if(j.epoch > SY.cfg.epoch) await syncKeys();
      SY.devices = await decryptNames(j.devices);
      var names = {}; SY.devices.forEach(function(d){ names[d.id] = d.name; });
      if(j.rev > SY.cfg.rev){
        if(j.device === SY.cfg.device){ SY.cfg.rev = j.rev; cfgSave(); }
        else if(SY.cfg.ignoredRev !== j.rev){ SY.pending = { rev: j.rev, device: names[j.device] || "un autre appareil", ts: j.ts }; }
      } else { SY.pending = null; }
    }catch(e){ /* hors ligne : on réessaiera */ }
    SY.checking = false; renderCloud(); renderHomeStrip();
  }
  // nouvelle clé d'espace (après une révocation) : récupérée auprès du serveur, enveloppée pour cet appareil
  async function syncKeys(){
    var k = await jcall("GET", "key"); if(!k.ok) return false;
    var pk = C.unpackKeys(await C.unwrapFrom(k.wrapped, SY.keys.ecdh.privateKey, k.wrapperEcdh, C.pairInfo(k.wrapperEcdh, await C.pubB64(SY.keys.ecdh.publicKey))));
    SY.spaceKey = await C.importSpaceKey(pk.spaceRaw); SY.recSecret = pk.recSecret; await idbPut("spaceKey", SY.spaceKey); await idbPut("recSecret", SY.recSecret);
    SY.cfg.epoch = k.epoch; cfgSave(); return true;
  }

  // ---- mettre à jour : télécharger, fusionner sans doublon, renvoyer seulement s'il y avait des changements locaux non envoyés
  function emptyData(d){ d = d || {}; var L = d.library || {}; return !((L.experiences || []).length || (L.formations || []).length || (L.competences || []).length || (L.sections || []).length || (d.profils || []).length || (d.candidatures || []).length); }
  function mergeIncoming(people){
    persist();
    var changed = false;
    if(people.length && state.people.every(function(p){ return emptyData(p.data); })){   // appareil vide : on adopte les personnes reçues, sans laisser de personne vide
      state.people = []; people.forEach(function(ip){ state.people.push({ id: ip.id, nom: ip.nom || "", data: ip.data, modifiedAt: ip.modifiedAt || Date.now(), _h: "" }); });
      loadPerson(state.people[0].id); syncPersonUI(); persist(); return true;
    }
    people.forEach(function(ip){
      var local = state.people.find(function(x){ return x.id === ip.id; });
      if(!local){ state.people.push({ id: ip.id, nom: ip.nom || "", data: ip.data, modifiedAt: ip.modifiedAt || Date.now(), _h: "" }); changed = true; }
      else if(JSON.stringify(local.data) !== JSON.stringify(ip.data)){ local.data = mergePersonData(local, ip); local.modifiedAt = Date.now(); local._h = ""; changed = true; }
    });
    if(changed){ loadPerson(state.currentPersonId); syncPersonUI(); persist(); }
    return changed;
  }
  async function pull(afterConflict){
    if(!SY.cfg) return; SY.busy = true; renderCloud();
    try{
      var r = await call("GET", "rev/head");
      if(r.status === 401){ SY.busy = false; return authFailed(await r.json().catch(function(){ return {}; })); }
      if(!r.ok){ SY.busy = false; say("Mise à jour impossible."); return; }
      var epoch = Number(r.headers.get("x-epoch")), rev = Number(r.headers.get("x-rev"));
      if(epoch > SY.cfg.epoch) await syncKeys();
      var text = await C.decryptRev(SY.spaceKey, SY.cfg.space, epoch, rev, new Uint8Array(await r.arrayBuffer())), data = JSON.parse(text);
      var wasEmpty = state.people.every(function(p){ return emptyData(p.data); }), before = await contentHash(), localEdits = !wasEmpty && before !== SY.cfg.lastHash;   // appareil vide : on adopte, on ne renvoie rien
      mergeIncoming(data.people || []);
      SY.cfg.rev = rev; SY.cfg.lastHash = await contentHash(); SY.pending = null; SY.cfg.ignoredRev = 0; cfgSave();
      SY.msg = "Mis à jour avec la version de " + fr(Number(r.headers.get("x-ts")) || Date.now()) + ".";
      SY.busy = false; renderCloud(); renderHomeStrip();
      if(localEdits || afterConflict){ SY.cfg.lastHash = ""; await push(true); }   // des changements locaux existaient : on renvoie la version fusionnée
    }catch(e){ SY.busy = false; say("Mise à jour impossible : " + (e && e.message === "Failed to fetch" ? "hors ligne" : "les données reçues n'ont pas pu être lues") + "."); }
  }

  // ---- ajouter un appareil (côté appareil déjà connecté)
  async function addDevice(){
    stopPair();
    var code = C.newPairCode(), pairId = C.hex(C.rand(16)), ch = await C.codeHash(code), secret = C.pairSecret(), myFp = await C.fingerprint(await C.pubB64(SY.keys.ecdh.publicKey));
    var j = await jcall("POST", "pair/start", { pairId: pairId, codeHash: ch, secretHash: await C.secretHash(secret) });
    if(!j.ok){ say(j.reason === "devices_max" ? "Dix appareils au plus." : "Impossible de démarrer l'ajout : " + (j.reason || "erreur") + "."); return; }
    SY.pair = { role: "creator", code: code, secret: secret, link: C.pairLink(location.origin, secret, myFp), pairId: pairId, expires: j.expires, status: "open", joiner: null };
    SY.pair.poll = setInterval(pollCreator, 2000); renderCloud(); drawQr();
  }
  async function pollCreator(){
    var P = SY.pair; if(!P || P.role !== "creator") return;
    if(Date.now() > P.expires){ stopPair(); say("Le code a expiré : recommence."); return; }
    var j = await jcall("GET", "pair/" + P.pairId); if(!j.ok) return;
    if(j.status === "joined" && !P.joiner){
      P.joiner = j.joiner;
      if(j.joiner.proof){   // venu du QR : la preuve (HMAC avec le secret du QR) authentifie l'appareil, pas de code à comparer
        P.verified = (await C.pairProof(P.secret, j.joiner.ecdh, j.joiner.sign, j.joiner.id)) === j.joiner.proof;
        if(!P.verified){ await jcall("POST", "pair/deny", { pairId: P.pairId }); stopPair(); say("La demande ne correspond pas au QR affiché : elle a été refusée."); return; }
      } else { P.sas = await C.sas(await C.pubB64(SY.keys.ecdh.publicKey), j.joiner.ecdh, P.code); }
      renderCloud(); drawQr();
    }
  }
  async function approve(){
    var P = SY.pair; if(!P || !P.joiner) return;
    var myE = await C.pubB64(SY.keys.ecdh.publicKey), wrapped = await C.wrapFor(C.packKeys(await C.exportSpaceKey(SY.spaceKey), SY.recSecret), SY.keys.ecdh.privateKey, P.joiner.ecdh, C.pairInfo(myE, P.joiner.ecdh));
    var j = await jcall("POST", "pair/approve", { pairId: P.pairId, wrapped: wrapped, nameEnc: await C.encText(SY.spaceKey, P.joiner.name || "Appareil") });
    var nm = P.joiner.name; stopPair(); say(j.ok ? "« " + nm + " » est autorisé. Il récupère tes données." : "Autorisation impossible : " + (j.reason || "erreur") + "."); check();
  }
  async function deny(){ var P = SY.pair; if(P && P.role === "creator") await jcall("POST", "pair/deny", { pairId: P.pairId }); stopPair(); renderCloud(); }
  function stopPair(){ if(SY.pair && SY.pair.poll) clearInterval(SY.pair.poll); SY.pair = null; }

  // ---- rejoindre un espace (côté nouvel appareil)
  async function join(code, name){
    code = String(code).replace(/\D/g, ""); if(code.length !== 8){ say("Le code comporte 8 chiffres."); return; }
    SY.busy = true; say("Connexion…");
    try{
      var keys = await C.newDeviceKeys(), anon = C.makeApi({}), ch = await C.codeHash(code), myE = await C.pubB64(keys.ecdh.publicKey);
      var r = await anon.call("POST", "pair/join", { codeHash: ch, device: keys.deviceId, signPub: await C.pubB64(keys.sign.publicKey), ecdhPub: myE, name: name }), j = await r.json();
      if(!j.ok){ SY.busy = false; say(r.status === 429 ? "Trop d'essais : attends quelques minutes." : "Code inconnu ou expiré."); return; }
      SY.pair = { role: "joiner", code: code, pairId: j.pairId, keys: keys, name: name, myE: myE, creatorE: j.creatorEcdh, expires: j.expires, sas: await C.sas(j.creatorEcdh, myE, code), ch: ch, hashKey: "codeHash" };
      SY.pair.poll = setInterval(pollJoiner, 2000); SY.busy = false; say("");
    }catch(e){ SY.busy = false; say("Connexion impossible : " + e.message + "."); }
  }
  async function pollJoiner(){
    var P = SY.pair; if(!P || P.role !== "joiner") return;
    if(Date.now() > P.expires){ stopPair(); say("Le code a expiré : demande-en un nouveau."); return; }
    var body = { pairId: P.pairId }; body[P.hashKey || "codeHash"] = P.ch;
    var r = await C.makeApi({}).call("POST", "pair/poll", body), j = await r.json().catch(function(){ return {}; });
    if(r.status === 404){ stopPair(); say("La demande a été refusée ou a expiré."); return; }
    if(j.status !== "approved") return;
    clearInterval(P.poll);
    try{
      var pk = C.unpackKeys(await C.unwrapFrom(j.wrapped, P.keys.ecdh.privateKey, j.creatorEcdh, C.pairInfo(j.creatorEcdh, P.myE)));
      var spaceKey = await C.importSpaceKey(pk.spaceRaw);
      await idbPut("device", P.keys); await idbPut("spaceKey", spaceKey); await idbPut("recSecret", pk.recSecret);
      SY.cfg = { space: j.space, device: P.keys.deviceId, name: P.name, epoch: j.epoch, rev: 0, lastHash: "", lastSentAt: 0 }; cfgSave();
      SY.keys = P.keys; SY.spaceKey = spaceKey; SY.recSecret = pk.recSecret; SY.api = C.makeApi({ keys: P.keys, spaceId: j.space });
      SY.pair = null; say("Appareil ajouté. Récupération de tes données…"); await pull(false); await check();
    }catch(e){ stopPair(); say("L'autorisation a été reçue mais n'a pas pu être lue : recommence."); }
  }

  // ---- rejoindre en scannant le QR (lien ou caméra de l'appli)
  async function joinWithSecret(inv, name){
    if(SY.cfg){ say("Cet appareil est déjà connecté à un espace : quitte-le d'abord pour en rejoindre un autre."); return; }
    SY.busy = true; SY.invite = null; say("Connexion…");
    try{
      var keys = await C.newDeviceKeys(), anon = C.makeApi({}), sh = await C.secretHash(inv.secret), myE = await C.pubB64(keys.ecdh.publicKey), mySign = await C.pubB64(keys.sign.publicKey);
      var proof = await C.pairProof(inv.secret, myE, mySign, keys.deviceId);
      var r = await anon.call("POST", "pair/join", { secretHash: sh, device: keys.deviceId, signPub: mySign, ecdhPub: myE, name: name, proof: proof }), j = await r.json();
      if(!j.ok){ SY.busy = false; say(r.status === 429 ? "Trop d'essais : attends quelques minutes." : "Ce QR est inconnu ou expiré : demande-en un nouveau sur l'autre appareil."); return; }
      if(await C.fingerprint(j.creatorEcdh) !== inv.fp){ SY.busy = false; say("Le QR ne correspond pas à l'appareil contacté : connexion interrompue par sécurité."); return; }
      SY.pair = { role: "joiner", viaQr: true, pairId: j.pairId, keys: keys, name: name, myE: myE, creatorE: j.creatorEcdh, expires: j.expires, ch: sh, hashKey: "secretHash" };
      SY.pair.poll = setInterval(pollJoiner, 2000); SY.busy = false; say("");
    }catch(e){ SY.busy = false; say("Connexion impossible : " + e.message + "."); }
  }
  // scanner de l'appli : BarcodeDetector s'il existe, sinon jsQR (chargé à la demande)
  function loadScript(src){ return new Promise(function(res, rej){ var s = document.createElement("script"); s.src = src; s.onload = res; s.onerror = rej; document.head.appendChild(s); }); }
  function stopScan(){ var sc = SY.scan; if(!sc) return; sc.stop = true; if(sc.stream) sc.stream.getTracks().forEach(function(t){ t.stop(); }); SY.scan = null; }
  async function startScan(){
    stopScan(); SY.scan = { stop: false }; renderCloud(true);
    var sc = SY.scan, video = $("sy-video"), canvas = document.createElement("canvas"), ctx = canvas.getContext("2d", { willReadFrequently: true });
    try{
      if(!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error("caméra indisponible");
      sc.stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false });
      video.srcObject = sc.stream; video.setAttribute("playsinline", "true"); await video.play();
      var detector = null; if("BarcodeDetector" in window){ try{ detector = new BarcodeDetector({ formats: ["qr_code"] }); }catch(e){} }
      if(!detector && typeof window.jsQR !== "function") await loadScript(new URL("../vendor/jsQR.js", location.href).href);
      var tick = async function(){
        if(sc.stop || SY.scan !== sc) return;
        var text = "";
        if(video.readyState >= 2 && video.videoWidth){
          try{
            if(detector){ var codes = await detector.detect(video); if(codes.length) text = codes[0].rawValue; }
            else { canvas.width = video.videoWidth; canvas.height = video.videoHeight; ctx.drawImage(video, 0, 0); var im = ctx.getImageData(0, 0, canvas.width, canvas.height), q = window.jsQR(im.data, im.width, im.height); if(q) text = q.data; }
          }catch(e){}
        }
        var inv = C.parsePairLink(text);
        if(inv){ stopScan(); SY.invite = inv; await joinWithSecret(inv, deviceDefaultName()); renderCloud(true); return; }
        setTimeout(tick, 250);
      };
      tick();
    }catch(e){ stopScan(); say(e && e.name === "NotAllowedError" ? "L'accès à la caméra est refusé : autorise-le dans les réglages du navigateur, ou saisis le code à 8 chiffres." : "Caméra indisponible : saisis le code à 8 chiffres."); }
  }
  function drawQr(){
    var box = $("sy-qr"); if(!box || !SY.pair || SY.pair.role !== "creator") return;
    var go = function(){ try{ var q = window.qrcode(0, "M"); q.addData(SY.pair.link); q.make(); box.innerHTML = q.createSvgTag({ cellSize: 4, margin: 4, scalable: true, alt: "QR code pour ajouter un appareil" }); }catch(e){ box.textContent = ""; } };
    if(typeof window.qrcode === "function") go(); else loadScript(new URL("../vendor/qrcode.js", location.href).href).then(go, function(){});
  }

  // ---- récupération avec le code (tous les appareils perdus)
  async function recover(codeStr, name){
    SY.recOpen = true;
    var secret = C.parseRecoveryCode(codeStr); if(!secret){ say("Ce code de récupération n'est pas valide (32 caractères)."); return; }
    SY.busy = true; say("Récupération…");
    try{
      var rec = await C.deriveRecovery(secret), keys = await C.newDeviceKeys(), spaceKeyTmp = null;
      var r = await C.makeApi({}).call("POST", "recover", { space: rec.space, recAuth: rec.recAuth, device: keys.deviceId, signPub: await C.pubB64(keys.sign.publicKey), ecdhPub: await C.pubB64(keys.ecdh.publicKey), name: "" }), j = await r.json();
      if(!j.ok){ SY.busy = false; say(r.status === 429 ? "Trop d'essais : attends quelques minutes." : "Aucun espace ne correspond à ce code."); return; }
      var spaceKey = await C.importSpaceKey(await C.unwrapRecovery(rec.recKey, j.recovery));
      await idbPut("device", keys); await idbPut("spaceKey", spaceKey); await idbPut("recSecret", secret);
      SY.cfg = { space: rec.space, device: keys.deviceId, name: name, epoch: j.epoch, rev: 0, lastHash: "", lastSentAt: 0 }; cfgSave();
      SY.keys = keys; SY.spaceKey = spaceKey; SY.recSecret = secret; SY.api = C.makeApi({ keys: keys, spaceId: rec.space });
      await jcall("PUT", "device/" + keys.deviceId, { nameEnc: await C.encText(spaceKey, name) });
      SY.busy = false; say("Espace retrouvé. Récupération de tes données…"); await pull(false); await check();
    }catch(e){ SY.busy = false; say("Récupération impossible : le code ne déchiffre pas cet espace."); }
  }

  // ---- appareils : renommer, révoquer (nouvelle clé), quitter, supprimer l'espace
  async function renameDevice(id, name){ var j = await jcall("PUT", "device/" + id, { nameEnc: await C.encText(SY.spaceKey, name) }); if(j.ok){ if(id === SY.cfg.device){ SY.cfg.name = name; cfgSave(); } await check(); } }
  async function revoke(id){
    SY.busy = true; say("Révocation : nouvelle clé en cours…");
    try{
      var h = await jcall("GET", "head"); if(!h.ok) throw new Error("serveur");
      var r = await call("GET", "rev/head"), plain = await C.decryptRev(SY.spaceKey, SY.cfg.space, Number(r.headers.get("x-epoch")), Number(r.headers.get("x-rev")), new Uint8Array(await r.arrayBuffer()));
      var newKey = await C.newSpaceKey(), newRaw = await C.exportSpaceKey(newKey), epoch = h.epoch + 1, myE = await C.pubB64(SY.keys.ecdh.publicKey), wrapped = {};
      var payload = C.packKeys(newRaw, SY.recSecret);
      for(var i = 0; i < h.devices.length; i++){ var d = h.devices[i]; if(d.id !== id) wrapped[d.id] = await C.wrapFor(payload, SY.keys.ecdh.privateKey, d.ecdh, C.pairInfo(myE, d.ecdh)); }
      var rec = await C.deriveRecovery(SY.recSecret);
      var blob = C.b64e(await C.encryptRev(newKey, SY.cfg.space, epoch, h.rev + 1, plain));
      var j = await jcall("POST", "revoke", { device: id, epoch: epoch, blob: blob, recovery: await C.wrapRecovery(rec.recKey, newRaw), wrapped: wrapped });
      if(!j.ok) throw new Error(j.reason || "refusé");
      SY.spaceKey = newKey; await idbPut("spaceKey", newKey); SY.cfg.epoch = epoch; SY.cfg.rev = j.rev; cfgSave();
      SY.busy = false; say("Appareil révoqué. La clé de l'espace a été renouvelée : il ne peut plus rien lire ni envoyer."); await check();
    }catch(e){ SY.busy = false; say("Révocation impossible : " + e.message + "."); }
  }
  async function leave(){ await jcall("DELETE", "device/self"); await window.syncWipeLocal(); metaSet({ sync: null }); say("Cet appareil a quitté l'espace. Tes données restent ici."); renderHomeStrip(); }
  async function destroy(){ await jcall("DELETE", "space"); await window.syncWipeLocal(); metaSet({ sync: null }); say("L'espace et toutes ses copies chiffrées sont supprimés du serveur. Tes données restent sur tes appareils."); renderHomeStrip(); }

  // ---- interface
  async function availability(){
    if(SY.avail !== null) return SY.avail;
    if(location.protocol === "file:" || (window.claude && typeof window.claude.use === "function")){ SY.avail = false; return false; }
    try{ var r = await fetch("/api/sync/ping"), j = await r.json().catch(function(){ return {}; }); SY.avail = !!(r.ok && j.enabled); }catch(e){ SY.avail = false; }
    return SY.avail;
  }
  function esc2(t){ return esc(String(t)); }
  function renderCloud(force){
    var box = $("sync-cloud"); if(!box) return;
    if(SY.scan && !force) return;   // la caméra est ouverte : on ne réaffiche pas la boîte (le flux vidéo serait coupé)
    if(!SY.avail && !SY.cfg){ box.innerHTML = SY.avail === null ? '<p class="hint">Vérification…</p>' : '<p class="hint">La synchronisation entre appareils n\'est pas activée sur ce site.</p>'; return; }
    var keep = {}; box.querySelectorAll("input[id^='sy-']").forEach(function(i){ keep[i.id] = i.value; });   // les champs saisis survivent à un nouvel affichage
    var h = '<p class="hint" style="margin:0 0 8px;">Bêta. Tes données sont chiffrées sur l\'appareil avant l\'envoi : le relais ne voit que du texte chiffré, sans compte ni e-mail. ' + (SY.msg ? '<br><strong>' + esc2(SY.msg) + '</strong>' : '') + '</p>';
    var P = SY.pair;
    if(P && P.role === "creator"){
      h += '<div class="exp-block"><strong>Ajouter un appareil</strong><p style="margin:6px 0;">Sur le nouvel appareil, ouvre l\'atelier, puis « Sauvegarde · autre appareil » et <strong>« Scanner le QR »</strong> (ou scanne ce QR avec l\'appareil photo du téléphone). Valable 10 minutes.</p><div id="sy-qr" style="width:200px;max-width:100%;margin:6px 0;"></div><p class="hint" style="margin:6px 0 2px;">Sans caméra : saisis ce code sur le nouvel appareil.</p><p style="font:700 24px/1.2 var(--font-mono,monospace);letter-spacing:.15em;margin:0 0 6px;">' + esc2(P.code.slice(0, 4) + " " + P.code.slice(4)) + '</p>' +
        (P.joiner && P.verified ? '<p><strong>« ' + esc2(P.joiner.name || "Appareil") + ' » a scanné le QR.</strong><br><span class="hint">Il est authentifié par le QR : aucun code à comparer.</span></p><div class="toolbar-row"><button class="btn btn-primary btn-sm" data-sy="approve" type="button">Autoriser cet appareil</button><button class="btn btn-ghost btn-sm" data-sy="deny" type="button">Refuser</button></div>'
          : P.joiner ? '<p><strong>« ' + esc2(P.joiner.name || "Appareil") + ' » demande l\'accès.</strong><br>Code de vérification : <strong style="font-size:20px;letter-spacing:.1em;">' + esc2(P.sas.slice(0, 3) + " " + P.sas.slice(3)) + '</strong><br><span class="hint">Il doit afficher le même code sur son écran. Si les codes diffèrent, refuse.</span></p><div class="toolbar-row"><button class="btn btn-primary btn-sm" data-sy="approve" type="button">Les codes sont identiques : autoriser</button><button class="btn btn-ghost btn-sm" data-sy="deny" type="button">Refuser</button></div>'
          : '<p class="hint">En attente de l\'autre appareil…</p><button class="btn btn-ghost btn-sm" data-sy="deny" type="button">Annuler</button>') + '</div>';
    } else if(P && P.role === "joiner"){
      h += P.viaQr ? '<div class="exp-block"><strong>QR scanné</strong><p style="margin:6px 0;">En attente de l\'autorisation sur l\'appareil déjà connecté : il suffit d\'y toucher « Autoriser cet appareil ».</p><button class="btn btn-ghost btn-sm" data-sy="deny" type="button">Annuler</button></div>'
        : '<div class="exp-block"><strong>Autorisation en attente</strong><p style="margin:6px 0;">Code de vérification : <strong style="font-size:22px;letter-spacing:.1em;">' + esc2(P.sas.slice(0, 3) + " " + P.sas.slice(3)) + '</strong></p><p class="hint">Sur l\'appareil déjà connecté, vérifie que le même code s\'affiche, puis clique « autoriser ». Si les codes diffèrent, ne continue pas.</p><button class="btn btn-ghost btn-sm" data-sy="deny" type="button">Annuler</button></div>';
    } else if(SY.cfg){
      h += '<p class="hint" style="margin:0 0 6px;">Cet appareil : <strong>' + esc2(SY.cfg.name || "Appareil") + '</strong> · dernier envoi : ' + esc2(fr(SY.cfg.lastSentAt)) + '</p>';
      if(SY.pending) h += '<div class="strip" role="status" style="margin:6px 0;"><span class="strip-text"><strong>Version plus récente</strong> depuis ' + esc2(SY.pending.device) + ', ' + esc2(fr(SY.pending.ts)) + '.</span><button class="btn btn-primary btn-sm" data-sy="pull" type="button">Mettre à jour</button></div>';
      h += '<div class="toolbar-row"><button class="btn btn-sm" data-sy="send" type="button"' + (SY.busy ? " disabled" : "") + '>Envoyer maintenant</button><button class="btn btn-sm" data-sy="pull" type="button"' + (SY.busy ? " disabled" : "") + '>Vérifier et mettre à jour</button><button class="btn btn-primary btn-sm" data-sy="add" type="button">Ajouter un appareil</button></div>';
      h += '<span class="eyebrow" style="display:block;margin-top:12px;">Appareils</span>';
      h += SY.devices.length ? SY.devices.map(function(d){ return '<div class="exp-block"><div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;"><input type="text" value="' + esc2(d.name) + '" maxlength="40" data-sy-name="' + esc2(d.id) + '" aria-label="Nom de l\'appareil" style="max-width:220px;">' + (d.me ? '<span class="tier-pill success">cet appareil</span>' : '<button class="btn btn-ghost btn-sm" type="button" data-sy-revoke="' + esc2(d.id) + '">Révoquer</button>') + '</div><p class="hint" style="margin:4px 0 0;">Ajouté le ' + esc2(fr(d.added)) + ' · vu le ' + esc2(fr(d.lastSeen)) + '</p></div>'; }).join("") : '<p class="hint">Liste en cours de chargement…</p>';
      h += '<p class="hint" style="margin:8px 0;">Révoquer un appareil renouvelle la clé : il ne lit ni n\'envoie plus rien. Les données qu\'il a déjà reçues restent sur lui.</p>';
      h += '<div class="toolbar-row"><button class="btn btn-ghost btn-sm" data-sy="code" type="button">Afficher mon code de récupération</button><button class="btn btn-ghost btn-sm" data-sy="leave" type="button">Quitter cet espace</button><button class="btn btn-ghost btn-sm" data-sy="destroy" type="button">Supprimer mon espace</button></div>';
      if(SY.recoveryShown) h += '<div class="exp-block"><strong>Code de récupération</strong><p style="font:700 18px/1.4 var(--font-mono,monospace);margin:6px 0;word-break:break-all;">' + esc2(SY.recoveryShown) + '</p><p class="hint">Note-le sur papier, hors de cet appareil. Il permet de retrouver tes données si tu perds tous tes appareils ; sans lui et sans appareil, personne ne peut les récupérer, pas même l\'atelier.</p><button class="btn btn-ghost btn-sm" data-sy="codeok" type="button">C\'est noté</button></div>';
    } else {
      h += '<div class="field"><label for="sy-name">Nom de cet appareil</label><input type="text" id="sy-name" maxlength="40" value="' + esc2(deviceDefaultName()) + '"></div>' +
        '<div class="toolbar-row"><button class="btn btn-primary btn-sm" data-sy="enable" type="button"' + (SY.busy ? " disabled" : "") + '>Activer la synchronisation</button></div>' +
        (SY.invite ? '<div class="exp-block"><strong>QR lu</strong><p style="margin:6px 0;">Cet appareil va rejoindre ton espace de synchronisation.</p><div class="field"><label for="sy-qrname">Nom de cet appareil</label><input type="text" id="sy-qrname" maxlength="40" value="' + esc2(deviceDefaultName()) + '"></div><div class="toolbar-row"><button class="btn btn-primary btn-sm" data-sy="joinqr" type="button">Rejoindre mon espace</button></div></div>' : '') +
        '<span class="eyebrow" style="display:block;margin-top:12px;">Rejoindre un espace existant</span>' +
        (SY.scan ? '<div class="exp-block"><video id="sy-video" muted playsinline style="width:100%;max-width:320px;border-radius:8px;background:#000;"></video><p class="hint" style="margin:6px 0;">Place le QR affiché sur l\'autre appareil devant la caméra.</p><button class="btn btn-ghost btn-sm" data-sy="scanstop" type="button">Arrêter</button></div>'
          : '<div class="toolbar-row" style="margin-bottom:8px;"><button class="btn btn-primary btn-sm" data-sy="scan" type="button"' + (SY.busy ? " disabled" : "") + '>Scanner le QR</button></div><p class="hint" style="margin:0 0 6px;">Sur iPhone, si tu as installé l\'atelier sur l\'écran d\'accueil, ouvre-le par son icône avant de scanner : le lien lu par l\'appareil photo s\'ouvre dans Safari, dont les données sont séparées de l\'appli installée.</p><p class="hint" style="margin:0 0 6px;">Sans caméra, saisis le code à 8 chiffres :</p>') +
        '<div class="row2"><div class="field"><label for="sy-code">Code à 8 chiffres (affiché sur l\'autre appareil)</label><input type="text" id="sy-code" inputmode="numeric" maxlength="9" placeholder="1234 5678"></div><div class="field"><label for="sy-jname">Nom de cet appareil</label><input type="text" id="sy-jname" maxlength="40" value="' + esc2(deviceDefaultName()) + '"></div></div>' +
        '<div class="toolbar-row"><button class="btn btn-sm" data-sy="join" type="button"' + (SY.busy ? " disabled" : "") + '>Rejoindre mon espace</button></div>' +
        '<details' + (SY.recOpen ? " open" : "") + ' style="margin-top:10px;"><summary class="hint" style="cursor:pointer;">J\'ai perdu mes appareils : utiliser mon code de récupération</summary><div class="field" style="margin-top:8px;"><label for="sy-rec">Code de récupération (32 caractères)</label><input type="text" id="sy-rec" placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX"></div><div class="toolbar-row"><button class="btn btn-sm" data-sy="recover" type="button"' + (SY.busy ? " disabled" : "") + '>Retrouver mon espace</button></div></details>';
    }
    box.innerHTML = h;
    Object.keys(keep).forEach(function(id){ var e = $(id); if(e && keep[id] && !e.value) e.value = keep[id]; });
    box.querySelectorAll("[data-sy]").forEach(function(b){ b.addEventListener("click", function(){ onAction(b.getAttribute("data-sy")); }); });
    if(SY.pair && SY.pair.role === "creator") drawQr();
    box.querySelectorAll("[data-sy-name]").forEach(function(i){ i.addEventListener("change", function(){ renameDevice(i.getAttribute("data-sy-name"), i.value.trim() || "Appareil"); }); });
    box.querySelectorAll("[data-sy-revoke]").forEach(function(b){ b.addEventListener("click", function(){ var d = SY.devices.find(function(x){ return x.id === b.getAttribute("data-sy-revoke"); }); if(confirm("Révoquer « " + (d ? d.name : "cet appareil") + " » ? Il ne pourra plus lire ni envoyer de données ; la clé de l'espace sera renouvelée.")) revoke(d.id); }); });
  }
  function onAction(a){
    var v = function(id){ var e = $(id); return e ? e.value.trim() : ""; };
    if(a === "enable") enable(v("sy-name") || deviceDefaultName());
    else if(a === "scan") startScan();
    else if(a === "scanstop"){ stopScan(); renderCloud(true); }
    else if(a === "joinqr") joinWithSecret(SY.invite, v("sy-qrname") || deviceDefaultName());
    else if(a === "join") join(v("sy-code"), v("sy-jname") || deviceDefaultName());
    else if(a === "recover") recover(v("sy-rec"), v("sy-jname") || deviceDefaultName());
    else if(a === "send") push(true);
    else if(a === "pull") pull(false);
    else if(a === "add") addDevice();
    else if(a === "approve") approve();
    else if(a === "deny") deny();
    else if(a === "code"){ SY.recoveryShown = SY.recSecret ? C.formatRecoveryCode(SY.recSecret) : null; renderCloud(); }
    else if(a === "codeok"){ SY.recoveryShown = null; renderCloud(); }
    else if(a === "leave"){ if(confirm("Quitter l'espace sur cet appareil ? Tes données restent ici, mais elles ne seront plus synchronisées.")) leave(); }
    else if(a === "destroy"){ if(confirm("Supprimer l'espace ? Toutes les copies chiffrées sont effacées du serveur et tous tes appareils cessent de se synchroniser. Tes données restent sur chaque appareil.")) destroy(); }
  }

  // ---- bandeau d'accueil : version plus récente
  window.syncStripHtml = function(){
    if(!SY.cfg || !SY.pending) return "";
    return '<div class="strip" role="status"><span class="strip-text"><strong>Version plus récente</strong> depuis ' + esc2(SY.pending.device) + ', ' + esc2(fr(SY.pending.ts)) + '.</span><button class="btn btn-sm btn-primary" type="button" data-sy-pull="1">Mettre à jour</button><button class="btn btn-ghost btn-sm" type="button" data-sy-ignore="1">Ignorer</button></div>';
  };
  window.syncBindStrip = function(box){
    box.querySelectorAll("[data-sy-pull]").forEach(function(b){ b.addEventListener("click", function(){ pull(false); }); });
    box.querySelectorAll("[data-sy-ignore]").forEach(function(b){ b.addEventListener("click", function(){ SY.cfg.ignoredRev = SY.pending.rev; cfgSave(); SY.pending = null; renderHomeStrip(); }); });
  };
  window.syncOpen = function(){ availability().then(function(){ renderCloud(); if(SY.cfg) check(); }); };
  // lien du QR ouvert par l'appareil photo du téléphone : #rejoindre=<secret>.<empreinte> → la boîte s'ouvre prête à rejoindre
  function fromLink(){
    var inv = C.parsePairLink(location.hash); if(!inv) return;
    try{ history.replaceState(null, "", location.pathname + location.search); }catch(e){}
    SY.invite = inv;
    availability().then(function(ok){
      if(!ok){ SY.invite = null; return; }
      if(SY.cfg){ SY.invite = null; SY.msg = "Cet appareil est déjà connecté à un espace : quitte-le d'abord pour en rejoindre un autre."; }
      var b = $("btn-sync"); if(b) b.click();
    });
  }

  // ---- démarrage : charger l'état, vérifier à l'ouverture, au retour au premier plan et chaque minute
  document.addEventListener("visibilitychange", function(){ if(document.visibilityState === "visible") check(); else if(SY.cfg) push(false); });
  window.addEventListener("pagehide", function(){ if(SY.cfg) push(false); });
  setInterval(function(){ if(document.visibilityState === "visible") check(); }, 60000);
  window.AtelierSyncState = SY;   // pour les tests
  window.addEventListener("hashchange", fromLink);   // lien collé dans l'onglet déjà ouvert
  var dlg = $("sync-dialog"); if(dlg) dlg.addEventListener("close", function(){ stopScan(); });
  load().then(function(ok){ if(ok){ check(); } renderCloud(); renderHomeStrip(); fromLink(); });
})();
