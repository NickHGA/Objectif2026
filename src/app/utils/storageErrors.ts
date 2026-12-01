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
  // Import de sauvegarde (P0-05) : le fichier est refusé avant toute écriture.
  {
    matches: hasCode('IMPORT_EMPTY'),
    description: { title: 'Fichier vide', message: 'Le fichier choisi est vide.', severity: 'error' },
  },
  {
    matches: hasCode('IMPORT_NOT_JSON'),
    description: { title: 'Fichier illisible', message: "Ce fichier n'est pas une sauvegarde AURA lisible.", severity: 'error' },
  },
  {
    matches: hasCode('IMPORT_NO_DATA'),
    description: { title: 'Sauvegarde inexploitable', message: 'Cette sauvegarde ne contient pas de données lisibles.', severity: 'error' },
  },
  {
    matches: hasCode('IMPORT_INVALID_STRUCTURE'),
    description: { title: 'Sauvegarde incomplète', message: 'Il manque des éléments indispensables dans cette sauvegarde.', severity: 'error' },
  },
  {
    matches: hasCode('IMPORT_INVALID_DATA'),
    description: { title: 'Sauvegarde incohérente', message: 'Cette sauvegarde contient des données incohérentes et ne peut pas être importée telle quelle.', severity: 'error' },
  },
  {
    matches: hasCode('IMPORT_MIGRATION_FAILED'),
    description: { title: 'Conversion impossible', message: "Cette sauvegarde d'une ancienne version n'a pas pu être convertie.", severity: 'error' },
  },
  {
    matches: hasCode('IMPORT_UNSUPPORTED'),
    description: { title: 'Format non reconnu', message: "Ce fichier n'est pas une sauvegarde AURA reconnue.", severity: 'error' },
  },
  {
    matches: hasCode('IMPORT_BACKUP_FAILED'),
    description: { title: 'Import annulé', message: "Tes données actuelles n'ont pas pu être mises à l'abri avant l'import. Rien n'a été modifié.", severity: 'error' },
  },
  // Cycle de vie des quêtes (P1-01)
  // Boutique et équipement (P1-08a, messages P1-08d) : rien n'est écrit en cas de refus.
  {
    matches: hasCode('SHOP_INSUFFICIENT_FUNDS'),
    description: { title: 'Éclats insuffisants', message: "Ton solde d'Éclats d'Aura ne suffit pas pour cet objet. Rien n'a été débité.", severity: 'warning' },
  },
  {
    matches: hasCode('SHOP_RANK_REQUIRED'),
    description: { title: 'Rang insuffisant', message: "Cet objet demande un rang plus élevé. Rien n'a été débité.", severity: 'warning' },
  },
  {
    matches: hasCode('SHOP_ALREADY_OWNED'),
    description: { title: 'Déjà possédé', message: "Cet objet est déjà dans ton inventaire. Rien n'a été débité.", severity: 'warning' },
  },
  {
    matches: hasCode('SHOP_QUEST_EXCLUSIVE'),
    description: { title: 'Exclusif aux quêtes', message: "Cet objet s'obtient uniquement par une quête.", severity: 'warning' },
  },
  {
    matches: hasCode('SHOP_UNKNOWN_ITEM'),
    description: { title: 'Objet introuvable', message: "Cet objet n'est plus au catalogue. Rien n'a été débité.", severity: 'error' },
  },
  {
    matches: hasCode('EQUIP_NOT_OWNED'),
    description: { title: 'Objet non possédé', message: "Achète cet objet avant de l'équiper.", severity: 'warning' },
  },
  {
    matches: hasCode('EQUIP_UNKNOWN'),
    description: { title: 'Équipement impossible', message: "Cet objet ou cet emplacement n'existe pas. Rien n'a changé.", severity: 'error' },
  },
  // Profil du chasseur (P1-09)
  {
    matches: hasCode('PROFILE_NAME_EMPTY'),
    description: { title: 'Nom vide', message: 'Choisis un nom d\'au moins un caractère. Ton nom actuel est conservé.', severity: 'warning' },
  },
  {
    matches: hasCode('PROFILE_NAME_TOO_LONG'),
    description: { title: 'Nom trop long', message: 'Ton nom de chasseur doit tenir en 24 caractères. Ton nom actuel est conservé.', severity: 'warning' },
  },
  {
    matches: hasCode('QUEST_MAIN_LIMIT_REACHED'),
    description: { title: 'Trop de quêtes principales', message: 'Tu as déjà 2 quêtes principales en cours. Termine-en une avant d\'en accepter une nouvelle.', severity: 'warning' },
  },
  {
    matches: hasCode('QUEST_PROPOSAL_EXPIRED'),
    description: { title: 'Proposition expirée', message: "Cette proposition de quête n'est plus disponible.", severity: 'warning' },
  },
  {
    matches: hasCode('QUEST_CALIBRATION_INVALID'),
    description: { title: 'Quête non acceptée', message: "La récompense de cette quête est incohérente : elle ne peut pas être acceptée. Rien n'a été modifié.", severity: 'error' },
  },
  {
    matches: hasCode('INVALID_TRANSITION'),
    description: { title: 'Action impossible', message: "Cette quête n'est plus dans un état qui permet cette action. Rien n'a été modifié.", severity: 'warning' },
  },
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
