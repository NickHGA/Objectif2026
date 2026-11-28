import * as React from 'react';
import { Shield, Sparkles, Plus, Check, Trash2, Eye, Award, Zap, Star, ChevronRight } from 'lucide-react';
import { SystemPanel } from '../components/system/SystemPanel';
import { SystemCard } from '../components/system/SystemCard';
import { SystemButton } from '../components/system/SystemButton';
import { SystemBadge, type HunterRank } from '../components/system/SystemBadge';
import { SystemProgress } from '../components/system/SystemProgress';
import { SystemDivider } from '../components/system/SystemDivider';
import { SystemTooltip } from '../components/system/SystemTooltip';
import { SystemModal, type SystemModalVariant } from '../components/system/SystemModal';
import { playSystemSound } from '../config/assets';
import { Volume2 } from 'lucide-react';

const hunterRanks: HunterRank[] = ['E', 'D', 'C', 'B', 'A', 'S', 'LEGEND'];

export default function SystemShowcase() {
  const [selected, setSelected] = React.useState<number | null>(null);
  const [modalOpen, setModalOpen] = React.useState(false);
  const [modalVariant, setModalVariant] = React.useState<SystemModalVariant>('cyan');

  return (
    <div className="min-h-screen bg-[#070912] p-8 space-y-10">
      <h1 className="text-2xl font-orbitron font-black text-[#00E5FF] tracking-widest uppercase text-center">
        AURA SYSTEM — Design System Showcase
      </h1>

      {/* ── SECTION: SystemPanel ── */}
      <section className="space-y-6">
        <h2 className="text-lg font-orbitron text-[#F8FAFC] uppercase tracking-wider border-b border-white/10 pb-2">
          SystemPanel
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <SystemPanel title="QUÊTES QUOTIDIENNES" subtitle="Réinitialisation à 00:00" icon={<Shield className="w-4 h-4" />} badge="4/5" variant="cyan">
            <p className="text-sm text-[#94A3B8]">Contenu du panneau cyan avec en-tête complet.</p>
          </SystemPanel>
          <SystemPanel title="COMPÉTENCES" icon={<Sparkles className="w-4 h-4" />} variant="purple" action={<SystemButton size="sm" variant="secondary">Détails</SystemButton>}>
            <p className="text-sm text-[#94A3B8]">Panneau violet avec bouton d'action dans l'en-tête.</p>
          </SystemPanel>
          <SystemPanel title="RÉCOMPENSES" icon={<Award className="w-4 h-4" />} variant="gold">
            <p className="text-sm text-[#94A3B8]">Panneau or pour les éléments de prestige et de succès.</p>
          </SystemPanel>
          <SystemPanel glow={false}>
            <p className="text-sm text-[#94A3B8]">Panneau par défaut sans en-tête ni glow — conteneur minimal.</p>
          </SystemPanel>
        </div>
      </section>

      {/* ── SECTION: SystemCard ── */}
      <section className="space-y-6">
        <div className="flex items-center justify-between border-b border-white/10 pb-2">
          <h2 className="text-lg font-orbitron text-[#F8FAFC] uppercase tracking-wider">
            SystemCard
          </h2>
          {selected !== null && (
            <span className="text-xs font-orbitron text-[#00E5FF]">
              Dernière interaction clavier/souris : Carte #{selected}
            </span>
          )}
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <SystemCard variant="default">
            <p className="text-sm text-[#F8FAFC]">Carte par défaut — non interactive (pas de focus).</p>
          </SystemCard>
          <SystemCard variant="interactive" onClick={() => setSelected(1)} accentColor="cyan">
            <p className="text-sm text-[#F8FAFC]">Carte interactive cyan — navigable au clavier (Tab + Entrée/Espace).</p>
          </SystemCard>
          <SystemCard variant="interactive" onClick={() => setSelected(2)} accentColor="purple">
            <p className="text-sm text-[#F8FAFC]">Carte interactive violet — accent néon latéral.</p>
          </SystemCard>
          <SystemCard variant="selected" accentColor="cyan">
            <p className="text-sm text-[#F8FAFC]">Carte sélectionnée — bord néon actif et anneau subtil.</p>
          </SystemCard>
          <SystemCard variant="completed" accentColor="gold">
            <p className="text-sm text-[#94A3B8]">Carte complétée — quête terminée ✓</p>
          </SystemCard>
          <SystemCard variant="interactive" accentColor="red" onClick={() => setSelected(3)}>
            <p className="text-sm text-[#F8FAFC]">Carte interactive — accent rouge (danger).</p>
          </SystemCard>
        </div>
      </section>

      {/* ── SECTION: SystemButton ── */}
      <section className="space-y-6">
        <h2 className="text-lg font-orbitron text-[#F8FAFC] uppercase tracking-wider border-b border-white/10 pb-2">
          SystemButton
        </h2>

        {/* Variantes */}
        <div className="space-y-3">
          <h3 className="text-xs font-orbitron text-[#94A3B8] uppercase tracking-wider">Variantes</h3>
          <div className="flex flex-wrap items-center gap-3">
            <SystemButton variant="primary" leftIcon={<Zap className="w-3.5 h-3.5" />}>Primary</SystemButton>
            <SystemButton variant="secondary" leftIcon={<Eye className="w-3.5 h-3.5" />}>Secondary</SystemButton>
            <SystemButton variant="gold" leftIcon={<Star className="w-3.5 h-3.5" />}>Gold</SystemButton>
            <SystemButton variant="ghost">Ghost</SystemButton>
            <SystemButton variant="danger" leftIcon={<Trash2 className="w-3.5 h-3.5" />}>Danger</SystemButton>
          </div>
        </div>

        {/* Tailles */}
        <div className="space-y-3">
          <h3 className="text-xs font-orbitron text-[#94A3B8] uppercase tracking-wider">Tailles</h3>
          <div className="flex flex-wrap items-center gap-3">
            <SystemButton size="sm">Small</SystemButton>
            <SystemButton size="md">Medium</SystemButton>
            <SystemButton size="lg">Large</SystemButton>
            <SystemButton size="icon"><Plus className="w-4 h-4" /></SystemButton>
          </div>
        </div>

        {/* États */}
        <div className="space-y-3">
          <h3 className="text-xs font-orbitron text-[#94A3B8] uppercase tracking-wider">États</h3>
          <div className="flex flex-wrap items-center gap-3">
            <SystemButton disabled>Disabled</SystemButton>
            <SystemButton loading>Loading</SystemButton>
            <SystemButton variant="gold" disabled>Gold Disabled</SystemButton>
            <SystemButton variant="danger" loading>Danger Loading</SystemButton>
          </div>
        </div>

        {/* Avec icônes */}
        <div className="space-y-3">
          <h3 className="text-xs font-orbitron text-[#94A3B8] uppercase tracking-wider">Icônes gauche & droite</h3>
          <div className="flex flex-wrap items-center gap-3">
            <SystemButton leftIcon={<Plus className="w-3.5 h-3.5" />} rightIcon={<ChevronRight className="w-3.5 h-3.5" />}>Nouvelle quête</SystemButton>
            <SystemButton variant="gold" rightIcon={<ChevronRight className="w-3.5 h-3.5" />}>Continuer</SystemButton>
          </div>
        </div>
      </section>

      {/* ── SECTION: SystemBadge ── */}
      <section className="space-y-6">
        <h2 className="text-lg font-orbitron text-[#F8FAFC] uppercase tracking-wider border-b border-white/10 pb-2">
          SystemBadge
        </h2>

        {/* Rangs Solo Leveling */}
        <div className="space-y-3">
          <h3 className="text-xs font-orbitron text-[#94A3B8] uppercase tracking-wider">Rangs Hunter (Solo Leveling)</h3>
          <div className="flex flex-wrap items-center gap-3">
            {hunterRanks.map((rank) => (
              <SystemBadge key={rank} rank={rank} size="lg">RANG {rank}</SystemBadge>
            ))}
          </div>
        </div>

        {/* Variantes de couleur */}
        <div className="space-y-3">
          <h3 className="text-xs font-orbitron text-[#94A3B8] uppercase tracking-wider">Variantes de couleur</h3>
          <div className="flex flex-wrap items-center gap-3">
            <SystemBadge variant="cyan">Cyan</SystemBadge>
            <SystemBadge variant="purple">Purple</SystemBadge>
            <SystemBadge variant="gold">Gold</SystemBadge>
            <SystemBadge variant="emerald">Emerald</SystemBadge>
            <SystemBadge variant="danger">Danger</SystemBadge>
            <SystemBadge variant="outline">Outline</SystemBadge>
            <SystemBadge variant="default">Default</SystemBadge>
          </div>
        </div>

        {/* Tailles */}
        <div className="space-y-3">
          <h3 className="text-xs font-orbitron text-[#94A3B8] uppercase tracking-wider">Tailles</h3>
          <div className="flex flex-wrap items-center gap-3">
            <SystemBadge variant="cyan" size="sm">Small</SystemBadge>
            <SystemBadge variant="cyan" size="md">Medium</SystemBadge>
            <SystemBadge variant="cyan" size="lg">Large</SystemBadge>
          </div>
        </div>

        {/* Avec icône & pulse */}
        <div className="space-y-3">
          <h3 className="text-xs font-orbitron text-[#94A3B8] uppercase tracking-wider">Icône & Pulse</h3>
          <div className="flex flex-wrap items-center gap-3">
            <SystemBadge variant="cyan" icon={<Zap className="w-3 h-3" />}>En cours</SystemBadge>
            <SystemBadge variant="gold" pulse icon={<Star className="w-3 h-3" />}>Actif</SystemBadge>
            <SystemBadge rank="S" pulse icon={<Award className="w-3.5 h-3.5" />}>Rang S Pulsant</SystemBadge>
          </div>
        </div>
      </section>

      {/* ── SECTION: SystemProgress ── */}
      <section className="space-y-6">
        <h2 className="text-lg font-orbitron text-[#F8FAFC] uppercase tracking-wider border-b border-white/10 pb-2">
          SystemProgress
        </h2>

        {/* Variantes */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="space-y-4 p-4 rounded-xl bg-[#0D1020]/60 border border-white/5">
            <h3 className="text-xs font-orbitron text-[#94A3B8] uppercase tracking-wider">Variantes de Couleur</h3>
            <SystemProgress value={75} max={100} variant="cyan" label="Cyan (Mana / Quêtes)" showValue />
            <SystemProgress value={50} max={100} variant="purple" label="Purple (Compétences)" showValue />
            <SystemProgress value={90} max={100} variant="gold" label="Gold (Niveau / Prestige)" showValue />
            <SystemProgress value={100} max={100} variant="emerald" label="Emerald (Habitudes Complétées)" showValue />
          </div>

          {/* Tailles & Formatage personnalisé */}
          <div className="space-y-4 p-4 rounded-xl bg-[#0D1020]/60 border border-white/5">
            <h3 className="text-xs font-orbitron text-[#94A3B8] uppercase tracking-wider">Tailles & Valeurs</h3>
            <SystemProgress value={30} size="sm" variant="cyan" label="Taille SM" showValue />
            <SystemProgress value={60} size="md" variant="purple" label="Taille MD (défaut)" showValue />
            <SystemProgress
              value={1850}
              max={2500}
              size="lg"
              variant="gold"
              label="Taille LG avec formatage XP"
              showValue
              formatValue={(val, max) => `${val.toLocaleString()} / ${max.toLocaleString()} XP`}
            />
          </div>
        </div>
      </section>

      {/* ── SECTION: SystemDivider ── */}
      <section className="space-y-6">
        <h2 className="text-lg font-orbitron text-[#F8FAFC] uppercase tracking-wider border-b border-white/10 pb-2">
          SystemDivider
        </h2>

        <div className="space-y-4 p-4 rounded-xl bg-[#0D1020]/60 border border-white/5">
          <p className="text-xs font-orbitron text-[#94A3B8] uppercase tracking-wider">Séparateurs Horizontaux</p>
          <SystemDivider variant="default" />
          <SystemDivider variant="cyan" label="Phase Suivante" />
          <SystemDivider variant="purple" label="Détails de Compétence" glow />
          <SystemDivider variant="gold" label="Récompenses Légendaires" glow />

          <p className="text-xs font-orbitron text-[#94A3B8] uppercase tracking-wider pt-2">Séparateur Vertical</p>
          <div className="flex items-center gap-4 h-10 px-4 py-2 bg-[#121629] rounded-lg border border-white/5 text-xs text-[#94A3B8]">
            <span className="text-[#F8FAFC] font-orbitron">SECTION 1</span>
            <SystemDivider orientation="vertical" variant="cyan" />
            <span className="text-[#F8FAFC] font-orbitron">SECTION 2</span>
            <SystemDivider orientation="vertical" variant="purple" />
            <span className="text-[#F8FAFC] font-orbitron">SECTION 3</span>
          </div>
        </div>
      </section>

      {/* ── SECTION: SystemTooltip ── */}
      <section className="space-y-6">
        <h2 className="text-lg font-orbitron text-[#F8FAFC] uppercase tracking-wider border-b border-white/10 pb-2">
          SystemTooltip
        </h2>
        <div className="p-4 rounded-xl bg-[#0D1020]/60 border border-white/5 space-y-4">
          <p className="text-xs font-orbitron text-[#94A3B8] uppercase tracking-wider">
            Survol & Focus Clavier (Tabulation)
          </p>
          <div className="flex flex-wrap items-center gap-4">
            <SystemTooltip content="Aura standard : niveau d'éveil de base" variant="default" side="top">
              <SystemButton variant="ghost" size="sm">Tooltip Default (Haut)</SystemButton>
            </SystemTooltip>

            <SystemTooltip content="Compétence d'extraction des ombres" variant="cyan" side="bottom">
              <SystemButton variant="primary" size="sm">Tooltip Cyan (Bas)</SystemButton>
            </SystemTooltip>

            <SystemTooltip content="Énergie astrale de rang S" variant="purple" side="left">
              <SystemButton variant="secondary" size="sm">Tooltip Purple (Gauche)</SystemButton>
            </SystemTooltip>

            <SystemTooltip content="Bonus de prestige de rang Monarque" variant="gold" side="right">
              <SystemButton variant="gold" size="sm">Tooltip Gold (Droite)</SystemButton>
            </SystemTooltip>
          </div>
        </div>
      </section>

      {/* ── SECTION: SystemModal ── */}
      <section className="space-y-6">
        <h2 className="text-lg font-orbitron text-[#F8FAFC] uppercase tracking-wider border-b border-white/10 pb-2">
          SystemModal
        </h2>
        <div className="p-4 rounded-xl bg-[#0D1020]/60 border border-white/5 space-y-4">
          <p className="text-xs font-orbitron text-[#94A3B8] uppercase tracking-wider">
            Fenêtre Modale Holographique Radix Dialog
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <SystemButton
              variant="primary"
              size="sm"
              onClick={() => {
                setModalVariant('cyan');
                setModalOpen(true);
              }}
            >
              Ouvrir Modale Cyan
            </SystemButton>

            <SystemButton
              variant="secondary"
              size="sm"
              onClick={() => {
                setModalVariant('purple');
                setModalOpen(true);
              }}
            >
              Ouvrir Modale Purple
            </SystemButton>

            <SystemButton
              variant="gold"
              size="sm"
              onClick={() => {
                setModalVariant('gold');
                setModalOpen(true);
              }}
            >
              Ouvrir Modale Gold
            </SystemButton>
          </div>
        </div>

        {/* Instance de la Modale */}
        <SystemModal
          open={modalOpen}
          onOpenChange={setModalOpen}
          variant={modalVariant}
          icon={<Shield className="w-5 h-5" />}
          title="FÊTE DU SYSTÈME : QUÊTE SECRÈTE"
          description="Une notification d'alerte urgente a été émise par le Système."
          actions={
            <>
              <SystemButton variant="ghost" size="sm" onClick={() => setModalOpen(false)}>
                Refuser
              </SystemButton>
              <SystemButton
                variant={modalVariant === 'gold' ? 'gold' : modalVariant === 'purple' ? 'secondary' : 'primary'}
                size="sm"
                onClick={() => setModalOpen(false)}
              >
                Accepter la quête
              </SystemButton>
            </>
          }
        >
          <div className="space-y-4">
            <p className="text-sm text-[#F8FAFC]">
              Félicitations, Chasseur. Vous avez débloqué une opportunité d'entraînement spéciale.
              Accomplissez vos habitudes quotidiennes avant minuit pour multiplier vos gains d'XP.
            </p>
            <SystemProgress value={65} max={100} variant={modalVariant === 'default' ? 'cyan' : modalVariant} label="Progression requise" showValue />
            <div className="p-3 rounded-lg bg-[#070912]/70 border border-white/5 text-xs text-[#94A3B8]">
              Appuyez sur <kbd className="px-1.5 py-0.5 rounded bg-white/10 text-white font-mono">Échap</kbd> ou cliquez à l'extérieur pour fermer cette fenêtre.
            </div>
          </div>
        </SystemModal>
      </section>

      {/* ── SECTION: SystemAudio (Web Audio Synthesizer) ── */}
      <section className="space-y-6">
        <h2 className="text-lg font-orbitron text-[#F8FAFC] uppercase tracking-wider border-b border-white/10 pb-2">
          Effets Sonores Système (Web Audio Fallback)
        </h2>
        <div className="p-4 rounded-xl bg-[#0D1020]/60 border border-white/5 space-y-4">
          <p className="text-xs font-orbitron text-[#94A3B8] uppercase tracking-wider">
            Synthétiseur Procédural Web Audio (Zéro Fichier Requis)
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <SystemButton
              variant="primary"
              size="sm"
              leftIcon={<Volume2 className="w-3.5 h-3.5" />}
              onClick={() => playSystemSound('snd-quest-complete')}
            >
              Quête Complétée (Chime)
            </SystemButton>

            <SystemButton
              variant="gold"
              size="sm"
              leftIcon={<Volume2 className="w-3.5 h-3.5" />}
              onClick={() => playSystemSound('snd-level-up')}
            >
              Level Up (Arpège)
            </SystemButton>

            <SystemButton
              variant="secondary"
              size="sm"
              leftIcon={<Volume2 className="w-3.5 h-3.5" />}
              onClick={() => playSystemSound('snd-notification')}
            >
              Alerte Système
            </SystemButton>
          </div>
        </div>
      </section>

      {/* ── SECTION: Composition ── */}
      <section className="space-y-6">
        <h2 className="text-lg font-orbitron text-[#F8FAFC] uppercase tracking-wider border-b border-white/10 pb-2">
          Composition complète
        </h2>
        <SystemPanel
          title="MISSIONS ACTIVES"
          subtitle="3 missions en cours"
          icon={<Shield className="w-4 h-4" />}
          badge="URGENT"
          variant="cyan"
          action={<SystemButton size="sm" variant="gold" leftIcon={<Plus className="w-3.5 h-3.5" />}>Ajouter</SystemButton>}
        >
          <div className="space-y-4">
            <SystemProgress value={2} max={3} variant="cyan" label="Progression du jour" showValue formatValue={(v, m) => `${v} / ${m} complétées`} />

            <SystemDivider variant="cyan" label="Quêtes en cours" />

            <div className="space-y-3">
              <SystemCard variant="interactive" accentColor="cyan" onClick={() => setSelected(10)}>
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <Check className="w-4 h-4 text-[#00E5FF]" />
                    <span className="text-sm text-[#F8FAFC] font-semibold">Méditation profonde (15 min)</span>
                  </div>
                  <SystemBadge rank="A">RANG A</SystemBadge>
                </div>
              </SystemCard>
              <SystemCard variant="completed" accentColor="gold">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <Check className="w-4 h-4 text-[#34D399]" />
                    <span className="text-sm text-[#94A3B8] line-through">Entraînement matinal</span>
                  </div>
                  <SystemBadge variant="emerald" icon={<Check className="w-3 h-3" />}>Terminé</SystemBadge>
                </div>
              </SystemCard>
              <SystemCard variant="selected" accentColor="purple">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <Sparkles className="w-4 h-4 text-[#A855F7]" />
                    <span className="text-sm text-[#F8FAFC] font-semibold">Étude technique avancée</span>
                  </div>
                  <SystemBadge rank="S" pulse>RANG S</SystemBadge>
                </div>
              </SystemCard>
            </div>
          </div>
        </SystemPanel>
      </section>

      <p className="text-center text-xs text-[#94A3B8] font-inter pt-8 border-t border-white/5">
        AURA SYSTEM — Design System Showcase — Mission 01 / C3
      </p>
    </div>
  );
}
