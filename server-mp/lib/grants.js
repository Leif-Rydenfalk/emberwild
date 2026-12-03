// Player grants: signed capabilities per player, in the shape of a ce-net capability (docs in ~/dev/ce/docs/
// capabilities.md: issuer, audience, abilities, not_before/not_after, nonce; abilities are colon-namespaced and matched
// by the ce_cap rule, exact or a trailing ":*"). The world's own Ed25519 key is the root; a grant is one link of a
// chain. When the world becomes ce-net cells the same abilities move into real ce_cap chains checked by the door.
//
// Why (2026-12-03): with EW_MP_NAME_ONLY=1 and EW_MP_OPS=Leif anyone who typed the name "Leif" took his record and
// got operator. Now (admit below):
//   - operator needs a grant covering emberwild.world:op (or EW_MP_OPS=* for everyone), except where token ownership
//     protects names (name-only off), where the EW_MP_OPS list works as before
//   - a name that joined once with a valid grant is claimed: without a grant for it, it cannot be taken
//   - ordinary players are unchanged (no grant needed to join)
// Wire form: "ewg1.<payload base64url>.<signature base64url>", signed over a domain-separated tag plus the payload
// text, so no JSON canonicalisation is needed. The client keeps it from the page's #ewg= fragment (never sent in a
// request line) and sends it in its join.
import fs from 'node:fs';
import path from 'node:path';
import { generateKeyPairSync, createPrivateKey, createPublicKey, sign, verify as edVerify, randomBytes } from 'node:crypto';

export const OP = 'emberwild.world:op', JOIN = 'emberwild.world:join';
const TAG = 'ce-cap-v1:emberwild-grant\n', SKEW_S = 60, MAX_LEN = 2048;
const b64 = (b) => Buffer.from(b).toString('base64url');

// the world's grant key: made once in the world dir (0600), reused after
export function worldKey(dir) {
  const f = path.join(dir, 'grant-key.pem');
  let priv;
  if (fs.existsSync(f)) priv = createPrivateKey(fs.readFileSync(f));
  else {
    fs.mkdirSync(dir, { recursive: true });
    priv = generateKeyPairSync('ed25519').privateKey;
    fs.writeFileSync(f, priv.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 });
  }
  const pubKey = createPublicKey(priv);
  return { priv, pubKey, pub: pubKey.export({ type: 'spki', format: 'der' }).subarray(-32).toString('hex') };
}

export function mint(key, { world, name, abilities, ttlS, now = Math.floor(Date.now() / 1000) }) {
  if (!abilities?.length || abilities.some(a => !String(a).includes(':'))) throw new Error('abilities must be named <api>:<right>');
  const p = b64(JSON.stringify({ v: 1, iss: key.pub, aud: String(name).toLowerCase(), world, abilities, nbf: now, exp: now + ttlS, nonce: randomBytes(12).toString('hex') }));
  return `ewg1.${p}.${b64(sign(null, Buffer.from(TAG + p), key.priv))}`;
}

export function verify(key, grant, { world, name, now = Math.floor(Date.now() / 1000), revoked = null }) {
  const no = (why) => ({ ok: false, why });
  if (typeof grant !== 'string' || grant.length > MAX_LEN) return no('not a grant');
  const [h, p, s] = grant.split('.');
  if (h !== 'ewg1' || !p || !s) return no('not a grant');
  let ok = false; try { ok = edVerify(null, Buffer.from(TAG + p), key.pubKey, Buffer.from(s, 'base64url')); } catch {}
  if (!ok) return no('the grant is not signed by this world');
  let cap; try { cap = JSON.parse(Buffer.from(p, 'base64url').toString()); } catch { return no('not a grant'); }
  if (cap.v !== 1 || cap.iss !== key.pub) return no('the grant is not from this world');
  if (cap.world !== world) return no(`the grant is for the world "${String(cap.world).slice(0, 40)}"`);
  if (cap.aud !== String(name).toLowerCase()) return no('the grant is for another name');
  if (!(now >= cap.nbf - SKEW_S)) return no('the grant is not valid yet');
  if (!(now < cap.exp)) return no('the grant has expired');
  if (revoked?.has(cap.nonce)) return no('the grant was revoked');
  if (!Array.isArray(cap.abilities)) return no('not a grant');
  return { ok: true, cap };
}

// ce_cap::ability_covers: the same string, or "<ns>:*" over every ability under "<ns>:"
export const covers = (granted, needed) => granted.some(g => g === needed || (g.endsWith(':*') && needed.startsWith(g.slice(0, -1))));

// who may join under this name, and as operator?  -> { ok, why, op, claim }  (claim: fields to set on the record)
export function admit({ world, key, ops, nameOnly, now, firstPlayer, name, rec, grant, revoked = null }) {
  const v = grant ? verify(key, grant, { world, name, now, revoked }) : null;
  if (v && !v.ok) return { ok: false, why: `your grant: ${v.why}` };
  if (rec?.claimed && !v) return { ok: false, why: `the name ${name} is claimed by its owner: open your grant link on this device` };
  const k = String(name).toLowerCase(), granted = !!v && covers(v.cap.abilities, OP);
  const op = granted || ops.has('*') || (!nameOnly && (ops.has(k) || rec?.op === true || (ops.size === 0 && firstPlayer)));
  return { ok: true, op, claim: v ? { claimed: true, claimedAt: now } : null };
}

export const grantLink = (page, grant) => page.replace(/#.*$/, '') + '#ewg=' + grant;
// revoked grant nonces: <world dir>/revoked-grants.json, a JSON array (read at join; small)
export function revokedSet(dir) { try { return new Set(JSON.parse(fs.readFileSync(path.join(dir, 'revoked-grants.json'), 'utf8'))); } catch { return null; } }
