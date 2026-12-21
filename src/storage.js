// Forge Hosted Storage for durable audit logging + verdict dedup.
//
// @forge/storage v2 does not export a ready-made `storage` singleton; it
// exports GlobalStorage + getStorageInstanceWithQuery, which must be wired to
// a fetch method. Forge's runtime `fetch` (from @forge/api) resolves the
// relative `/forge/entities/graphql` endpoint against the app gateway, so we
// pass it directly. Metrics are optional (GlobalStorage handles undefined).
//
// The instance is created lazily so importing this module outside the Forge
// runtime (e.g. local unit tests) never throws.

import { fetch } from "@forge/api";
import { GlobalStorage, getStorageInstanceWithQuery } from "@forge/storage";

let storageInstance = null;

function getStorage() {
  if (!storageInstance) {
    storageInstance = getStorageInstanceWithQuery(
      new GlobalStorage(fetch, () => undefined)
    );
  }
  return storageInstance;
}

// Key layout:
//   audit:<ticketKey>:<ISO timestamp>   -> full audit entry (JSON-serializable)
//   verdict-fp:<ticketKey>              -> fingerprint of the last posted verdict
const auditKey = (ticketKey, timestamp) =>
  `audit:${ticketKey}:${String(timestamp).replace(/[:.]/g, "-")}`;
const fpKey = (ticketKey) => `verdict-fp:${ticketKey}`;

/**
 * Persist an audit entry. Never throws — storage failures must not break the
 * trigger/agent flow (the structured console log is kept as a fallback trail).
 * @returns {Promise<boolean>} true if the entry was persisted.
 */
export async function saveAuditEntry(entry) {
  const ticketKey = entry?.ticketKey || "unknown";
  const timestamp = entry?.timestamp || new Date().toISOString();
  try {
    await getStorage().set(auditKey(ticketKey, timestamp), entry);
    return true;
  } catch (err) {
    console.log(
      `[RovoGuard] Storage persist failed (handled): ${err?.message || err}`
    );
    return false;
  }
}

/**
 * Fingerprint of the last verdict posted as a comment for this ticket.
 * Used to dedup: every issue *update* should not spam an identical comment.
 * @returns {Promise<string|null>}
 */
export async function getLastVerdictFingerprint(ticketKey) {
  try {
    const value = await getStorage().get(fpKey(ticketKey));
    return value == null ? null : String(value);
  } catch (err) {
    console.log(
      `[RovoGuard] Storage read failed (handled, assuming no history): ${err?.message || err}`
    );
    return null;
  }
}

/**
 * Remember the fingerprint of a verdict that was posted as a comment.
 * @returns {Promise<boolean>}
 */
export async function saveVerdictFingerprint(ticketKey, fingerprint) {
  try {
    await getStorage().set(fpKey(ticketKey), fingerprint);
    return true;
  } catch (err) {
    console.log(
      `[RovoGuard] Storage fingerprint write failed (handled): ${err?.message || err}`
    );
    return false;
  }
}