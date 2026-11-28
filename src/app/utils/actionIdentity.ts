/**
 * Contrat d'identité des occurrences physiques d'action AURA V3 (Mission M3.2.2.1-C)
 * 
 * Règles d'invariance d'identité :
 * 1. Chaque réalisation physique d'une action possède un actionId unique.
 * 2. (Amendée par la décision A1, mission P0-02, 2026-11-28) Une occurrence logique — une habitude à une
 *    date locale, une tâche — reçoit son actionId à sa première validation. Une annulation suivie d'une
 *    revalidation de la MÊME occurrence réutilise ce même actionId : ce n'est pas une nouvelle action.
 *    Sa date réelle de réalisation reste celle de la première validation (A1-b).
 * 3. Deux occurrences distinctes (habitudes ou dates différentes, tâches différentes) ne peuvent JAMAIS
 *    partager le même identifiant.
 * 4. L'identifiant d'entité métier (ex: taskId, habitId) ne doit JAMAIS servir seul d'identifiant d'occurrence.
 * 5. Une même occurrence peut contribuer simultanément à plusieurs quêtes distinctes (Funding-Free Claim).
 * 6. Une même occurrence ne peut JAMAIS être comptée deux fois au sein d'une même quête (ni dans le même critère, ni dans deux critères distincts).
 */

export interface ActionOccurrenceIdentity {
  entityType: string;
  entityId: string;
  instanceUuid: string;
}

const ACTION_ID_PREFIX = 'occ';

/**
 * Génère un UUID v4 sécurisé à l'aide d'une source cryptographique fiable (CSPRNG).
 * Priorité 1 : crypto.randomUUID()
 * Priorité 2 : crypto.getRandomValues() conforme RFC 4122 v4
 * Échec explicite si aucune source CSPRNG n'est disponible (interdiction absolue de Math.random).
 */
export function generateSecureCsprngUuid(): string {
  // 1. Priorité à crypto.randomUUID()
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }

  // 2. Repli sur crypto.getRandomValues()
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    // Version 4 (bits 4-7 de byte 6 fixés à 0100)
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    // Variant 1 (bits 6-7 de byte 8 fixés à 10)
    bytes[8] = (bytes[8] & 0x3f) | 0x80;

    const hex = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
  }

  // 3. Échec explicite pour garantir qu'aucun identifiant déterministe ou prévisible n'est produit
  throw new Error('SECURE_CSPRNG_UNAVAILABLE: Aucune source cryptographique fiable disponible pour générer un identifiant d\'occurrence.');
}

/**
 * Génère un identifiant canonique d'occurrence physique d'action.
 * Incorpore obligatoirement un UUID d'instance afin de garantir une probabilité de collision
 * cryptographiquement négligeable, même en cas de validations successives sur la même date/seconde.
 */
export function generateActionOccurrenceId(
  entityType: string,
  entityId: string,
  instanceUuid?: string
): string {
  if (!entityType || typeof entityType !== 'string' || entityType.trim() === '') {
    throw new Error('ACTION_IDENTITY_ERROR: entityType requis');
  }
  if (!entityId || typeof entityId !== 'string' || entityId.trim() === '') {
    throw new Error('ACTION_IDENTITY_ERROR: entityId requis');
  }

  const cleanType = entityType.trim().toLowerCase().replace(/[^a-z0-9_]/g, '_');
  const cleanId = entityId.trim().replace(/[^a-zA-Z0-9_-]/g, '_');
  const uuid = instanceUuid && instanceUuid.trim() !== '' ? instanceUuid.trim() : generateSecureCsprngUuid();

  return `${ACTION_ID_PREFIX}_${cleanType}_${cleanId}_${uuid}`;
}

/**
 * Valide si une chaîne respecte le format d'identifiant d'occurrence physique.
 * Vérifie le préfixe 'occ', le type, l'entité et la présence d'un segment d'instance non vide.
 */
export function validateActionIdFormat(actionId: string): boolean {
  if (!actionId || typeof actionId !== 'string') return false;
  const parts = actionId.split('_');
  // Format minimal : occ_<entityType>_<entityId>_<uuid>
  if (parts.length < 4 || parts[0] !== ACTION_ID_PREFIX) return false;
  const instanceUuid = parts[parts.length - 1];
  const entityType = parts[1];
  return entityType.length > 0 && instanceUuid.length >= 4;
}

/**
 * Décompose un actionId en ses composants d'identité.
 */
export function parseActionOccurrenceId(actionId: string): ActionOccurrenceIdentity | null {
  if (!validateActionIdFormat(actionId)) return null;

  const parts = actionId.split('_');
  const instanceUuid = parts[parts.length - 1];
  const entityType = parts[1];
  const entityId = parts.slice(2, parts.length - 1).join('_');

  return {
    entityType,
    entityId,
    instanceUuid
  };
}
