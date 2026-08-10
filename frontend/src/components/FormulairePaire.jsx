import { useMemo, useState } from 'react';
import { api } from '../api/client.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { useReferentiel } from '../lib/ReferentielContext.jsx';
import { Alerte, Bouton, Champ, Modale } from './ui.jsx';
import { dateDuJour, formatPrix } from '../lib/format.js';

/**
 * Ajout d'une paire. Le modèle est choisi dans le catalogue (160 références
 * seedées depuis le CSV) : sélectionner un modèle pré-remplit la collection et
 * le prix indicatif. Les autres champs proposent le référentiel en `datalist`
 * tout en acceptant une valeur libre.
 */
export default function FormulairePaire({ client, onFermer, onCree }) {
  const { estAdmin, utilisateur } = useAuth();
  const { modeles, collections, boutiques, patines, matieres, couleurs } = useReferentiel();

  const [collectionFiltre, setCollectionFiltre] = useState('');
  const [form, setForm] = useState({
    modele_id: '',
    modele_libelle: '',
    collection: '',
    couleur: '',
    type_patine: '',
    matiere: '',
    pointure: '',
    prix: '',
    date_achat: dateDuJour(),
    reference_shopify: '',
    notes: '',
    boutique_vente_id: estAdmin ? (client.boutique_referente_id ?? boutiques[0]?.id ?? '') : utilisateur.boutique_id,
  });
  const [horsCatalogue, setHorsCatalogue] = useState(false);
  const [erreur, setErreur] = useState(null);
  const [envoi, setEnvoi] = useState(false);

  const modelesFiltres = useMemo(
    () => (collectionFiltre ? modeles.filter((m) => String(m.collection_id) === collectionFiltre) : modeles),
    [modeles, collectionFiltre],
  );

  const maj = (champ) => (e) => setForm((f) => ({ ...f, [champ]: e.target.value }));

  const choisirModele = (e) => {
    const id = e.target.value;
    const modele = modeles.find((m) => String(m.id) === id);
    setForm((f) => ({
      ...f,
      modele_id: id,
      modele_libelle: modele?.nom ?? '',
      collection: modele?.collection ?? '',
      // Prix indicatif du site pré-rempli, modifiable (remise, série limitée…).
      prix: modele?.prix_indicatif_min != null ? String(modele.prix_indicatif_min) : f.prix,
    }));
  };

  const soumettre = async (e) => {
    e.preventDefault();
    setEnvoi(true);
    setErreur(null);
    try {
      const { paire, rappel } = await api.creerPaire({
        client_id: client.id,
        modele_id: horsCatalogue || !form.modele_id ? null : Number(form.modele_id),
        modele_libelle: form.modele_libelle || null,
        collection: form.collection || null,
        couleur: form.couleur || null,
        type_patine: form.type_patine || null,
        matiere: form.matiere || null,
        pointure: form.pointure || null,
        prix: form.prix === '' ? null : Number(form.prix),
        date_achat: form.date_achat,
        reference_shopify: form.reference_shopify || null,
        notes: form.notes || null,
        boutique_vente_id: Number(form.boutique_vente_id),
      });
      onCree(paire, rappel);
    } catch (err) {
      setErreur(err.message);
      setEnvoi(false);
    }
  };

  const modeleChoisi = modeles.find((m) => String(m.id) === form.modele_id);

  return (
    <Modale titre="Ajouter une paire" onFermer={onFermer} large>
      <form onSubmit={soumettre}>
        <Alerte>{erreur}</Alerte>

        <div className="grille-form">
          <Champ label="Collection">
            <select
              value={collectionFiltre}
              onChange={(e) => { setCollectionFiltre(e.target.value); setForm((f) => ({ ...f, modele_id: '' })); }}
            >
              <option value="">Toutes les collections</option>
              {collections.map((c) => (
                <option key={c.id} value={c.id}>{c.nom} ({c.nb_modeles})</option>
              ))}
            </select>
          </Champ>

          {horsCatalogue ? (
            <Champ label="Modèle (saisie libre) *" aide="Pour une pièce absente du catalogue.">
              <input value={form.modele_libelle} onChange={maj('modele_libelle')} required />
            </Champ>
          ) : (
            <Champ
              label="Modèle *"
              aide={modeleChoisi
                ? `${modeleChoisi.collection} · ${formatPrix(modeleChoisi.prix_indicatif_min)}`
                  + `${modeleChoisi.nb_variantes_patine > 1 ? ` · ${modeleChoisi.nb_variantes_patine} variantes de patine` : ''}`
                : `${modelesFiltres.length} modèles au catalogue`}
            >
              <select value={form.modele_id} onChange={choisirModele} required>
                <option value="">— Choisir un modèle —</option>
                {modelesFiltres.map((m) => (
                  <option key={m.id} value={m.id}>{m.nom}{collectionFiltre ? '' : ` — ${m.collection}`}</option>
                ))}
              </select>
            </Champ>
          )}
        </div>

        <label className="case">
          <input
            type="checkbox"
            checked={horsCatalogue}
            onChange={(e) => setHorsCatalogue(e.target.checked)}
          />
          <span>Modèle hors catalogue (ancienne collection, collaboration…)</span>
        </label>

        <div className="grille-form">
          <Champ label="Couleur">
            <input list="ref-couleurs" value={form.couleur} onChange={maj('couleur')} />
            <datalist id="ref-couleurs">{couleurs.map((v) => <option key={v} value={v} />)}</datalist>
          </Champ>

          <Champ label="Type de patine">
            <input list="ref-patines" value={form.type_patine} onChange={maj('type_patine')} />
            <datalist id="ref-patines">{patines.map((v) => <option key={v} value={v} />)}</datalist>
          </Champ>

          <Champ label="Matière">
            <input list="ref-matieres" value={form.matiere} onChange={maj('matiere')} />
            <datalist id="ref-matieres">{matieres.map((v) => <option key={v} value={v} />)}</datalist>
          </Champ>

          <Champ label="Pointure">
            <input value={form.pointure} onChange={maj('pointure')} />
          </Champ>

          <Champ label="Prix payé (€)">
            <input type="number" step="1" min="0" value={form.prix} onChange={maj('prix')} />
          </Champ>

          <Champ label="Date d’achat *">
            <input type="date" value={form.date_achat} onChange={maj('date_achat')} required />
          </Champ>

          <Champ label="Référence Shopify" aide="Numéro de commande, pour le rapprochement.">
            <input value={form.reference_shopify} onChange={maj('reference_shopify')} placeholder="#CAUL-1234" />
          </Champ>

          {estAdmin && (
            <Champ label="Boutique de vente">
              <select value={form.boutique_vente_id} onChange={maj('boutique_vente_id')}>
                {boutiques.map((b) => <option key={b.id} value={b.id}>{b.nom}</option>)}
              </select>
            </Champ>
          )}
        </div>

        <Champ label="Notes">
          <textarea rows="2" value={form.notes} onChange={maj('notes')} />
        </Champ>

        <p className="note-info">
          Un rappel de soin sera créé automatiquement à partir de la date d’achat
          et du délai de relance configuré.
        </p>

        <div className="modale__actions">
          <Bouton onClick={onFermer}>Annuler</Bouton>
          <Bouton variante="primaire" type="submit" disabled={envoi}>
            {envoi ? 'Enregistrement…' : 'Ajouter la paire'}
          </Bouton>
        </div>
      </form>
    </Modale>
  );
}
