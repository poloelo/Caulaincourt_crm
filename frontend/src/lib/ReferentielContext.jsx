import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { api } from '../api/client.js';

const ReferentielContext = createContext(null);

/**
 * Le référentiel (160 modèles, collections, patines, matières, boutiques) ne
 * bouge quasiment jamais : on le charge une fois à l'entrée dans l'app plutôt
 * qu'à chaque ouverture de formulaire.
 */
export function ReferentielProvider({ children }) {
  const [etat, setEtat] = useState({ chargement: true, modeles: [], collections: [], valeurs: {}, boutiques: [] });

  useEffect(() => {
    let annule = false;
    (async () => {
      try {
        const [m, c, v, b] = await Promise.all([
          api.modeles(), api.collections(), api.valeurs(), api.boutiques(),
        ]);
        if (!annule) {
          setEtat({
            chargement: false,
            modeles: m.modeles,
            collections: c.collections,
            valeurs: v.valeurs,
            boutiques: b.boutiques,
          });
        }
      } catch {
        if (!annule) setEtat((e) => ({ ...e, chargement: false }));
      }
    })();
    return () => { annule = true; };
  }, []);

  const valeur = useMemo(() => ({
    ...etat,
    patines: etat.valeurs.patine ?? [],
    matieres: etat.valeurs.matiere ?? [],
    typesSoin: etat.valeurs.type_soin ?? [],
    couleurs: etat.valeurs.couleur ?? [],
    modeleParId: (id) => etat.modeles.find((m) => m.id === Number(id)) ?? null,
  }), [etat]);

  return <ReferentielContext.Provider value={valeur}>{children}</ReferentielContext.Provider>;
}

export function useReferentiel() {
  const ctx = useContext(ReferentielContext);
  if (!ctx) throw new Error('useReferentiel doit être utilisé dans <ReferentielProvider>');
  return ctx;
}
