/**
 * Traduction des codes d'erreur de mutation du stockage en messages lisibles par le joueur.
 * Module pur : aucune dépendance, aucun effet de bord. Le code brut reste destiné à la console.
 */

export type StorageErrorSeverity = 'error' | 'warning';

export interface StorageErrorDescription {
  title: string;
  message: string;
  severity: StorageErrorSeverity;
}

interface StorageErrorRule {
  matches: (raw: string) => boolean;
  description: StorageErrorDescription;
}

const hasCode = (code: string) => (raw: string) => raw.includes(code);

/**
 * Ordre significatif : les codes les plus spécifiques d'abord. Les erreurs de quota sont
 * détectées sur le nom (QuotaExceededError) ou sur le mot « quota » du message navigateur.
 */
const RULES: StorageErrorRule[] = [
  {
    matches: hasCode('CRITICAL_STORAGE_ERROR'),
    description: {
      title: 'Sauvegarde bloquée',
      message: "Les données enregistrées semblent endommagées et n'ont pas pu être isolées. Aucune écriture n'a été faite pour éviter toute perte.",
      severity: 'error',
    },
  },
  {
    matches: hasCode('QUEST_ALREADY_CLAIMED'),
    description: {
      title: 'Quête déjà réclamée',
      message: 'La récompense de cette quête a déjà été obtenue. Rien de plus ne sera crédité.',
      severity: 'warning',
    },
  },
  {
    matches: hasCode('QUEST_ALREADY_ARCHIVED'),
    description: {
      title: 'Quête archivée',
      message: 'Cette quête est archivée et ne peut plus être réclamée.',
      severity: 'warning',
    },
  },
  {
    matches: hasCode('QUEST_NOT_FOUND'),
    description: {
      title: 'Quête introuvable',
      message: "Cette quête n'existe plus dans tes données. Recharge la page pour afficher l'état à jour.",
      severity: 'error',
    },
  },
  {
    matches: hasCode('QUEST_NOT_READY'),
    description: {
      title: 'Quête pas encore terminée',
      message: "Cette quête n'est pas prête à être réclamée.",
      severity: 'warning',
    },
  },
  {
    matches: hasCode('QUEST_CRITERIA_INCOMPLETE'),
    description: {
      title: 'Objectifs incomplets',
      message: "Tous les objectifs de cette quête ne sont pas encore accomplis.",
      severity: 'warning',
    },
  },
  {
    matches: hasCode('LIMIT_REACHED'),
    description: {
      title: 'Calcul des récompenses interrompu',
      message: "Le calcul du financement des quêtes a dépassé sa limite. Rien n'a été modifié ; réessaie plus tard.",
      severity: 'warning',
    },
  },
  {
    matches: hasCode('HISTORICAL_ALLOCATION_INVALID'),
    description: {
      title: 'Historique des récompenses incohérent',
      message: "L'historique des récompenses de quêtes est incohérent. Par sécurité, aucune récompense n'a été attribuée.",
      severity: 'error',
    },
  },
  {
    matches: hasCode('MUTATION_VALIDATION_FAILED'),
    description: {
      title: 'Action refusée',
      message: "Le résultat de cette action avait une structure invalide. Rien n'a été enregistré.",
      severity: 'error',
    },
  },
  {
    matches: hasCode('MUTATION_INVARIANT_FAILED'),
    description: {
      title: 'Action refusée',
      message: "Cette action aurait rendu tes données incohérentes. Rien n'a été enregistré.",
      severity: 'error',
    },
  },
  {
    matches: raw => raw.includes('QuotaExceededError') || raw.toLowerCase().includes('quota'),
    description: {
      title: 'Espace de stockage plein',
      message: "Le navigateur n'a plus de place pour enregistrer tes données. Rien n'a été enregistré ; libère de l'espace puis réessaie.",
      severity: 'error',
    },
  },
];

const GENERIC_DESCRIPTION: StorageErrorDescription = {
  title: 'Action non enregistrée',
  message: "Une erreur inattendue a empêché l'enregistrement. Tes données précédentes sont intactes.",
  severity: 'error',
};

/**
 * Traduit un code (ou message) d'erreur de mutation en message français destiné au joueur.
 * Tout code inconnu reçoit un message générique ; le code brut n'est jamais affiché.
 */
export function describeStorageError(code: string | null | undefined): StorageErrorDescription {
  const raw = typeof code === 'string' ? code : '';
  const rule = RULES.find(r => r.matches(raw));
  return { ...(rule ? rule.description : GENERIC_DESCRIPTION) };
}
