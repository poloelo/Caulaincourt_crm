import { useMemo, useState } from 'react';
import { api } from '../api/client.js';
import { useReferentiel } from '../lib/ReferentielContext.jsx';
import { Alerte, Bouton, Champ, Modale } from './ui.jsx';
import { dateDuJour, formatDate } from '../lib/format.js';

/**
 * Modification d'une paire existante. L'API resynchronise le rappel : une date
 * d'achat corrigée redate l'échéance ouverte, une bascule MTO change le type de
 * suivi. Pour une paire MTO qui arrive, préférer « Paire reçue » (date de
 * réception explicite) plutôt que de décocher la case.
 */
export function FormulairePaire({ paire, onFermer, onEnregistre }) {
  const { modeles, collections, patines, matieres } = useReferentiel();
  const [form, setForm] = useState({
    hors_catalogue: !paire.modele_id,
    modele_id: paire.modele_id ? String(paire.modele_id) : '',
    modele_libelle: paire.modele_libelle ?? '',
    collection: paire.collection ?? '',
    forme: paire.forme ?? '',
    type_patine: paire.type_patine ?? '',
    matiere: paire.matiere ?? '',
    pointure: paire.pointure ?? '',
    prix: paire.prix ?? '',
    date_achat: paire.date_achat,
    reference_shopify: paire.reference_shopify ?? '',
    mto: paire.mto === 1,
    notes: paire.notes ?? '',
  });
  const [erreur, setErreur] = useState(null);
  const [envoi, setEnvoi] = useState(false);

  const formes = useMemo(
    () => collections.find((c) => c.nom === form.collection)?.formes ?? [],
    [collections, form.collection],
  );
  const maj = (champ) => (e) => setForm({ ...form, [champ]: e.target.value });

  const choisirModele = (valeur) => {
    const modele = modeles.find((m) => String(m.id) === valeur);
    setForm({
      ...form,
      modele_id: valeur,
      modele_libelle: modele?.nom ?? form.modele_libelle,
      collection: modele?.collection ?? form.collection,
      forme: modele?.collection === form.collection ? form.forme : '',
    });
  };

  const soumettre = async (e) => {
    e.preventDefault();
    setEnvoi(true);
    setErreur(null);
    try {
      const reponse = await api.majPaire(paire.id, {
        modele_id: form.hors_catalogue || !form.modele_id ? null : Number(form.modele_id),
        modele_libelle: form.modele_libelle,
        collection: form.collection || null,
        forme: form.forme || null,
        type_patine: form.type_patine || null,
        matiere: form.matiere || null,
        pointure: form.pointure || null,
        prix: form.prix === '' ? null : Number(form.prix),
        date_achat: form.date_achat,
        reference_shopify: form.reference_shopify || null,
        mto: form.mto,
        notes: form.notes || null,
      });
      onEnregistre(reponse);
    } catch (err) {
      setErreur(err.message);
      setEnvoi(false);
    }
  };

  return (
    <Modale titre={`Modifier — ${paire.modele_libelle}`} onFermer={onFermer} large>
      <form onSubmit={soumettre}>
        <Alerte>{erreur}</Alerte>
        <div className="grille-form">
          {form.hors_catalogue ? (
            <Champ label="Modèle (saisie libre) *">
              <input value={form.modele_libelle} onChange={maj('modele_libelle')} required />
            </Champ>
          ) : (
            <Champ label="Modèle *">
              <select value={form.modele_id} onChange={(e) => choisirModele(e.target.value)} required>
                <option value="">— Choisir un modèle —</option>
                {modeles.map((m) => <option key={m.id} value={m.id}>{m.nom} — {m.collection}</option>)}
              </select>
            </Champ>
          )}
          <Champ label="Collection">
            <input value={form.collection} onChange={maj('collection')} disabled={!form.hors_catalogue} />
          </Champ>
          <Champ label="Forme">
            {formes.length > 0 ? (
              <select value={form.forme} onChange={maj('forme')}>
                <option value="">— Non renseignée —</option>
                {/* Une forme historique hors taxonomie reste sélectionnable. */}
                {form.forme && !formes.includes(form.forme) && <option value={form.forme}>{form.forme}</option>}
                {formes.map((f) => <option key={f} value={f}>{f}</option>)}
              </select>
            ) : (
              <input value={form.forme} onChange={maj('forme')} />
            )}
          </Champ>
          <Champ label="Type de patine">
            <input list="ref-patines-edition" value={form.type_patine} onChange={maj('type_patine')} />
          </Champ>
          <Champ label="Matière">
            <input list="ref-matieres-edition" value={form.matiere} onChange={maj('matiere')} />
          </Champ>
          <Champ label="Pointure"><input value={form.pointure} onChange={maj('pointure')} /></Champ>
          <Champ label="Prix payé (€)">
            <input type="number" step="1" min="0" value={form.prix} onChange={maj('prix')} />
          </Champ>
          <Champ label="Date d’achat *" aide="La corriger redate le rappel ouvert.">
            <input type="date" value={form.date_achat} onChange={maj('date_achat')} required />
          </Champ>
          <Champ label="Référence Shopify">
            <input value={form.reference_shopify} onChange={maj('reference_shopify')} />
          </Champ>
        </div>

        <datalist id="ref-patines-edition">{patines.map((v) => <option key={v} value={v} />)}</datalist>
        <datalist id="ref-matieres-edition">{matieres.map((v) => <option key={v} value={v} />)}</datalist>

        <div className="ligne-commande__cases">
          <label className="case">
            <input
              type="checkbox"
              checked={form.hors_catalogue}
              onChange={(e) => setForm({ ...form, hors_catalogue: e.target.checked })}
            />
            <span>Modèle hors catalogue</span>
          </label>
          <label className="case">
            <input type="checkbox" checked={form.mto} onChange={(e) => setForm({ ...form, mto: e.target.checked })} />
            <span>MTO (fabrication sur commande)</span>
          </label>
        </div>
        {paire.mto === 1 && !form.mto && (
          <p className="note-info">
            Si la paire vient d’arriver, utilisez plutôt <strong>« Paire reçue »</strong> : la date
            de réception y est enregistrée et lance le compte à rebours de l’entretien.
          </p>
        )}

        <Champ label="Notes"><textarea rows="2" value={form.notes} onChange={maj('notes')} /></Champ>

        <div className="modale__actions">
          <Bouton onClick={onFermer}>Annuler</Bouton>
          <Bouton variante="primaire" type="submit" disabled={envoi}>
            {envoi ? 'Enregistrement…' : 'Enregistrer'}
          </Bouton>
        </div>
      </form>
    </Modale>
  );
}

/** « Paire reçue » : clôt le suivi fournisseur et ouvre le suivi d'entretien. */
export function FormulaireReception({ paire, delaiSoinMois, onFermer, onEnregistre }) {
  const [date, setDate] = useState(dateDuJour());
  const [erreur, setErreur] = useState(null);
  const [envoi, setEnvoi] = useState(false);

  const soumettre = async (e) => {
    e.preventDefault();
    setEnvoi(true);
    setErreur(null);
    try {
      onEnregistre(await api.receptionnerPaire(paire.id, date));
    } catch (err) {
      setErreur(err.message);
      setEnvoi(false);
    }
  };

  return (
    <Modale titre="Paire reçue" onFermer={onFermer}>
      <p className="modale__intro">
        {paire.modele_libelle} — commandée le {formatDate(paire.date_achat)} (MTO)
      </p>
      <form onSubmit={soumettre}>
        <Alerte>{erreur}</Alerte>
        <Champ
          label="Date de réception / remise au client *"
          aide={`Le suivi fournisseur sera clôturé et un rappel d’entretien créé ${delaiSoinMois ?? 3} mois après cette date.`}
        >
          <input type="date" value={date} min={paire.date_achat} onChange={(e) => setDate(e.target.value)} required />
        </Champ>
        <div className="modale__actions">
          <Bouton onClick={onFermer}>Annuler</Bouton>
          <Bouton variante="primaire" type="submit" disabled={envoi}>
            {envoi ? 'Enregistrement…' : 'Confirmer la réception'}
          </Bouton>
        </div>
      </form>
    </Modale>
  );
}
