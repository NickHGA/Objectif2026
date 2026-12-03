  import { createRoot } from "react-dom/client";
  import { toast } from "sonner";
  import App from "./app/App.tsx";
  import { registerServiceWorker } from "./app/pwa/registerServiceWorker";
  import "./styles/index.css";

  createRoot(document.getElementById("root")!).render(<App />);

  // F-02 : service worker versionné, en production seulement ; une nouvelle version est proposée,
  // jamais imposée (le joueur choisit le moment du rechargement).
  if (import.meta.env.PROD) {
    window.addEventListener("load", () => {
      registerServiceWorker(apply => {
        toast("Nouvelle version d'AURA disponible", {
          description: "Tes données restent dans ce navigateur, rien n'est perdu.",
          duration: Infinity,
          action: { label: "Mettre à jour", onClick: apply },
        });
      }).catch(error => console.warn("[SERVICE WORKER] Enregistrement impossible", error));
    });
  }
