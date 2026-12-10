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
    newPairCode: newPairCode, codeHash: codeHash, sas: sas, pairInfo: pairInfo, pow: pow, makeApi: makeApi, POW_BITS: 14 };
})();
